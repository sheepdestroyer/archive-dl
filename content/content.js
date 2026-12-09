/**
 * Content script for Portale Antenati (antenati.cultura.gov.it).
 * - Injects a native-feeling "Full Res" / "Haute Rés." download button into the Mirador window top bar.
 * - Fetches IIIF info.json / manifest metadata from the page origin (with SW fallback).
 * - Downloads scans at full zoomed-in native resolution (direct full image or 1:1 tile stitching).
 * - Supports single-scan and multi-page range downloads with live progress, cancellation, and EN/FR UI.
 */
(function initAntenatiContentScript() {
  'use strict';

  const IIIF = globalThis.AntenatiIIIF;
  const I18N = globalThis.AntenatiI18n;
  if (!IIIF || !I18N) {
    console.error('[Antenati Full-Res] Missing shared helpers.');
    return;
  }

  const TILE_CONCURRENCY = 4;
  const BATCH_PAGE_DELAY_MS = 250;
  const MAX_SW_SAVE_BYTES = 24 * 1024 * 1024; // Fall back to blob anchor above 24 MB
  const MAX_RETRY_ATTEMPTS = 3;

  const manifestCache = new Map(); // manifestUrl -> parsed manifest data
  const infoCache = new Map();     // serviceBase -> info.json object

  let activeJob = null; // { controller, status, ... }
  let toastDismissTimer = null;
  let lastTriggerButton = null;
  let injectScheduled = false;
  let languagePreference = 'auto';

  function getLocale() {
    return I18N.resolveLocale({ preference: languagePreference });
  }

  function t(key, vars) {
    return I18N.translate(key, vars, getLocale());
  }

  async function initLanguagePreference() {
    try {
      const { language = 'auto' } = await chrome.storage.local.get('language');
      languagePreference = language === 'fr' || language === 'en' ? language : 'auto';
    } catch {
      languagePreference = 'auto';
    }
    refreshLocalizedDom();
  }

  function refreshLocalizedDom() {
    updateInjectedButtonsState();
    if (toastElements && document.contains(toastElements.region)) {
      toastElements.region.setAttribute('aria-label', t('toastRegionAria'));
      toastElements.srLabel.textContent = t('toastSrIntro');
      toastElements.closeBtn.setAttribute('aria-label', t('toastCloseAria'));
      toastElements.progressBar.setAttribute('aria-label', t('toastProgressAria'));
      toastElements.cancelBtn.textContent = t('cancel');
    }
  }

  if (chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes.language) {
        const next = changes.language.newValue;
        languagePreference = next === 'fr' || next === 'en' ? next : 'auto';
        refreshLocalizedDom();
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Resilient Networking (Page Origin First, Service Worker Fallback)
  // ---------------------------------------------------------------------------

  function delay(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('Download cancelled', 'AbortError'));
        return;
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      function onAbort() {
        clearTimeout(timer);
        reject(new DOMException('Download cancelled', 'AbortError'));
      }
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  function dataUrlToBlob(dataUrl, fallbackMime = 'application/octet-stream') {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) {
      throw new Error('Invalid data URL returned from background fetch.');
    }
    const header = dataUrl.slice(0, commaIdx);
    const base64 = dataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/data:([^;]+);base64/i);
    const mime = mimeMatch ? mimeMatch[1] : fallbackMime;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error || new Error('Failed to encode file data.'));
      reader.readAsDataURL(blob);
    });
  }

  async function fetchViaBackground(url, responseType, signal) {
    if (signal?.aborted) {
      throw new DOMException('Download cancelled', 'AbortError');
    }
    const response = await chrome.runtime.sendMessage({
      type: 'FETCH_RESOURCE',
      url,
      responseType,
    });
    if (signal?.aborted) {
      throw new DOMException('Download cancelled', 'AbortError');
    }
    if (!response || !response.ok) {
      const status = response?.status || 0;
      const err = new Error(response?.error || `HTTP ${status || 'network error'} for ${url}`);
      err.status = status;
      throw err;
    }
    if (responseType === 'json') {
      return response.json;
    }
    return dataUrlToBlob(response.dataUrl, response.contentType || 'image/jpeg');
  }

  async function fetchResource(url, responseType = 'blob', signal) {
    let lastError = null;

    for (let attempt = 0; attempt < MAX_RETRY_ATTEMPTS; attempt++) {
      if (signal?.aborted) {
        throw new DOMException('Download cancelled', 'AbortError');
      }

      // 1) Page-origin CORS fetch (omit credentials first, then include if 403)
      for (const credentials of ['omit', 'include']) {
        try {
          const res = await fetch(url, { mode: 'cors', credentials, signal });
          if (res.ok) {
            return responseType === 'json' ? await res.json() : await res.blob();
          }
          if (res.status === 403 && credentials === 'omit') {
            continue;
          }
          const err = new Error(`HTTP ${res.status} fetching ${url}`);
          err.status = res.status;
          throw err;
        } catch (err) {
          if (err?.name === 'AbortError') throw err;
          lastError = err;
          // Network / CORS TypeError -> try background fallback immediately
          if (!err?.status) {
            break;
          }
          // Non-retryable client error (e.g. 400/404) -> stop trying credentials
          if (err.status >= 400 && err.status < 500 && err.status !== 403 && err.status !== 429) {
            throw err;
          }
        }
      }

      // 2) Background service worker fallback (uses host_permissions + DNR Referer/Origin rule)
      try {
        return await fetchViaBackground(url, responseType, signal);
      } catch (bgErr) {
        if (bgErr?.name === 'AbortError') throw bgErr;
        lastError = bgErr;
        const retryable = !bgErr.status || bgErr.status === 429 || bgErr.status >= 500;
        if (!retryable || attempt === MAX_RETRY_ATTEMPTS - 1) {
          throw lastError;
        }
      }

      const backoffMs = 450 * (attempt + 1);
      await delay(backoffMs, signal);
    }

    throw lastError || new Error(`Failed to fetch ${url}`);
  }

  // ---------------------------------------------------------------------------
  // Page / Mirador State Inspection
  // ---------------------------------------------------------------------------

  function getMiradorWindowEl() {
    return document.querySelector('section.mirador-window');
  }

  function discoverManifestUrl() {
    const sidebarLink = document.querySelector('a[href*="/antenati/containers/"][href*="/manifest"]');
    if (sidebarLink?.href) {
      return sidebarLink.href;
    }

    try {
      const entries = performance.getEntriesByType('resource');
      for (let i = entries.length - 1; i >= 0; i--) {
        const name = entries[i].name || '';
        if (name.includes('dam-antenati.cultura.gov.it/antenati/containers/') && name.includes('/manifest')) {
          return name;
        }
      }
    } catch {
      // Ignore performance API restrictions
    }

    const winEl = getMiradorWindowEl();
    if (winEl?.id && /^[A-Za-z0-9_-]{4,32}$/.test(winEl.id)) {
      return IIIF.buildManifestUrl(winEl.id);
    }

    return null;
  }

  function discoverRecentInfoScanId() {
    try {
      const entries = performance.getEntriesByType('resource');
      for (let i = entries.length - 1; i >= 0; i--) {
        const name = entries[i].name || '';
        if (name.includes('iiif-antenati.cultura.gov.it/iiif/') && name.includes('/info.json')) {
          const id = IIIF.extractScanIdFromIiifUrl(name);
          if (id) return id;
        }
      }
    } catch {
      // Ignore performance API restrictions
    }
    return null;
  }

  function readDomViewerMetadata() {
    const winEl = getMiradorWindowEl();
    const titleEl = winEl?.querySelector('h2.MuiTypography-h2');
    const countEl = winEl?.querySelector('.mirador-canvas-count');
    const labelEl = winEl?.querySelector('.mirador-canvas-label');

    const title = (titleEl?.textContent || document.title || '').trim();
    const countParsed = IIIF.parseCanvasCountText(countEl?.textContent || '');
    const pageLabel = (labelEl?.textContent || '').replace(/^[\s•·-]+/, '').trim();

    return {
      hasViewer: Boolean(winEl),
      title,
      pageIndex: countParsed.current,
      totalPages: countParsed.total,
      pageLabel,
    };
  }

  async function getManifestData(signal) {
    const manifestUrl = discoverManifestUrl();
    if (!manifestUrl) return null;

    if (manifestCache.has(manifestUrl)) {
      return manifestCache.get(manifestUrl);
    }

    try {
      const raw = await fetchResource(manifestUrl, 'json', signal);
      const parsed = IIIF.parseManifestCanvases(raw);
      const result = { manifestUrl, ...parsed };
      manifestCache.set(manifestUrl, result);
      return result;
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      return null;
    }
  }

  async function getInfoJson(serviceBase, signal) {
    const normalized = IIIF.normalizeServiceBase(null, serviceBase);
    if (!normalized) {
      throw new Error('Could not determine IIIF image service URL for this scan.');
    }

    if (infoCache.has(normalized)) {
      return infoCache.get(normalized);
    }

    const infoUrl = `${normalized}/info.json`;
    const info = await fetchResource(infoUrl, 'json', signal);
    if (!info || !info.width || !info.height) {
      throw new Error('IIIF info.json did not contain valid image dimensions.');
    }
    infoCache.set(normalized, info);
    return info;
  }

  async function resolveCurrentPageContext({ includeInfo = false, signal } = {}) {
    const ark = IIIF.parseArkUrl(location.href);
    const domMeta = readDomViewerMetadata();
    const manifest = await getManifestData(signal);

    let scanId = ark.scanId;
    let serviceBase = null;
    let pageIndex = domMeta.pageIndex;
    let totalPages = manifest?.canvases?.length || domMeta.totalPages || null;
    let pageLabel = domMeta.pageLabel;
    let matchedCanvas = null;

    if (manifest?.canvases?.length) {
      if (scanId) {
        matchedCanvas = manifest.canvases.find((c) => c.scanId === scanId) || null;
      }
      if (!matchedCanvas && pageIndex && pageIndex >= 1 && pageIndex <= manifest.canvases.length) {
        matchedCanvas = manifest.canvases[pageIndex - 1];
      }
      if (!matchedCanvas && !scanId) {
        matchedCanvas = manifest.canvases[0];
      }
    }

    if (matchedCanvas) {
      scanId = scanId || matchedCanvas.scanId;
      serviceBase = matchedCanvas.serviceBase;
      pageIndex = matchedCanvas.index;
      pageLabel = matchedCanvas.label || pageLabel;
    }

    if (!scanId) {
      scanId = discoverRecentInfoScanId();
    }

    serviceBase = IIIF.normalizeServiceBase(scanId, serviceBase);

    let info = null;
    if (includeInfo && serviceBase) {
      try {
        info = await getInfoJson(serviceBase, signal);
      } catch (err) {
        if (err?.name === 'AbortError') throw err;
        info = null;
      }
    }

    return {
      isArchivePage: Boolean(scanId || domMeta.hasViewer || manifest?.canvases?.length),
      archiveId: ark.archiveId,
      scanId,
      serviceBase,
      title: domMeta.title || manifest?.label || ark.archiveId || t('defaultArchiveTitle'),
      pageIndex,
      totalPages,
      pageLabel,
      manifestUrl: manifest?.manifestUrl || null,
      canvases: manifest?.canvases || [],
      info,
    };
  }

  // ---------------------------------------------------------------------------
  // Full-Resolution Image Acquisition (Direct Full + 1:1 Tile Stitching)
  // ---------------------------------------------------------------------------

  function createRenderingCanvas(width, height) {
    if (typeof OffscreenCanvas !== 'undefined') {
      return new OffscreenCanvas(width, height);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  async function canvasToBlob(canvas, format) {
    const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
    const quality = format === 'png' ? undefined : 0.95;

    if (typeof canvas.convertToBlob === 'function') {
      return await canvas.convertToBlob({ type: mimeType, quality });
    }
    return await new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Canvas encoding returned empty image.'));
        },
        mimeType,
        quality
      );
    });
  }

  async function tryDirectFullResolution(serviceBase, info, format, signal) {
    if (IIIF.isDirectFullRestricted(info)) {
      return null;
    }

    const candidates = IIIF.buildFullImageUrls(serviceBase, info);
    for (const url of candidates) {
      if (signal?.aborted) {
        throw new DOMException('Download cancelled', 'AbortError');
      }
      try {
        const blob = await fetchResource(url, 'blob', signal);
        const bitmap = await createImageBitmap(blob);
        try {
          const widthOk = Math.abs(bitmap.width - info.width) <= 2;
          const heightOk = Math.abs(bitmap.height - info.height) <= 2;
          if (!widthOk || !heightOk) {
            continue;
          }

          if (format === 'jpeg' && blob.type === 'image/jpeg') {
            return { blob, width: bitmap.width, height: bitmap.height, method: 'direct' };
          }

          const canvas = createRenderingCanvas(bitmap.width, bitmap.height);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(bitmap, 0, 0);
          const converted = await canvasToBlob(canvas, format);
          return { blob: converted, width: bitmap.width, height: bitmap.height, method: 'direct' };
        } finally {
          bitmap.close();
        }
      } catch (err) {
        if (err?.name === 'AbortError') throw err;
      }
    }

    return null;
  }

  async function stitchFullResolutionTiles(serviceBase, info, format, onTileProgress, signal) {
    const grid = IIIF.computeTileGrid(info, serviceBase);
    const canvas = createRenderingCanvas(grid.width, grid.height);
    const ctx = canvas.getContext('2d');

    const total = grid.tiles.length;
    let completed = 0;
    let nextIdx = 0;

    onTileProgress(0, total);

    async function worker() {
      while (nextIdx < total) {
        if (signal?.aborted) {
          throw new DOMException('Download cancelled', 'AbortError');
        }
        const tile = grid.tiles[nextIdx++];
        const blob = await fetchResource(tile.url, 'blob', signal);
        const bitmap = await createImageBitmap(blob);
        try {
          ctx.drawImage(bitmap, tile.x, tile.y, tile.width, tile.height);
        } finally {
          bitmap.close();
        }
        completed += 1;
        onTileProgress(completed, total);
      }
    }

    const workerCount = Math.min(TILE_CONCURRENCY, total);
    const workers = [];
    for (let i = 0; i < workerCount; i++) {
      workers.push(worker());
    }
    await Promise.all(workers);

    if (signal?.aborted) {
      throw new DOMException('Download cancelled', 'AbortError');
    }

    const blob = await canvasToBlob(canvas, format);
    return {
      blob,
      width: grid.width,
      height: grid.height,
      method: 'tiles',
      tileCount: total,
    };
  }

  async function saveBlobToDisk(blob, filename) {
    if (blob.size <= MAX_SW_SAVE_BYTES) {
      try {
        const dataUrl = await blobToDataUrl(blob);
        const res = await chrome.runtime.sendMessage({
          type: 'SAVE_FILE',
          dataUrl,
          filename,
        });
        if (res?.ok) {
          return true;
        }
      } catch {
        // Fall through to anchor download
      }
    }

    const objectUrl = URL.createObjectURL(blob);
    try {
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename.split('/').pop() || 'antenati-scan.jpg';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
    }
    return true;
  }

  async function downloadSingleScan(target, { format = 'jpeg', subfolder = false }, onStage, signal) {
    onStage({ phase: 'info', completed: 0, total: 0, text: t('stageReadingInfo') });
    const info = await getInfoJson(target.serviceBase, signal);

    onStage({
      phase: 'direct',
      completed: 0,
      total: 0,
      text: t('stageRequestingFull', { width: info.width, height: info.height }),
    });

    let result = await tryDirectFullResolution(target.serviceBase, info, format, signal);
    if (!result) {
      result = await stitchFullResolutionTiles(
        target.serviceBase,
        info,
        format,
        (completed, total) => {
          onStage({
            phase: 'tiles',
            completed,
            total,
            text: t('stageStitchingTiles', { completed, total }),
          });
        },
        signal
      );
    }

    onStage({ phase: 'saving', completed: 1, total: 1, text: t('stageSaving') });

    const filename = IIIF.buildFilename({
      archiveId: target.archiveId,
      scanId: target.scanId,
      label: target.pageLabel,
      pageIndex: target.pageIndex,
      totalPages: target.totalPages,
      width: result.width,
      height: result.height,
      format,
      subfolder,
    });

    await saveBlobToDisk(result.blob, filename);

    return {
      filename,
      width: result.width,
      height: result.height,
      method: result.method,
      tileCount: result.tileCount || 0,
    };
  }

  // ---------------------------------------------------------------------------
  // Accessible Toast Notification (Manual Popover + ariaNotify/Live-Region)
  // ---------------------------------------------------------------------------

  let toastElements = null;

  function ensureToastUi() {
    if (toastElements && document.contains(toastElements.region)) {
      return toastElements;
    }

    const region = document.createElement('div');
    region.className = 'afdl-toast-region';
    region.setAttribute('role', 'region');
    region.setAttribute('aria-label', t('toastRegionAria'));

    const srLabel = document.createElement('p');
    srLabel.className = 'afdl-sr-only';
    srLabel.textContent = t('toastSrIntro');

    const liveRegion = document.createElement('div');
    liveRegion.className = 'afdl-sr-only';
    liveRegion.setAttribute('aria-live', 'polite');

    const toast = document.createElement('div');
    toast.id = 'afdl-download-toast';
    toast.className = 'afdl-toast';
    toast.setAttribute('popover', 'manual');

    const header = document.createElement('div');
    header.className = 'afdl-toast-header';

    const textCol = document.createElement('div');
    const titleEl = document.createElement('p');
    titleEl.className = 'afdl-toast-title';
    const messageEl = document.createElement('p');
    messageEl.className = 'afdl-toast-message';
    textCol.append(titleEl, messageEl);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'afdl-toast-close';
    closeBtn.setAttribute('popovertarget', toast.id);
    closeBtn.setAttribute('popovertargetaction', 'hide');
    closeBtn.setAttribute('aria-label', t('toastCloseAria'));
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => {
      if (toastDismissTimer) {
        clearTimeout(toastDismissTimer);
        toastDismissTimer = null;
      }
      if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
        toast.hidden = true;
      }
      if (lastTriggerButton && document.contains(lastTriggerButton)) {
        lastTriggerButton.focus();
      }
    });

    header.append(textCol, closeBtn);

    const progressWrap = document.createElement('div');
    progressWrap.className = 'afdl-toast-progress-wrap';
    progressWrap.hidden = true;

    const progressBar = document.createElement('progress');
    progressBar.className = 'afdl-progress';
    progressBar.setAttribute('aria-label', t('toastProgressAria'));

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'afdl-toast-cancel';
    cancelBtn.textContent = t('cancel');
    cancelBtn.addEventListener('click', () => {
      cancelActiveDownload();
    });

    progressWrap.append(progressBar, cancelBtn);
    toast.append(header, progressWrap);
    region.append(srLabel, liveRegion, toast);
    document.body.appendChild(region);

    toastElements = {
      region,
      srLabel,
      liveRegion,
      toast,
      titleEl,
      messageEl,
      closeBtn,
      progressWrap,
      progressBar,
      cancelBtn,
    };
    return toastElements;
  }

  function announceText(text) {
    if (!text) return;
    if (typeof document.ariaNotify === 'function') {
      try {
        document.ariaNotify(text);
        return;
      } catch {
        // Fall through to live region
      }
    }
    const ui = ensureToastUi();
    ui.liveRegion.textContent = '';
    requestAnimationFrame(() => {
      ui.liveRegion.textContent = text;
    });
  }

  function showToast({
    title,
    message,
    variant = 'info',
    showProgress = false,
    progressValue = null,
    progressMax = 100,
    autoHideMs = 0,
    announce = false,
  }) {
    const ui = ensureToastUi();

    if (toastDismissTimer) {
      clearTimeout(toastDismissTimer);
      toastDismissTimer = null;
    }

    ui.toast.dataset.variant = variant;
    ui.titleEl.textContent = title;
    ui.messageEl.textContent = message;
    ui.progressWrap.hidden = !showProgress;

    if (showProgress) {
      if (progressValue === null || progressMax <= 0) {
        ui.progressBar.removeAttribute('value');
      } else {
        ui.progressBar.max = progressMax;
        ui.progressBar.value = Math.min(progressValue, progressMax);
      }
    }

    if (typeof ui.toast.showPopover === 'function') {
      try {
        if (!ui.toast.matches(':popover-open')) {
          ui.toast.showPopover();
        }
      } catch {
        ui.toast.hidden = false;
      }
    } else {
      ui.toast.hidden = false;
    }

    if (announce) {
      announceText(`${title}. ${message}`);
    }

    if (autoHideMs > 0) {
      toastDismissTimer = setTimeout(() => {
        if (ui.toast.contains(document.activeElement)) {
          ui.toast.addEventListener(
            'focusout',
            () => {
              if (!ui.toast.contains(document.activeElement)) {
                hideToast();
              }
            },
            { once: true }
          );
          return;
        }
        hideToast();
      }, autoHideMs);
    }
  }

  function hideToast() {
    if (!toastElements) return;
    if (typeof toastElements.toast.hidePopover === 'function') {
      try {
        if (toastElements.toast.matches(':popover-open')) {
          toastElements.toast.hidePopover();
        }
      } catch {
        toastElements.toast.hidden = true;
      }
    } else {
      toastElements.toast.hidden = true;
    }
  }

  // ---------------------------------------------------------------------------
  // Job Orchestration & Broadcasting
  // ---------------------------------------------------------------------------

  async function broadcastJobState() {
    const payload = activeJob
      ? {
          active: true,
          mode: activeJob.mode,
          title: activeJob.title,
          message: activeJob.message,
          completed: activeJob.completed,
          total: activeJob.total,
        }
      : { active: false };

    try {
      await chrome.runtime.sendMessage({ type: 'DOWNLOAD_PROGRESS', payload });
    } catch {
      // Popup may be closed; ignore receiving-end errors
    }
  }

  function updateInjectedButtonsState() {
    const buttons = document.querySelectorAll('button[data-afdl-btn="true"]');
    const isBusy = Boolean(activeJob);

    requestAnimationFrame(() => {
      for (const btn of buttons) {
        btn.dataset.busy = isBusy ? 'true' : 'false';
        btn.disabled = isBusy;
        const iconSlot = btn.querySelector('[data-afdl-icon]');
        const labelSlot = btn.querySelector('.afdl-toolbar-btn-label');

        if (isBusy) {
          btn.setAttribute('aria-label', activeJob.message || t('toolbarBtnBusyAria'));
          btn.title = activeJob.message || t('toolbarBtnBusyAria');
          if (iconSlot && !iconSlot.querySelector('progress.afdl-spinner')) {
            const spinner = document.createElement('progress');
            spinner.className = 'afdl-spinner';
            spinner.setAttribute('aria-label', t('toolbarBtnBusyAria'));
            iconSlot.replaceChildren(spinner);
          }
          if (labelSlot) {
            labelSlot.textContent =
              activeJob.total > 0
                ? `${Math.round((activeJob.completed / activeJob.total) * 100)}%`
                : t('toolbarBtnLoading');
          }
        } else {
          btn.setAttribute('aria-label', t('toolbarBtnAria'));
          btn.title = t('toolbarBtnTitle');
          if (iconSlot && !iconSlot.querySelector('svg')) {
            iconSlot.replaceChildren(createDownloadIconSvg());
          }
          if (labelSlot) {
            labelSlot.textContent = t('toolbarBtnLabel');
          }
        }
      }
    });
  }

  function cancelActiveDownload() {
    if (!activeJob) return;
    activeJob.controller.abort();
  }

  async function getPreferredFormat(overrideFormat) {
    if (overrideFormat === 'jpeg' || overrideFormat === 'png') {
      return overrideFormat;
    }
    try {
      const { format = 'jpeg' } = await chrome.storage.local.get('format');
      return format === 'png' ? 'png' : 'jpeg';
    } catch {
      return 'jpeg';
    }
  }

  async function runDownloadCurrent({ format: requestedFormat, triggerButton = null } = {}) {
    if (activeJob) {
      return { ok: false, error: t('jobAlreadyRunning') };
    }

    lastTriggerButton = triggerButton;
    const format = await getPreferredFormat(requestedFormat);
    const controller = new AbortController();

    activeJob = {
      mode: 'single',
      controller,
      title: t('stageDownloadingTitle'),
      message: t('stageLocating'),
      completed: 0,
      total: 0,
    };

    updateInjectedButtonsState();
    showToast({
      title: activeJob.title,
      message: activeJob.message,
      showProgress: true,
      progressValue: null,
    });
    broadcastJobState();

    try {
      const ctx = await resolveCurrentPageContext({ includeInfo: false, signal: controller.signal });
      if (!ctx.serviceBase) {
        throw new Error(t('noScanDetected'));
      }

      const pageDesc =
        ctx.pageLabel || (ctx.pageIndex ? t('pageFallback', { page: ctx.pageIndex }) : ctx.scanId);
      activeJob.title = t('stageDownloadingPageTitle', { page: pageDesc });

      const result = await downloadSingleScan(
        ctx,
        { format, subfolder: false },
        (stage) => {
          if (!activeJob) return;
          activeJob.message = stage.text;
          activeJob.completed = stage.completed;
          activeJob.total = stage.total;
          updateInjectedButtonsState();
          showToast({
            title: activeJob.title,
            message: stage.text,
            showProgress: true,
            progressValue: stage.total > 0 ? stage.completed : null,
            progressMax: stage.total > 0 ? stage.total : 100,
          });
          broadcastJobState();
        },
        controller.signal
      );

      const methodNote =
        result.method === 'tiles'
          ? t('methodTilesLong', { count: result.tileCount })
          : t('methodDirectLong');

      showToast({
        title: t('toastSavedTitle'),
        message: t('toastSavedMessage', {
          page: pageDesc,
          width: result.width,
          height: result.height,
          method: methodNote,
        }),
        variant: 'success',
        showProgress: false,
        autoHideMs: 6000,
        announce: true,
      });

      return { ok: true, result };
    } catch (err) {
      if (err?.name === 'AbortError') {
        showToast({
          title: t('toastCancelledTitle'),
          message: t('toastCancelledMessage'),
          variant: 'info',
          showProgress: false,
          autoHideMs: 3500,
          announce: true,
        });
        return { ok: false, cancelled: true };
      }

      const message = err?.message || t('unableToDownload');
      showToast({
        title: t('toastFailedTitle'),
        message,
        variant: 'error',
        showProgress: false,
        announce: true,
      });
      return { ok: false, error: message };
    } finally {
      activeJob = null;
      updateInjectedButtonsState();
      broadcastJobState();
    }
  }

  async function runDownloadRange({ from, to, format: requestedFormat } = {}) {
    if (activeJob) {
      return { ok: false, error: t('jobAlreadyRunning') };
    }

    const format = await getPreferredFormat(requestedFormat);
    const controller = new AbortController();

    activeJob = {
      mode: 'range',
      controller,
      title: t('batchPreparingTitle'),
      message: t('batchLoadingManifest'),
      completed: 0,
      total: 0,
    };

    updateInjectedButtonsState();
    showToast({
      title: activeJob.title,
      message: activeJob.message,
      showProgress: true,
      progressValue: null,
    });
    broadcastJobState();

    try {
      const ctx = await resolveCurrentPageContext({ includeInfo: false, signal: controller.signal });
      const totalAvailable = ctx.canvases.length;
      const range = IIIF.validatePageRange(from, to, totalAvailable);
      if (!range.valid) {
        throw new Error(t('errorInvalidRange', { total: totalAvailable || 1 }));
      }

      const selected = ctx.canvases.slice(range.from - 1, range.to);
      const count = selected.length;
      let savedCount = 0;

      for (let i = 0; i < count; i++) {
        if (controller.signal.aborted) {
          throw new DOMException('Download cancelled', 'AbortError');
        }
        const canvas = selected[i];
        const pageNum = canvas.index;
        activeJob.title = t('batchDownloadingPageTitle', {
          page: pageNum,
          current: i + 1,
          total: count,
        });

        await downloadSingleScan(
          {
            archiveId: ctx.archiveId,
            scanId: canvas.scanId,
            serviceBase: canvas.serviceBase,
            pageLabel: canvas.label,
            pageIndex: canvas.index,
            totalPages: totalAvailable,
          },
          { format, subfolder: count > 1 },
          (stage) => {
            if (!activeJob) return;
            const pageFraction = stage.total > 0 ? stage.completed / stage.total : 0.1;
            activeJob.message = stage.text;
            activeJob.completed = i + pageFraction;
            activeJob.total = count;
            updateInjectedButtonsState();
            showToast({
              title: activeJob.title,
              message: stage.text,
              showProgress: true,
              progressValue: Math.round((i + pageFraction) * 100),
              progressMax: count * 100,
            });
            broadcastJobState();
          },
          controller.signal
        );

        savedCount += 1;
        if (i < count - 1) {
          await delay(BATCH_PAGE_DELAY_MS, controller.signal);
        }
      }

      showToast({
        title:
          savedCount === 1
            ? t('batchSavedTitleOne')
            : t('batchSavedTitleMany', { count: savedCount }),
        message:
          count > 1 && ctx.archiveId
            ? t('batchSavedFolder', {
                from: range.from,
                to: range.to,
                archiveId: ctx.archiveId,
              })
            : t('batchSavedSinglePage', { page: range.from }),
        variant: 'success',
        showProgress: false,
        autoHideMs: 7000,
        announce: true,
      });

      return { ok: true, savedCount };
    } catch (err) {
      if (err?.name === 'AbortError') {
        showToast({
          title: t('batchCancelledTitle'),
          message: t('batchCancelledMessage'),
          variant: 'info',
          showProgress: false,
          autoHideMs: 3500,
          announce: true,
        });
        return { ok: false, cancelled: true };
      }

      const message = err?.message || t('batchFailedFallback');
      showToast({
        title: t('batchFailedTitle'),
        message,
        variant: 'error',
        showProgress: false,
        announce: true,
      });
      return { ok: false, error: message };
    } finally {
      activeJob = null;
      updateInjectedButtonsState();
      broadcastJobState();
    }
  }

  // ---------------------------------------------------------------------------
  // Mirador Toolbar Button Injection
  // ---------------------------------------------------------------------------

  function createDownloadIconSvg() {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');

    const pathArrow = document.createElementNS(svgNS, 'path');
    pathArrow.setAttribute('d', 'M12 3v12m0 0l-4.5-4.5M12 15l4.5-4.5');

    const pathTray = document.createElementNS(svgNS, 'path');
    pathTray.setAttribute('d', 'M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2');

    svg.append(pathArrow, pathTray);
    return svg;
  }

  function buildToolbarButton() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'afdl-toolbar-btn';
    btn.dataset.afdlBtn = 'true';
    btn.setAttribute('aria-label', t('toolbarBtnAria'));
    btn.title = t('toolbarBtnTitle');

    const iconSlot = document.createElement('span');
    iconSlot.dataset.afdlIcon = 'true';
    iconSlot.style.display = 'inline-flex';
    iconSlot.appendChild(createDownloadIconSvg());

    const label = document.createElement('span');
    label.className = 'afdl-toolbar-btn-label';
    label.textContent = t('toolbarBtnLabel');

    btn.append(iconSlot, label);

    btn.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      runDownloadCurrent({ triggerButton: btn });
    });

    return btn;
  }

  function injectButtonsIntoMirador() {
    injectScheduled = false;
    const windows = document.querySelectorAll('section.mirador-window');
    for (const win of windows) {
      const topBar = win.querySelector('.mirador-window-top-bar');
      if (!topBar) continue;
      if (topBar.querySelector('button[data-afdl-btn="true"]')) continue;

      const btn = buildToolbarButton();
      const maximizeBtn = topBar.querySelector('button.mirador-window-maximize');
      if (maximizeBtn && maximizeBtn.parentElement === topBar) {
        topBar.insertBefore(btn, maximizeBtn);
      } else {
        topBar.appendChild(btn);
      }
    }
    if (activeJob) {
      updateInjectedButtonsState();
    }
  }

  function scheduleInjectButtons() {
    if (injectScheduled) return;
    injectScheduled = true;
    requestAnimationFrame(injectButtonsIntoMirador);
  }

  function startDomObserver() {
    scheduleInjectButtons();

    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.addedNodes.length > 0) {
          scheduleInjectButtons();
          break;
        }
      }
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });

    window.addEventListener('popstate', scheduleInjectButtons);
  }

  // ---------------------------------------------------------------------------
  // Message Listener (Popup <-> Content Script)
  // ---------------------------------------------------------------------------

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== 'string') return;

    if (message.type === 'GET_PAGE_STATUS') {
      (async () => {
        try {
          const ctx = await resolveCurrentPageContext({ includeInfo: true });
          sendResponse({
            ok: true,
            status: {
              isArchivePage: ctx.isArchivePage,
              archiveId: ctx.archiveId,
              scanId: ctx.scanId,
              title: ctx.title,
              pageIndex: ctx.pageIndex,
              totalPages: ctx.totalPages,
              pageLabel: ctx.pageLabel,
              canDownloadRange: ctx.canvases.length > 1,
              width: ctx.info?.width || null,
              height: ctx.info?.height || null,
              tileSize: ctx.info?.tiles?.[0]?.width || null,
              pageLang: document.documentElement?.lang || '',
              pageUrl: location.href,
              activeJob: activeJob
                ? {
                    active: true,
                    mode: activeJob.mode,
                    title: activeJob.title,
                    message: activeJob.message,
                    completed: activeJob.completed,
                    total: activeJob.total,
                  }
                : { active: false },
            },
          });
        } catch (err) {
          sendResponse({ ok: false, error: err?.message || t('errorInspectPage') });
        }
      })();
      return true;
    }

    if (message.type === 'START_DOWNLOAD_CURRENT') {
      (async () => {
        const res = await runDownloadCurrent({ format: message.format });
        sendResponse(res);
      })();
      return true;
    }

    if (message.type === 'START_DOWNLOAD_RANGE') {
      (async () => {
        const res = await runDownloadRange({
          from: message.from,
          to: message.to,
          format: message.format,
        });
        sendResponse(res);
      })();
      return true;
    }

    if (message.type === 'CANCEL_DOWNLOAD') {
      cancelActiveDownload();
      sendResponse({ ok: true });
      return false;
    }
  });

  initLanguagePreference();
  startDomObserver();
})();

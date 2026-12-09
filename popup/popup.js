/**
 * Popup script for Antenati Full-Res Downloader.
 * Uses async/await throughout, persists format & language preferences in chrome.storage.local,
 * and communicates with the active Antenati tab's content script.
 */
'use strict';

const I18N = globalThis.AntenatiI18n;
const ANTENATI_ORIGIN = 'https://antenati.cultura.gov.it';

const el = {
  brandTitle: document.getElementById('brand-title'),
  brandSub: document.getElementById('brand-sub'),
  langSelect: document.getElementById('lang-select'),
  stateLoading: document.getElementById('state-loading'),
  loadingSpinner: document.getElementById('loading-spinner'),
  loadingText: document.getElementById('loading-text'),
  stateInactive: document.getElementById('state-inactive'),
  inactiveTitle: document.getElementById('inactive-title'),
  inactiveBody: document.getElementById('inactive-body'),
  stateError: document.getElementById('state-error'),
  stateActive: document.getElementById('state-active'),
  errorText: document.getElementById('error-text'),
  archiveTitle: document.getElementById('archive-title'),
  labelMetaPage: document.getElementById('label-meta-page'),
  labelMetaResolution: document.getElementById('label-meta-resolution'),
  labelMetaScanId: document.getElementById('label-meta-scan-id'),
  labelMetaArchiveId: document.getElementById('label-meta-archive-id'),
  metaPage: document.getElementById('meta-page'),
  metaResolution: document.getElementById('meta-resolution'),
  metaScanId: document.getElementById('meta-scan-id'),
  metaArchiveId: document.getElementById('meta-archive-id'),
  labelFormat: document.getElementById('label-format'),
  formatSelect: document.getElementById('format-select'),
  optJpeg: document.getElementById('opt-jpeg'),
  optPng: document.getElementById('opt-png'),
  btnDownloadCurrent: document.getElementById('btn-download-current'),
  btnDownloadRange: document.getElementById('btn-download-range'),
  btnCancel: document.getElementById('btn-cancel'),
  btnOpenAntenati: document.getElementById('btn-open-antenati'),
  btnRetry: document.getElementById('btn-retry'),
  progressPanel: document.getElementById('progress-panel'),
  progressLabel: document.getElementById('progress-label'),
  progressBar: document.getElementById('progress-bar'),
  statusBanner: document.getElementById('status-banner'),
  rangeDetails: document.getElementById('range-details'),
  rangeSummary: document.getElementById('range-summary'),
  rangeHint: document.getElementById('range-hint'),
  labelRangeFrom: document.getElementById('label-range-from'),
  labelRangeTo: document.getElementById('label-range-to'),
  rangeFrom: document.getElementById('range-from'),
  rangeTo: document.getElementById('range-to'),
};

let activeTabId = null;
let currentPageStatus = null;
let languagePreference = 'auto';

function getLocale() {
  return I18N.resolveLocale({
    preference: languagePreference,
    pageLang: currentPageStatus?.pageLang,
    pageUrl: currentPageStatus?.pageUrl,
  });
}

function t(key, vars) {
  return I18N.translate(key, vars, getLocale());
}

function applyStaticTranslations() {
  const locale = getLocale();
  document.documentElement.lang = locale;
  document.title = t('brandTitle');

  el.brandTitle.textContent = t('brandTitle');
  el.brandSub.textContent = t('brandSubtitle');
  el.langSelect.setAttribute('aria-label', t('languageLabel'));

  el.loadingSpinner.setAttribute('aria-label', t('inspectingTabAria'));
  el.loadingText.textContent = t('inspectingTab');
  el.inactiveTitle.textContent = t('inactiveTitle');
  el.inactiveBody.textContent = t('inactiveBody');
  el.btnOpenAntenati.textContent = t('openAntenati');
  el.btnRetry.textContent = t('retry');

  el.labelMetaPage.textContent = t('metaPage');
  el.labelMetaResolution.textContent = t('metaResolution');
  el.labelMetaScanId.textContent = t('metaScanId');
  el.labelMetaArchiveId.textContent = t('metaArchiveId');

  el.labelFormat.textContent = t('formatLabel');
  el.optJpeg.textContent = t('formatJpeg');
  el.optPng.textContent = t('formatPng');
  el.btnDownloadCurrent.textContent = t('downloadCurrentBtn');
  el.btnCancel.textContent = t('cancel');

  el.rangeSummary.textContent = t('rangeSummary');
  const folderSample = locale === 'fr' ? 'Téléchargements/antenati/…' : 'Downloads/antenati/…';
  el.rangeHint.textContent = t('rangeHint', { path: folderSample });
  el.labelRangeFrom.textContent = t('rangeFrom');
  el.labelRangeTo.textContent = t('rangeTo');
  el.btnDownloadRange.textContent = t('downloadRangeBtn');

  if (!el.stateError.hidden) {
    el.errorText.textContent = t('reloadHint');
  }

  if (currentPageStatus) {
    renderActiveMetadata(currentPageStatus);
  }
}

function showOnly(section) {
  el.stateLoading.hidden = section !== el.stateLoading;
  el.stateInactive.hidden = section !== el.stateInactive;
  el.stateError.hidden = section !== el.stateError;
  el.stateActive.hidden = section !== el.stateActive;
}

function showStatusBanner(text, variant = 'success') {
  if (!text) {
    el.statusBanner.hidden = true;
    return;
  }
  el.statusBanner.dataset.variant = variant;
  el.statusBanner.textContent = text;
  el.statusBanner.hidden = false;
}

function renderJobProgress(job) {
  const isActive = Boolean(job?.active);
  el.progressPanel.hidden = !isActive;
  el.btnDownloadCurrent.disabled = isActive;
  el.btnDownloadRange.disabled = isActive;

  if (!isActive) return;

  el.progressLabel.textContent = job.message || job.title || t('preparingDownload');
  if (job.total > 0) {
    el.progressBar.max = Math.round(job.total * 100);
    el.progressBar.value = Math.min(Math.round(job.completed * 100), el.progressBar.max);
  } else {
    el.progressBar.removeAttribute('value');
  }
}

function renderActiveMetadata(status) {
  el.archiveTitle.textContent = status.title || t('defaultArchiveTitle');

  if (status.pageIndex && status.totalPages) {
    el.metaPage.textContent = t('pageOfTotal', {
      current: status.pageIndex,
      total: status.totalPages,
    });
  } else if (status.pageLabel) {
    el.metaPage.textContent = status.pageLabel;
  } else {
    el.metaPage.textContent = t('singleScan');
  }

  if (status.width && status.height) {
    const mp = ((status.width * status.height) / 1_000_000).toFixed(1);
    el.metaResolution.textContent = t('resolutionWithMp', {
      width: status.width,
      height: status.height,
      mp,
    });
  } else {
    el.metaResolution.textContent = t('detectedOnDownload');
  }

  el.metaScanId.textContent = status.scanId || '—';
  el.metaArchiveId.textContent = status.archiveId || '—';
}

function renderActiveStatus(status) {
  currentPageStatus = status;
  applyStaticTranslations();

  if (status.canDownloadRange && status.totalPages > 1) {
    el.rangeDetails.hidden = false;
    el.rangeFrom.max = String(status.totalPages);
    el.rangeTo.max = String(status.totalPages);
    const defaultPage = String(status.pageIndex || 1);
    el.rangeFrom.value = defaultPage;
    el.rangeTo.value = defaultPage;
  } else {
    el.rangeDetails.hidden = true;
  }

  renderJobProgress(status.activeJob);
  showOnly(el.stateActive);
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function loadState() {
  showOnly(el.stateLoading);
  showStatusBanner('');

  try {
    const { format = 'jpeg', language = 'auto' } = await chrome.storage.local.get([
      'format',
      'language',
    ]);
    el.formatSelect.value = format === 'png' ? 'png' : 'jpeg';
    languagePreference = language === 'fr' || language === 'en' ? language : 'auto';
    el.langSelect.value = languagePreference;
  } catch {
    el.formatSelect.value = 'jpeg';
    languagePreference = 'auto';
    el.langSelect.value = 'auto';
  }

  applyStaticTranslations();

  const tab = await getActiveTab();
  if (!tab?.id || !tab.url || !tab.url.startsWith(ANTENATI_ORIGIN)) {
    showOnly(el.stateInactive);
    return;
  }

  activeTabId = tab.id;

  try {
    const response = await chrome.tabs.sendMessage(activeTabId, { type: 'GET_PAGE_STATUS' });
    if (!response?.ok) {
      throw new Error(response?.error || t('errorInspectPage'));
    }
    if (!response.status?.isArchivePage) {
      showOnly(el.stateInactive);
      return;
    }
    renderActiveStatus(response.status);
  } catch (err) {
    el.errorText.textContent = t('reloadHint');
    showOnly(el.stateError);
    console.warn('[Antenati Full-Res] Popup status error:', err);
  }
}

el.langSelect.addEventListener('change', async () => {
  const val = el.langSelect.value;
  languagePreference = val === 'fr' || val === 'en' ? val : 'auto';
  applyStaticTranslations();
  try {
    await chrome.storage.local.set({ language: languagePreference });
  } catch {
    // Ignore storage errors
  }
});

el.formatSelect.addEventListener('change', async () => {
  const format = el.formatSelect.value === 'png' ? 'png' : 'jpeg';
  try {
    await chrome.storage.local.set({ format });
  } catch {
    // Ignore storage errors
  }
});

el.btnDownloadCurrent.addEventListener('click', async () => {
  if (!activeTabId) return;
  showStatusBanner('');
  renderJobProgress({ active: true, message: t('startingCurrent'), completed: 0, total: 0 });

  try {
    const res = await chrome.tabs.sendMessage(activeTabId, {
      type: 'START_DOWNLOAD_CURRENT',
      format: el.formatSelect.value,
    });

    if (res?.ok) {
      const r = res.result;
      const modeLabel =
        r.method === 'tiles'
          ? t('methodTilesShort', { count: r.tileCount })
          : t('methodDirectShort');
      showStatusBanner(
        t('popupSavedSingle', { width: r.width, height: r.height, method: modeLabel }),
        'success'
      );
    } else if (res?.cancelled) {
      showStatusBanner(t('toastCancelledTitle'), 'error');
    } else {
      showStatusBanner(res?.error || t('toastFailedTitle'), 'error');
    }
  } catch (err) {
    showStatusBanner(err?.message || t('errorReachTab'), 'error');
  } finally {
    renderJobProgress({ active: false });
  }
});

el.btnDownloadRange.addEventListener('click', async () => {
  if (!activeTabId || !currentPageStatus) return;
  const from = Number.parseInt(el.rangeFrom.value, 10);
  const to = Number.parseInt(el.rangeTo.value, 10);
  const total = currentPageStatus.totalPages || 1;

  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 1 || to > total || from > to) {
    showStatusBanner(t('errorInvalidRange', { total }), 'error');
    return;
  }

  showStatusBanner('');
  renderJobProgress({
    active: true,
    message: t('startingRange', { from, to }),
    completed: 0,
    total: to - from + 1,
  });

  try {
    const res = await chrome.tabs.sendMessage(activeTabId, {
      type: 'START_DOWNLOAD_RANGE',
      from,
      to,
      format: el.formatSelect.value,
    });

    if (res?.ok) {
      showStatusBanner(
        res.savedCount === 1
          ? t('popupSavedRangeOne')
          : t('popupSavedRange', { count: res.savedCount }),
        'success'
      );
    } else if (res?.cancelled) {
      showStatusBanner(t('batchCancelledTitle'), 'error');
    } else {
      showStatusBanner(res?.error || t('batchFailedTitle'), 'error');
    }
  } catch (err) {
    showStatusBanner(err?.message || t('errorReachTab'), 'error');
  } finally {
    renderJobProgress({ active: false });
  }
});

el.btnCancel.addEventListener('click', async () => {
  if (!activeTabId) return;
  try {
    await chrome.tabs.sendMessage(activeTabId, { type: 'CANCEL_DOWNLOAD' });
  } catch {
    // Ignore
  }
});

el.btnOpenAntenati.addEventListener('click', async () => {
  await chrome.tabs.create({ url: ANTENATI_ORIGIN });
  window.close();
});

el.btnRetry.addEventListener('click', async () => {
  await loadState();
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== 'DOWNLOAD_PROGRESS') return;
  if (activeTabId && sender.tab?.id && sender.tab.id !== activeTabId) return;
  renderJobProgress(message.payload);
});

document.addEventListener('DOMContentLoaded', () => {
  loadState();
});

/**
 * Pure IIIF helpers for Antenati Full-Res Downloader.
 * Loaded as a content script (attaches to globalThis.AntenatiIIIF) and importable in Node tests.
 */
(function initAntenatiIIIF(globalScope) {
  'use strict';

  const IIIF_IMAGE_BASE = 'https://iiif-antenati.cultura.gov.it/iiif/2';
  const DAM_MANIFEST_BASE = 'https://dam-antenati.cultura.gov.it/antenati/containers';

  /**
   * Parse an Antenati ARK URL or pathname.
   * Examples:
   *   https://antenati.cultura.gov.it/ark:/12657/an_ua37751128/wrp7xoN
   *   https://antenati.cultura.gov.it/en/ark:/12657/an_ua37751128/wrp7xoN/?lang=en
   */
  function parseArkUrl(urlOrPath) {
    if (!urlOrPath || typeof urlOrPath !== 'string') {
      return { naan: null, archiveId: null, scanId: null };
    }

    let pathname = urlOrPath;
    try {
      if (/^https?:\/\//i.test(urlOrPath)) {
        pathname = new URL(urlOrPath).pathname;
      }
    } catch {
      // Fall back to raw string matching
    }

    const match = pathname.match(/\/ark:\/(\d+)\/([^/?#]+)(?:\/([^/?#]+))?/i);
    if (!match) {
      return { naan: null, archiveId: null, scanId: null };
    }

    return {
      naan: match[1] || null,
      archiveId: match[2] || null,
      scanId: match[3] || null,
    };
  }

  /**
   * Extract a scan ID from an IIIF Image API info.json or image URL.
   */
  function extractScanIdFromIiifUrl(url) {
    if (!url || typeof url !== 'string') return null;
    const match = url.match(/\/iiif\/\d+\/([^/?#]+)(?:\/|$)/i);
    return match ? match[1] : null;
  }

  /**
   * Build the IIIF Presentation manifest URL for a container ID.
   */
  function buildManifestUrl(containerId) {
    if (!containerId || typeof containerId !== 'string') return null;
    const clean = containerId.trim().replace(/^\/+|\/+$/g, '');
    if (!clean) return null;
    if (/^https?:\/\//i.test(clean)) return clean;
    return `${DAM_MANIFEST_BASE}/${encodeURIComponent(clean)}/manifest`;
  }

  /**
   * Normalize an IIIF Image API service base URL (without trailing slash or /info.json).
   */
  function normalizeServiceBase(scanId, serviceBase) {
    if (serviceBase && typeof serviceBase === 'string') {
      return serviceBase.trim().replace(/\/info\.json$/i, '').replace(/\/+$/, '');
    }
    if (!scanId) return null;
    return `${IIIF_IMAGE_BASE}/${encodeURIComponent(scanId)}`;
  }

  /**
   * Extract a readable string from IIIF 2.0 or 3.0 label values.
   */
  function extractLabelText(label) {
    if (!label) return '';
    if (typeof label === 'string') return label.trim();
    if (Array.isArray(label)) {
      return label.map(extractLabelText).filter(Boolean).join(' - ');
    }
    if (typeof label === 'object') {
      if (typeof label['@value'] === 'string') return label['@value'].trim();
      const values = Object.values(label).flat().filter((v) => typeof v === 'string');
      if (values.length > 0) return values[0].trim();
    }
    return '';
  }

  /**
   * Extract archival stem from thumbnail URL if available (e.g. "007861441_02464").
   */
  function extractArchiveStem(thumbnailUrl) {
    if (!thumbnailUrl || typeof thumbnailUrl !== 'string') return null;
    const match = thumbnailUrl.match(/\/([^/?#]+?)(?:-thumbnail)?\.(?:jpe?g|png|webp)(?:[?#]|$)/i);
    return match ? match[1] : null;
  }

  /**
   * Parse canvases from an IIIF Presentation 2.0 or 3.0 manifest.
   */
  function parseManifestCanvases(manifest) {
    if (!manifest || typeof manifest !== 'object') {
      return { label: '', canvases: [] };
    }

    const manifestLabel = extractLabelText(manifest.label);
    const rawCanvases =
      manifest.sequences?.[0]?.canvases ||
      (Array.isArray(manifest.items) ? manifest.items : []);

    const canvases = rawCanvases.map((canvas, idx) => {
      const canvasId = canvas['@id'] || canvas.id || '';
      const label = extractLabelText(canvas.label) || `pag. ${idx + 1}`;

      // IIIF 2.0 painting annotation
      const imgV2 = canvas.images?.[0];
      const resourceV2 = imgV2?.resource;
      const serviceV2 = Array.isArray(resourceV2?.service)
        ? resourceV2.service[0]
        : resourceV2?.service;

      // IIIF 3.0 painting annotation
      const bodyV3 = canvas.items?.[0]?.items?.[0]?.body;
      const serviceV3 = Array.isArray(bodyV3?.service) ? bodyV3.service[0] : bodyV3?.service;

      const rawServiceBase =
        serviceV2?.['@id'] ||
        serviceV2?.id ||
        serviceV3?.id ||
        serviceV3?.['@id'] ||
        null;

      const arkInfo = parseArkUrl(canvasId);
      const scanId =
        extractScanIdFromIiifUrl(rawServiceBase) ||
        extractScanIdFromIiifUrl(resourceV2?.['@id'] || bodyV3?.id) ||
        arkInfo.scanId ||
        null;

      const serviceBase = normalizeServiceBase(scanId, rawServiceBase);
      const thumbRaw = Array.isArray(canvas.thumbnail)
        ? canvas.thumbnail[0]
        : canvas.thumbnail;
      const thumbnailUrl =
        typeof thumbRaw === 'string'
          ? thumbRaw
          : thumbRaw?.['@id'] || thumbRaw?.id || null;

      return {
        index: idx + 1,
        canvasId,
        scanId,
        serviceBase,
        label,
        thumbnailUrl,
        archiveStem: extractArchiveStem(thumbnailUrl),
      };
    });

    return { label: manifestLabel, canvases };
  }

  /**
   * Parse Mirador's canvas counter text (e.g. "4 di 13", "4 of 13", "4 / 13").
   */
  function parseCanvasCountText(text) {
    if (!text || typeof text !== 'string') return { current: null, total: null };
    const nums = text.match(/\d+/g);
    if (!nums || nums.length < 2) return { current: null, total: null };
    const current = Number.parseInt(nums[0], 10);
    const total = Number.parseInt(nums[1], 10);
    if (!Number.isFinite(current) || !Number.isFinite(total) || total <= 0) {
      return { current: null, total: null };
    }
    return { current, total };
  }

  /**
   * Determine if info.json declares maxWidth/maxHeight/maxArea limits smaller than full dimensions.
   */
  function isDirectFullRestricted(info) {
    if (!info || typeof info !== 'object') return false;
    const width = Number(info.width) || 0;
    const height = Number(info.height) || 0;
    if (width <= 0 || height <= 0) return false;

    const candidates = [info];
    if (Array.isArray(info.profile)) {
      for (const entry of info.profile) {
        if (entry && typeof entry === 'object') {
          candidates.push(entry);
        }
      }
    }

    for (const obj of candidates) {
      if (Number.isFinite(obj.maxWidth) && obj.maxWidth > 0 && obj.maxWidth < width) {
        return true;
      }
      if (Number.isFinite(obj.maxHeight) && obj.maxHeight > 0 && obj.maxHeight < height) {
        return true;
      }
      if (Number.isFinite(obj.maxArea) && obj.maxArea > 0 && obj.maxArea < width * height) {
        return true;
      }
    }
    return false;
  }

  /**
   * Build ordered candidate URLs for direct full-resolution download.
   */
  function buildFullImageUrls(serviceBase, info) {
    const base = normalizeServiceBase(null, serviceBase);
    if (!base) return [];
    const contextStr = Array.isArray(info?.['@context'])
      ? info['@context'].join(' ')
      : String(info?.['@context'] || '');
    const isV3 = contextStr.includes('/image/3/');
    return isV3
      ? [`${base}/full/max/0/default.jpg`, `${base}/full/full/0/default.jpg`]
      : [`${base}/full/full/0/default.jpg`, `${base}/full/max/0/default.jpg`];
  }

  /**
   * Compute the exact 1:1 full-resolution tile grid from IIIF info.json.
   * Uses canonical IIIF Image API 2.0 tile syntax matching OpenSeadragon's full-zoom requests:
   *   {serviceBase}/{x},{y},{regionW},{regionH}/{regionW},/0/default.jpg
   */
  function computeTileGrid(info, serviceBase) {
    const width = Number(info?.width);
    const height = Number(info?.height);
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new Error('Invalid image dimensions in IIIF info.json');
    }

    const base = normalizeServiceBase(null, serviceBase || info?.['@id'] || info?.id);
    if (!base) {
      throw new Error('Missing IIIF image service base URL');
    }

    let tileSpec = null;
    if (Array.isArray(info.tiles) && info.tiles.length > 0) {
      tileSpec =
        info.tiles.find(
          (t) => Array.isArray(t.scaleFactors) && t.scaleFactors.includes(1)
        ) || info.tiles[0];
    }

    const tileWidth = Math.max(1, Number(tileSpec?.width) || 1024);
    const tileHeight = Math.max(1, Number(tileSpec?.height) || tileWidth);

    const cols = Math.ceil(width / tileWidth);
    const rows = Math.ceil(height / tileHeight);
    const tiles = [];

    for (let row = 0; row < rows; row++) {
      const y = row * tileHeight;
      const regionH = Math.min(tileHeight, height - y);
      for (let col = 0; col < cols; col++) {
        const x = col * tileWidth;
        const regionW = Math.min(tileWidth, width - x);
        tiles.push({
          col,
          row,
          x,
          y,
          width: regionW,
          height: regionH,
          url: `${base}/${x},${y},${regionW},${regionH}/${regionW},/0/default.jpg`,
        });
      }
    }

    return {
      width,
      height,
      tileWidth,
      tileHeight,
      cols,
      rows,
      tiles,
    };
  }

  /**
   * Sanitize a filename segment for cross-platform safety (Windows/macOS/Linux).
   */
  function sanitizeSegment(value, maxLen = 64) {
    if (!value || typeof value !== 'string') return '';
    return value
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[.-]+|[.-]+$/g, '')
      .slice(0, maxLen);
  }

  /**
   * Build a clean, sortable filename for a downloaded scan.
   */
  function buildFilename({
    archiveId,
    scanId,
    label,
    pageIndex,
    totalPages,
    width,
    height,
    format = 'jpeg',
    subfolder = false,
  }) {
    const ext = format === 'png' ? 'png' : 'jpg';
    const parts = ['antenati'];

    const safeArchive = sanitizeSegment(archiveId, 40);
    if (safeArchive) parts.push(safeArchive);

    if (Number.isFinite(pageIndex) && pageIndex > 0) {
      const padLen = Math.max(2, String(totalPages || pageIndex).length);
      parts.push(`p${String(pageIndex).padStart(padLen, '0')}`);
    } else if (label) {
      const safeLabel = sanitizeSegment(label, 24);
      if (safeLabel) parts.push(safeLabel);
    }

    const safeScan = sanitizeSegment(scanId, 24);
    if (safeScan) parts.push(safeScan);

    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
      parts.push(`${width}x${height}`);
    }

    const baseName = `${parts.join('_')}.${ext}`;
    if (subfolder && safeArchive) {
      return `antenati/${safeArchive}/${baseName}`;
    }
    return baseName;
  }

  /**
   * Validate a 1-based page range.
   */
  function validatePageRange(fromInput, toInput, totalPages) {
    const total = Number(totalPages);
    if (!Number.isFinite(total) || total < 1) {
      return { valid: false, from: 1, to: 1, error: 'Page list not available for this archive.' };
    }

    const from = Number.parseInt(String(fromInput), 10);
    const to = Number.parseInt(String(toInput), 10);

    if (!Number.isFinite(from) || !Number.isFinite(to)) {
      return { valid: false, from: 1, to: total, error: 'Enter valid start and end page numbers.' };
    }
    if (from < 1 || to < 1 || from > total || to > total) {
      return { valid: false, from, to, error: `Pages must be between 1 and ${total}.` };
    }
    if (from > to) {
      return { valid: false, from, to, error: 'Start page must be less than or equal to end page.' };
    }

    return { valid: true, from, to, error: null };
  }

  const api = {
    IIIF_IMAGE_BASE,
    DAM_MANIFEST_BASE,
    parseArkUrl,
    extractScanIdFromIiifUrl,
    buildManifestUrl,
    normalizeServiceBase,
    extractLabelText,
    extractArchiveStem,
    parseManifestCanvases,
    parseCanvasCountText,
    isDirectFullRestricted,
    buildFullImageUrls,
    computeTileGrid,
    sanitizeSegment,
    buildFilename,
    validatePageRange,
  };

  globalScope.AntenatiIIIF = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

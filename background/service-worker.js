/**
 * Background Service Worker (Manifest V3 — stateless).
 * - Provides CORS-fallback fetching for Antenati IIIF/DAM domains (paired with DNR header rules).
 * - Saves completed scan files via chrome.downloads with clean filenames and optional subfolders.
 */
'use strict';

const ALLOWED_HOSTS = new Set([
  'antenati.cultura.gov.it',
  'iiif-antenati.cultura.gov.it',
  'dam-antenati.cultura.gov.it',
]);

function isAllowedAntenatiUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && ALLOWED_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000; // 32 KB chunks avoid call-stack overflow
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function sanitizeDownloadPath(filename) {
  if (!filename || typeof filename !== 'string') {
    return 'antenati-scan.jpg';
  }
  const cleaned = filename
    .replace(/\\/g, '/')
    .split('/')
    .map((seg) => seg.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/^\.+/, ''))
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
  return cleaned || 'antenati-scan.jpg';
}

async function handleFetchResource(message) {
  const { url, responseType = 'blob' } = message;
  if (!isAllowedAntenatiUrl(url)) {
    return { ok: false, status: 400, error: 'URL host is not an allowed Portale Antenati domain.' };
  }

  try {
    const res = await fetch(url, { credentials: 'omit' });
    if (!res.ok) {
      return { ok: false, status: res.status, error: `HTTP ${res.status} fetching ${url}` };
    }

    if (responseType === 'json') {
      const json = await res.json();
      return { ok: true, status: res.status, json };
    }

    const contentType = res.headers.get('content-type') || 'image/jpeg';
    const buffer = await res.arrayBuffer();
    const base64 = arrayBufferToBase64(buffer);
    return {
      ok: true,
      status: res.status,
      contentType,
      dataUrl: `data:${contentType};base64,${base64}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: err?.message || 'Background network request failed.',
    };
  }
}

async function handleSaveFile(message) {
  const { dataUrl, filename } = message;
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return { ok: false, error: 'Invalid image data URL.' };
  }

  try {
    const safeFilename = sanitizeDownloadPath(filename);
    const downloadId = await chrome.downloads.download({
      url: dataUrl,
      filename: safeFilename,
      conflictAction: 'uniquify',
      saveAs: false,
    });
    return { ok: true, downloadId };
  } catch (err) {
    return { ok: false, error: err?.message || 'chrome.downloads failed.' };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return;

  if (message.type === 'FETCH_RESOURCE') {
    (async () => {
      const result = await handleFetchResource(message);
      sendResponse(result);
    })();
    return true;
  }

  if (message.type === 'SAVE_FILE') {
    (async () => {
      const result = await handleSaveFile(message);
      sendResponse(result);
    })();
    return true;
  }
});

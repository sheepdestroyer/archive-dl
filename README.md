# Antenati Full-Res Downloader

A Manifest V3 Chrome extension for downloading archive scans from **Portale Antenati** (`antenati.cultura.gov.it`) at full zoomed-in native resolution.

## Features

- **In-viewer Full-Res button**: Injects a **Full Res** (*Haute Rés.*) download button directly into the Mirador viewer top bar (works in both embedded and fullscreen modes, and stays synced across SPA page flips).
- **True native full resolution**: Reads the scan's IIIF `info.json` dimensions, attempts a direct full-resolution download (verifying that the returned image matches the exact native pixel dimensions), and automatically falls back to fetching and stitching the 1:1 full-zoom IIIF tiles on an offscreen canvas.
- **Format choice**: Save as **JPEG** (original bytes when direct full-res is available, or high-quality 95% when stitched) or lossless **PNG**.
- **Page range downloads**: Download a single scan or a range of pages from the current register via the extension popup, saved sequentially into `Downloads/antenati/<archiveId>/` with live progress and cancellation.
- **English & French UI**: Ships with Chrome `_locales` (`en` / `fr`), automatically adapts to your browser or Portale Antenati language, and includes an instant `Auto / EN / FR` switcher in the popup header.
- **Cloudflare-friendly networking**: Fetches manifests, `info.json`, and tiles from the `antenati.cultura.gov.it` origin first, with an automatic background service worker + `declarativeNetRequest` header fallback if CORS blocks binary tile reads.

## Install in Chrome (Unpacked)

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder (`archive-dl`).
4. Open any archive scan on Portale Antenati, such as:
   `https://antenati.cultura.gov.it/ark:/12657/an_ua37751128/wrp7xoN`
5. Click **Full Res** (*Haute Rés.*) in the viewer's top bar, or click the extension icon in the Chrome toolbar to inspect the native pixel resolution, choose JPEG/PNG, switch languages, or download a range of pages.

## Development & Tests

Run the unit tests (requires Node.js 18+):

```bash
node --test tests/*.test.mjs
```

Regenerate PNG icons (requires Python + Pillow):

```bash
python3 scripts/generate_icons.py
```

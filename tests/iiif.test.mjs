import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const IIIF = require('../shared/iiif.js');

test('parseArkUrl extracts naan, archiveId, and scanId across URL variants', () => {
  assert.deepEqual(
    IIIF.parseArkUrl('https://antenati.cultura.gov.it/ark:/12657/an_ua37751128/wrp7xoN'),
    { naan: '12657', archiveId: 'an_ua37751128', scanId: 'wrp7xoN' }
  );

  assert.deepEqual(
    IIIF.parseArkUrl('https://antenati.cultura.gov.it/en/ark:/12657/an_ua37751128/w1qbzjk/?lang=en#viewer'),
    { naan: '12657', archiveId: 'an_ua37751128', scanId: 'w1qbzjk' }
  );

  assert.deepEqual(
    IIIF.parseArkUrl('/ark:/12657/an_ua37751128'),
    { naan: '12657', archiveId: 'an_ua37751128', scanId: null }
  );

  assert.deepEqual(
    IIIF.parseArkUrl('https://antenati.cultura.gov.it/search-registry/'),
    { naan: null, archiveId: null, scanId: null }
  );
});

test('extractScanIdFromIiifUrl parses IIIF image and info.json URLs', () => {
  assert.equal(
    IIIF.extractScanIdFromIiifUrl('https://iiif-antenati.cultura.gov.it/iiif/2/wrp7xoN/info.json'),
    'wrp7xoN'
  );
  assert.equal(
    IIIF.extractScanIdFromIiifUrl('https://iiif-antenati.cultura.gov.it/iiif/2/LPEXM8B/full/full/0/default.jpg'),
    'LPEXM8B'
  );
  assert.equal(IIIF.extractScanIdFromIiifUrl('https://example.com/nope'), null);
});

test('parseManifestCanvases parses real Antenati IIIF Presentation 2.0 manifest', () => {
  const sampleManifest = {
    '@context': 'http://iiif.io/api/presentation/2/context.json',
    '@id': 'https://dam-antenati.cultura.gov.it/antenati/containers/Lqym2nD/manifest',
    '@type': 'sc:Manifest',
    label: 'Atti di nascita - 1889',
    sequences: [
      {
        canvases: [
          {
            '@id': 'https://antenati.cultura.gov.it/ark:/12657/an_ua37751128/LPEXM8B',
            label: 'pag. 1',
            thumbnail: {
              '@id': 'https://iiif-antenati.cultura.gov.it/thumb/antenati/L/LP/LPE/LPEXM8B/007861441_02464-thumbnail.jpg',
            },
            images: [
              {
                resource: {
                  '@id': 'https://iiif-antenati.cultura.gov.it/iiif/2/LPEXM8B/full/full/0/default.jpg',
                  service: {
                    '@id': 'https://iiif-antenati.cultura.gov.it/iiif/2/LPEXM8B',
                  },
                },
              },
            ],
          },
          {
            '@id': 'https://antenati.cultura.gov.it/ark:/12657/an_ua37751128/wrp7xoN',
            label: 'pag. 2',
            images: [
              {
                resource: {
                  service: {
                    '@id': 'https://iiif-antenati.cultura.gov.it/iiif/2/wrp7xoN/',
                  },
                },
              },
            ],
          },
        ],
      },
    ],
  };

  const parsed = IIIF.parseManifestCanvases(sampleManifest);
  assert.equal(parsed.label, 'Atti di nascita - 1889');
  assert.equal(parsed.canvases.length, 2);
  assert.deepEqual(parsed.canvases[0], {
    index: 1,
    canvasId: 'https://antenati.cultura.gov.it/ark:/12657/an_ua37751128/LPEXM8B',
    scanId: 'LPEXM8B',
    serviceBase: 'https://iiif-antenati.cultura.gov.it/iiif/2/LPEXM8B',
    label: 'pag. 1',
    thumbnailUrl: 'https://iiif-antenati.cultura.gov.it/thumb/antenati/L/LP/LPE/LPEXM8B/007861441_02464-thumbnail.jpg',
    archiveStem: '007861441_02464',
  });
  assert.equal(parsed.canvases[1].serviceBase, 'https://iiif-antenati.cultura.gov.it/iiif/2/wrp7xoN');
});

test('parseCanvasCountText works across languages', () => {
  assert.deepEqual(IIIF.parseCanvasCountText('4 di 13'), { current: 4, total: 13 });
  assert.deepEqual(IIIF.parseCanvasCountText('4 of 13'), { current: 4, total: 13 });
  assert.deepEqual(IIIF.parseCanvasCountText('12 / 145'), { current: 12, total: 145 });
  assert.deepEqual(IIIF.parseCanvasCountText('invalid'), { current: null, total: null });
});

test('isDirectFullRestricted detects maxWidth, maxHeight, and maxArea limits', () => {
  assert.equal(
    IIIF.isDirectFullRestricted({ width: 2972, height: 2284, profile: ['http://iiif.io/api/image/2/level2.json'] }),
    false
  );
  assert.equal(
    IIIF.isDirectFullRestricted({
      width: 2972,
      height: 2284,
      profile: ['http://iiif.io/api/image/2/level2.json', { maxWidth: 1024 }],
    }),
    true
  );
  assert.equal(
    IIIF.isDirectFullRestricted({
      width: 2972,
      height: 2284,
      maxArea: 2_000_000,
    }),
    true
  );
  assert.equal(
    IIIF.isDirectFullRestricted({
      width: 2972,
      height: 2284,
      maxWidth: 4000,
      maxHeight: 4000,
    }),
    false
  );
});

test('computeTileGrid matches exact observed 1:1 Antenati tiles for w1qbzjk (3052x2268)', () => {
  const info = {
    '@id': 'https://iiif-antenati.cultura.gov.it/iiif/2/w1qbzjk',
    width: 3052,
    height: 2268,
    tiles: [{ width: 1024, height: 1024, scaleFactors: [1, 2, 4] }],
  };

  const grid = IIIF.computeTileGrid(info);
  assert.equal(grid.cols, 3);
  assert.equal(grid.rows, 3);
  assert.equal(grid.tiles.length, 9);

  // Top row
  assert.equal(grid.tiles[0].url, 'https://iiif-antenati.cultura.gov.it/iiif/2/w1qbzjk/0,0,1024,1024/1024,/0/default.jpg');
  assert.equal(grid.tiles[1].url, 'https://iiif-antenati.cultura.gov.it/iiif/2/w1qbzjk/1024,0,1024,1024/1024,/0/default.jpg');
  assert.equal(grid.tiles[2].url, 'https://iiif-antenati.cultura.gov.it/iiif/2/w1qbzjk/2048,0,1004,1024/1004,/0/default.jpg');

  // Bottom-right corner tile (y=2048, h=220, x=2048, w=1004)
  assert.deepEqual(grid.tiles[8], {
    col: 2,
    row: 2,
    x: 2048,
    y: 2048,
    width: 1004,
    height: 220,
    url: 'https://iiif-antenati.cultura.gov.it/iiif/2/w1qbzjk/2048,2048,1004,220/1004,/0/default.jpg',
  });
});

test('computeTileGrid matches wrp7xoN (2972x2284) edge tile sizes', () => {
  const info = {
    width: 2972,
    height: 2284,
    tiles: [{ width: 1024, scaleFactors: [1, 2, 4] }],
  };

  const grid = IIIF.computeTileGrid(info, 'https://iiif-antenati.cultura.gov.it/iiif/2/wrp7xoN');
  assert.equal(grid.cols, 3);
  assert.equal(grid.rows, 3);
  assert.equal(grid.tiles[2].width, 924);
  assert.equal(grid.tiles[6].height, 236);
  assert.equal(
    grid.tiles[8].url,
    'https://iiif-antenati.cultura.gov.it/iiif/2/wrp7xoN/2048,2048,924,236/924,/0/default.jpg'
  );
});

test('buildFilename creates clean, sortable filenames with optional batch subfolder', () => {
  assert.equal(
    IIIF.buildFilename({
      archiveId: 'an_ua37751128',
      scanId: 'wrp7xoN',
      pageIndex: 4,
      totalPages: 13,
      width: 2972,
      height: 2284,
      format: 'jpeg',
    }),
    'antenati_an_ua37751128_p04_wrp7xoN_2972x2284.jpg'
  );

  assert.equal(
    IIIF.buildFilename({
      archiveId: 'an_ua37751128',
      scanId: 'wrp7xoN',
      pageIndex: 4,
      totalPages: 120,
      width: 2972,
      height: 2284,
      format: 'png',
      subfolder: true,
    }),
    'antenati/an_ua37751128/antenati_an_ua37751128_p004_wrp7xoN_2972x2284.png'
  );
});

test('validatePageRange validates bounds properly', () => {
  assert.deepEqual(IIIF.validatePageRange(2, 5, 13), { valid: true, from: 2, to: 5, error: null });
  assert.equal(IIIF.validatePageRange(6, 3, 13).valid, false);
  assert.equal(IIIF.validatePageRange(0, 3, 13).valid, false);
  assert.equal(IIIF.validatePageRange(1, 20, 13).valid, false);
});

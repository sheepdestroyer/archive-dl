import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const I18N = require('../shared/i18n.js');

function extractPlaceholders(str) {
  return [...str.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

test('en and fr dictionaries in shared/i18n.js have exact key and placeholder parity', () => {
  const enKeys = Object.keys(I18N.MESSAGES.en).sort();
  const frKeys = Object.keys(I18N.MESSAGES.fr).sort();

  assert.deepEqual(frKeys, enKeys, 'French and English translation keys must match');

  for (const key of enKeys) {
    const enVal = I18N.MESSAGES.en[key];
    const frVal = I18N.MESSAGES.fr[key];
    assert.ok(typeof enVal === 'string' && enVal.trim().length > 0, `Empty en string for ${key}`);
    assert.ok(typeof frVal === 'string' && frVal.trim().length > 0, `Empty fr string for ${key}`);
    assert.deepEqual(
      extractPlaceholders(frVal),
      extractPlaceholders(enVal),
      `Placeholder mismatch for key "${key}"`
    );
  }
});

test('_locales/en and _locales/fr messages.json have matching non-empty keys', () => {
  const enLocale = JSON.parse(fs.readFileSync(new URL('../_locales/en/messages.json', import.meta.url), 'utf8'));
  const frLocale = JSON.parse(fs.readFileSync(new URL('../_locales/fr/messages.json', import.meta.url), 'utf8'));

  assert.deepEqual(Object.keys(frLocale).sort(), Object.keys(enLocale).sort());
  for (const key of Object.keys(enLocale)) {
    assert.ok(enLocale[key]?.message?.trim().length > 0);
    assert.ok(frLocale[key]?.message?.trim().length > 0);
  }
});

test('resolveLocale honors explicit preference and auto-detection signals', () => {
  assert.equal(I18N.resolveLocale({ preference: 'fr', uiLanguage: 'en-US' }), 'fr');
  assert.equal(I18N.resolveLocale({ preference: 'en', uiLanguage: 'fr-FR' }), 'en');
  assert.equal(I18N.resolveLocale({ preference: 'auto', uiLanguage: 'fr-FR' }), 'fr');
  assert.equal(
    I18N.resolveLocale({
      preference: 'auto',
      uiLanguage: 'it-IT',
      pageUrl: 'https://antenati.cultura.gov.it/ark:/12657/an_ua37751128/wrp7xoN?lang=fr',
    }),
    'fr'
  );
  assert.equal(
    I18N.resolveLocale({ preference: 'auto', uiLanguage: 'it-IT', pageLang: 'fr-FR' }),
    'fr'
  );
  assert.equal(
    I18N.resolveLocale({ preference: 'auto', uiLanguage: 'it-IT', pageLang: 'it', navigatorLang: 'de-DE' }),
    'en'
  );
});

test('translate interpolates variables cleanly in both EN and FR', () => {
  assert.equal(
    I18N.translate('stageStitchingTiles', { completed: 4, total: 9 }, 'en'),
    'Stitching full-zoom tiles (4/9)…'
  );
  assert.equal(
    I18N.translate('stageStitchingTiles', { completed: 4, total: 9 }, 'fr'),
    'Assemblage des tuiles plein zoom (4/9)…'
  );
});

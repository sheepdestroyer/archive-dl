/**
 * Shared internationalization (EN / FR) helper for Antenati Full-Res Downloader.
 * Supports automatic locale detection (Chrome UI language + Antenati page language)
 * as well as an explicit user override persisted in chrome.storage.local.
 */
(function initAntenatiI18n(globalScope) {
  'use strict';

  const MESSAGES = {
    en: {
      // Brand & header
      brandTitle: 'Antenati Full-Res',
      brandSubtitle: 'Portale Antenati Scan Downloader',
      languageLabel: 'Interface language',
      langAuto: 'Auto',
      langEn: 'EN',
      langFr: 'FR',

      // Popup states
      inspectingTab: 'Inspecting active tab…',
      inspectingTabAria: 'Inspecting current page',
      inactiveTitle: 'Open an Antenati archive scan',
      inactiveBody: 'Navigate to any digitized register on antenati.cultura.gov.it to download scans at full zoomed-in resolution.',
      openAntenati: 'Open Portale Antenati',
      reloadHint: 'Reload the Antenati tab once after installing the extension so the scan viewer can connect.',
      retry: 'Retry',

      // Metadata card
      defaultArchiveTitle: 'Portale Antenati Scan',
      metaPage: 'Page',
      metaResolution: 'Full Resolution',
      metaScanId: 'Scan ID',
      metaArchiveId: 'Archive ID',
      pageOfTotal: '{current} of {total}',
      singleScan: 'Single scan',
      detecting: 'Detecting…',
      detectedOnDownload: 'Detected on download',
      resolutionWithMp: '{width} × {height} px ({mp} MP)',

      // Controls & range
      formatLabel: 'Format',
      formatJpeg: 'JPEG (Original / High Quality)',
      formatPng: 'PNG (Lossless)',
      downloadCurrentBtn: 'Download Current Scan (Full Res)',
      preparingDownload: 'Preparing download…',
      cancel: 'Cancel',
      rangeSummary: 'Download Page Range',
      rangeHint: 'Downloads pages sequentially into {path}',
      rangeFrom: 'From',
      rangeTo: 'To',
      downloadRangeBtn: 'Download Selected Pages',
      startingCurrent: 'Starting full-resolution download…',
      startingRange: 'Starting pages {from}–{to}…',
      popupSavedSingle: 'Saved {width} × {height} px ({method}).',
      popupSavedRange: 'Saved {count} full-resolution scans.',
      popupSavedRangeOne: 'Saved 1 full-resolution scan.',
      methodDirectShort: 'direct full res',
      methodTilesShort: 'stitched ({count} tiles)',
      errorInvalidRange: 'Enter a valid page range between 1 and {total}.',
      errorReachTab: 'Could not reach the archive tab.',
      errorInspectPage: 'Unable to inspect this Antenati page.',

      // Mirador toolbar button & toasts
      toolbarBtnLabel: 'Full Res',
      toolbarBtnAria: 'Download full resolution scan',
      toolbarBtnTitle: 'Download full zoomed-in resolution scan',
      toolbarBtnBusyAria: 'Downloading full resolution scan',
      toolbarBtnLoading: 'Loading…',
      toastRegionAria: 'Download notifications',
      toastSrIntro: 'Archive download status announcements',
      toastCloseAria: 'Close notification',
      toastProgressAria: 'Download progress',

      // Download stages & notifications
      jobAlreadyRunning: 'A download is already in progress.',
      noScanDetected: 'No Antenati scan detected on this page. Open an archive scan and try again.',
      stageDownloadingTitle: 'Downloading full-resolution scan',
      stageDownloadingPageTitle: 'Downloading {page}',
      stageLocating: 'Locating current scan…',
      stageReadingInfo: 'Reading full resolution metadata…',
      stageRequestingFull: 'Requesting full scan ({width} × {height} px)…',
      stageStitchingTiles: 'Stitching full-zoom tiles ({completed}/{total})…',
      stageSaving: 'Saving image…',
      toastSavedTitle: 'Full-resolution scan saved',
      toastSavedMessage: '{page} ({width} × {height} px, {method})',
      methodDirectLong: 'direct full resolution',
      methodTilesLong: 'stitched from {count} 1:1 tiles',
      toastCancelledTitle: 'Download cancelled',
      toastCancelledMessage: 'Scan download was cancelled.',
      toastFailedTitle: 'Download failed',
      unableToDownload: 'Unable to download scan.',

      // Batch notifications
      batchPreparingTitle: 'Preparing batch download',
      batchLoadingManifest: 'Loading archive manifest…',
      batchDownloadingPageTitle: 'Downloading page {page} ({current} of {total})',
      batchSavedTitleOne: 'Saved 1 full-resolution scan',
      batchSavedTitleMany: 'Saved {count} full-resolution scans',
      batchSavedFolder: 'Pages {from}–{to} saved to Downloads/antenati/{archiveId}/',
      batchSavedSinglePage: 'Page {page} saved to Downloads.',
      batchCancelledTitle: 'Batch download cancelled',
      batchCancelledMessage: 'Stopped remaining scans.',
      batchFailedTitle: 'Batch download failed',
      batchFailedFallback: 'Batch download failed.',
      pageFallback: 'Page {page}',
    },

    fr: {
      // Brand & header
      brandTitle: 'Antenati Haute Rés.',
      brandSubtitle: 'Téléchargeur Portale Antenati',
      languageLabel: 'Langue de l’interface',
      langAuto: 'Auto',
      langEn: 'EN',
      langFr: 'FR',

      // Popup states
      inspectingTab: 'Analyse de l’onglet actif…',
      inspectingTabAria: 'Analyse de la page en cours',
      inactiveTitle: 'Ouvrez une archive Portale Antenati',
      inactiveBody: 'Accédez à un registre numérisé sur antenati.cultura.gov.it pour télécharger les numérisations en pleine résolution zoomée.',
      openAntenati: 'Ouvrir Portale Antenati',
      reloadHint: 'Rechargez l’onglet Antenati une fois après l’installation de l’extension pour connecter la visionneuse.',
      retry: 'Réessayer',

      // Metadata card
      defaultArchiveTitle: 'Archive Portale Antenati',
      metaPage: 'Page',
      metaResolution: 'Pleine résolution',
      metaScanId: 'ID image',
      metaArchiveId: 'ID archive',
      pageOfTotal: '{current} sur {total}',
      singleScan: 'Page unique',
      detecting: 'Détection…',
      detectedOnDownload: 'Détectée au téléchargement',
      resolutionWithMp: '{width} × {height} px ({mp} Mpx)',

      // Controls & range
      formatLabel: 'Format',
      formatJpeg: 'JPEG (Original / Haute qualité)',
      formatPng: 'PNG (Sans perte)',
      downloadCurrentBtn: 'Télécharger cette page (Haute Rés.)',
      preparingDownload: 'Préparation du téléchargement…',
      cancel: 'Annuler',
      rangeSummary: 'Télécharger une plage de pages',
      rangeHint: 'Télécharge les pages une par une dans {path}',
      rangeFrom: 'De',
      rangeTo: 'À',
      downloadRangeBtn: 'Télécharger les pages sélectionnées',
      startingCurrent: 'Démarrage du téléchargement haute résolution…',
      startingRange: 'Démarrage des pages {from}–{to}…',
      popupSavedSingle: 'Enregistré : {width} × {height} px ({method}).',
      popupSavedRange: '{count} numérisations haute résolution enregistrées.',
      popupSavedRangeOne: '1 numérisation haute résolution enregistrée.',
      methodDirectShort: 'haute rés. directe',
      methodTilesShort: 'assemblée ({count} tuiles)',
      errorInvalidRange: 'Saisissez une plage valide entre 1 et {total}.',
      errorReachTab: 'Impossible de communiquer avec l’onglet de l’archive.',
      errorInspectPage: 'Impossible d’analyser cette page Antenati.',

      // Mirador toolbar button & toasts
      toolbarBtnLabel: 'Haute Rés.',
      toolbarBtnAria: 'Télécharger la numérisation en pleine résolution',
      toolbarBtnTitle: 'Télécharger la numérisation en pleine résolution zoomée',
      toolbarBtnBusyAria: 'Téléchargement en pleine résolution en cours',
      toolbarBtnLoading: 'Chargement…',
      toastRegionAria: 'Notifications de téléchargement',
      toastSrIntro: 'Annonces d’état des téléchargements d’archives',
      toastCloseAria: 'Fermer la notification',
      toastProgressAria: 'Progression du téléchargement',

      // Download stages & notifications
      jobAlreadyRunning: 'Un téléchargement est déjà en cours.',
      noScanDetected: 'Aucune numérisation Antenati détectée sur cette page. Ouvrez une archive et réessayez.',
      stageDownloadingTitle: 'Téléchargement en pleine résolution',
      stageDownloadingPageTitle: 'Téléchargement : {page}',
      stageLocating: 'Recherche de la numérisation actuelle…',
      stageReadingInfo: 'Lecture des métadonnées haute résolution…',
      stageRequestingFull: 'Récupération de l’image complète ({width} × {height} px)…',
      stageStitchingTiles: 'Assemblage des tuiles plein zoom ({completed}/{total})…',
      stageSaving: 'Enregistrement de l’image…',
      toastSavedTitle: 'Numérisation enregistrée',
      toastSavedMessage: '{page} ({width} × {height} px, {method})',
      methodDirectLong: 'pleine résolution directe',
      methodTilesLong: 'assemblée à partir de {count} tuiles 1:1',
      toastCancelledTitle: 'Téléchargement annulé',
      toastCancelledMessage: 'Le téléchargement de la numérisation a été annulé.',
      toastFailedTitle: 'Échec du téléchargement',
      unableToDownload: 'Impossible de télécharger la numérisation.',

      // Batch notifications
      batchPreparingTitle: 'Préparation du téléchargement par lot',
      batchLoadingManifest: 'Chargement du manifeste de l’archive…',
      batchDownloadingPageTitle: 'Téléchargement page {page} ({current} sur {total})',
      batchSavedTitleOne: '1 numérisation haute résolution enregistrée',
      batchSavedTitleMany: '{count} numérisations haute résolution enregistrées',
      batchSavedFolder: 'Pages {from}–{to} enregistrées dans Téléchargements/antenati/{archiveId}/',
      batchSavedSinglePage: 'Page {page} enregistrée dans Téléchargements.',
      batchCancelledTitle: 'Téléchargement par lot annulé',
      batchCancelledMessage: 'Téléchargement des pages restantes arrêté.',
      batchFailedTitle: 'Échec du téléchargement par lot',
      batchFailedFallback: 'Le téléchargement par lot a échoué.',
      pageFallback: 'Page {page}',
    },
  };

  function normalizeLocale(value) {
    if (!value || typeof value !== 'string') return null;
    const lower = value.trim().toLowerCase();
    if (lower.startsWith('fr')) return 'fr';
    if (lower.startsWith('en')) return 'en';
    return null;
  }

  /**
   * Detect the best UI locale ('en' or 'fr').
   * Checks explicit user preference -> Chrome UI language -> page language/URL -> navigator.language.
   */
  function resolveLocale({ preference = 'auto', uiLanguage, pageLang, pageUrl, navigatorLang } = {}) {
    if (preference === 'fr' || preference === 'en') {
      return preference;
    }

    const fromUi = normalizeLocale(
      uiLanguage ??
        (typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage
          ? chrome.i18n.getUILanguage()
          : null)
    );
    if (fromUi) return fromUi;

    // Also inspect Antenati's page language (?lang=fr, /fr/..., or <html lang="fr">)
    const rawUrl = pageUrl ?? (typeof location !== 'undefined' ? location.href : '');
    if (typeof rawUrl === 'string' && /(?:[?&]lang=fr(?:&|$)|\/fr\/)/i.test(rawUrl)) {
      return 'fr';
    }

    const htmlLang =
      pageLang ?? (typeof document !== 'undefined' ? document.documentElement?.lang : '');
    const fromPage = normalizeLocale(htmlLang);
    if (fromPage) return fromPage;

    const fromNav = normalizeLocale(
      navigatorLang ?? (typeof navigator !== 'undefined' ? navigator.language : '')
    );
    return fromNav || 'en';
  }

  function translate(key, vars = null, locale = 'en') {
    const dict = MESSAGES[locale] || MESSAGES.en;
    let text = dict[key] ?? MESSAGES.en[key] ?? key;
    if (vars && typeof vars === 'object') {
      text = text.replace(/\{(\w+)\}/g, (_match, name) =>
        Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : `{${name}}`
      );
    }
    return text;
  }

  const api = {
    MESSAGES,
    normalizeLocale,
    resolveLocale,
    translate,
  };

  globalScope.AntenatiI18n = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);

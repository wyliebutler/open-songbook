// Instance-level branding & storage namespace defaults
(function (global) {
  'use strict';
  global.SONGBOOK_BRAND = {
    appSlug: 'open-songbook',
    defaultBandName: 'Open Songbook',
    storagePrefix: 'songbook_',
    idbName: 'OpenSongbookDB'
  };
})(typeof window !== 'undefined' ? window : globalThis);

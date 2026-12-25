(function () {
  'use strict';
  const origin = window.location.origin || '/';
  const hostLabel = window.location.host || origin;
  const urlLink = document.getElementById('guide-url-link');
  const hostInline = document.getElementById('guide-host-inline');
  const printBtn = document.getElementById('guide-print-btn');

  if (printBtn) {
    printBtn.addEventListener('click', () => window.print());
  }
  if (urlLink) {
    urlLink.href = origin;
    urlLink.textContent = hostLabel;
  }
  if (hostInline) {
    hostInline.textContent = hostLabel;
  }

  function applyTitle(songbookTitle) {
    if (!songbookTitle) return;
    document.title = songbookTitle + ' — Band Member Quick Guide';
    const hero = document.getElementById('guide-hero-title');
    const back = document.getElementById('guide-back-link');
    if (hero) hero.textContent = songbookTitle + ' — Band Quick Guide';
    if (back) back.textContent = '← Back to ' + songbookTitle;
    document.querySelectorAll('.js-songbook-name').forEach((el) => {
      el.textContent = songbookTitle;
    });
  }

  fetch('/api/auth/me', { credentials: 'same-origin' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => { if (d && d.songbookTitle) applyTitle(d.songbookTitle); })
    .catch(() => {});
})();

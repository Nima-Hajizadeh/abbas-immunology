/* Interactive Study Features — 100% Vanilla JS, Offline & Online Ready */
(function () {
  'use strict';

  // 1. Persian + English Normalization for Instant Search
  function normalizeText(str) {
    if (!str) return '';
    return str
      .toLowerCase()
      .replace(/[يیى]/g, 'ی')
      .replace(/[كک]/g, 'ک')
      .replace(/ة/g, 'ه')
      .replace(/[أإآ]/g, 'ا')
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/⁺/g, '+')
      .replace(/⁻/g, '-')
      .replace(/₀/g, '0')
      .replace(/\u200c/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function flashElement(el) {
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('flash-hit');
    void el.offsetWidth;
    el.classList.add('flash-hit');
  }

  // 2. Theme Toggle (Light / Dark Mode)
  const themeBtn = document.getElementById('btn-theme');
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    if (themeBtn) {
      themeBtn.textContent = theme === 'dark' ? '☀️ روز' : '🌙 شب';
      themeBtn.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
    }
    try { localStorage.setItem('immu_theme', theme); } catch (_) {}
  }
  let savedTheme = 'light';
  try { savedTheme = localStorage.getItem('immu_theme') || 'light'; } catch (_) {}
  applyTheme(savedTheme);
  if (themeBtn) {
    themeBtn.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme') || 'light';
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    });
  }

  // 3. Study Mode Toggles (Hide Helpers & Quick Review Mode)
  const btnHelpers = document.getElementById('btn-hide-helpers');
  const btnQuick = document.getElementById('btn-quick-review');
  const exitQrBtn = document.getElementById('btn-exit-qr');
  const exitHhBtn = document.getElementById('btn-exit-hh');

  function setHideHelpers(on) {
    if (on) setQuickReview(false);
    document.body.classList.toggle('hide-helpers', on);
    if (btnHelpers) {
      btnHelpers.classList.toggle('active', on);
      btnHelpers.textContent = on ? '📝 فقط جزوه خودم' : '📚 جزوه + تکمیلی';
      btnHelpers.setAttribute('aria-pressed', String(on));
    }
  }
  function setQuickReview(on) {
    if (on) setHideHelpers(false);
    document.body.classList.toggle('quick-review', on);
    if (btnQuick) {
      btnQuick.classList.toggle('active', on);
      btnQuick.setAttribute('aria-pressed', String(on));
    }
  }
  if (btnHelpers) btnHelpers.addEventListener('click', () => setHideHelpers(!document.body.classList.contains('hide-helpers')));
  if (btnQuick) btnQuick.addEventListener('click', () => setQuickReview(!document.body.classList.contains('quick-review')));
  if (exitQrBtn) exitQrBtn.addEventListener('click', () => setQuickReview(false));
  if (exitHhBtn) exitHhBtn.addEventListener('click', () => setHideHelpers(false));

  // 4. Mobile Sidebar TOC Drawer + Scroll Spy
  const sidebar = document.getElementById('sidebar');
  const drawerBg = document.getElementById('drawer-backdrop');
  const btnMenu = document.getElementById('btn-menu');
  const btnTocClose = document.getElementById('btn-toc-close');

  function toggleDrawer(open) {
    if (!sidebar || !drawerBg) return;
    sidebar.classList.toggle('open', open);
    drawerBg.classList.toggle('open', open);
  }
  if (btnMenu) btnMenu.addEventListener('click', () => toggleDrawer(true));
  if (btnTocClose) btnTocClose.addEventListener('click', () => toggleDrawer(false));
  if (drawerBg) drawerBg.addEventListener('click', () => toggleDrawer(false));

  const tocLinks = Array.from(document.querySelectorAll('.toc-link'));
  tocLinks.forEach((a) => {
    a.addEventListener('click', () => toggleDrawer(false));
  });

  const headings = tocLinks
    .map((a) => document.getElementById(a.getAttribute('href').slice(1)))
    .filter(Boolean);

  function updateScrollSpy() {
    if (!headings.length) return;
    const y = window.scrollY + 120;
    let activeId = headings[0].id;
    for (const h of headings) {
      if (h.offsetTop <= y) activeId = h.id;
      else break;
    }
    tocLinks.forEach((a) => {
      a.classList.toggle('active', a.getAttribute('href') === '#' + activeId);
    });
  }
  window.addEventListener('scroll', updateScrollSpy, { passive: true });
  updateScrollSpy();

  // 5. Jump to Handwritten Page
  const pageSelect = document.getElementById('page-jump');
  if (pageSelect) {
    pageSelect.addEventListener('change', () => {
      const val = pageSelect.value;
      if (!val) return;
      // Exit quick review if hidden
      if (document.body.classList.contains('quick-review')) setQuickReview(false);
      const target = document.getElementById('hw-page-' + val);
      if (target) flashElement(target);
      pageSelect.selectedIndex = 0;
    });
  }

  // 6. Instant Search (uses inline window.__SEARCH_INDEX__ or fetches ./search_index.json)
  let searchData = Array.isArray(window.__SEARCH_INDEX__) ? window.__SEARCH_INDEX__ : [];
  if (!searchData.length && window.location.protocol !== 'file:') {
    fetch('./search_index.json')
      .then((r) => r.json())
      .then((d) => { searchData = d; })
      .catch(() => {});
  }
  const normIndex = () => searchData.map((item) => ({
    item,
    hay: normalizeText(item.title + ' ' + item.text),
    compactHay: normalizeText(item.title + ' ' + item.text).replace(/\s+/g, ''),
  }));
  let prepared = null;

  const searchInput = document.getElementById('search-input');
  const searchResults = document.getElementById('search-results');

  function renderSearch(query) {
    if (!searchResults) return;
    const q = normalizeText(query);
    if (!q) {
      searchResults.classList.remove('open');
      searchResults.innerHTML = '';
      return;
    }
    if (!prepared || prepared.length !== searchData.length) prepared = normIndex();
    const qCompact = q.replace(/\s+/g, '');
    const tokens = q.split(' ').filter(Boolean);

    const hits = [];
    for (const entry of prepared) {
      const allMatch = tokens.every((t) => entry.hay.includes(t)) || (qCompact.length >= 2 && entry.compactHay.includes(qCompact));
      if (allMatch) {
        hits.push(entry.item);
        if (hits.length >= 16) break;
      }
    }

    if (!hits.length) {
      searchResults.innerHTML = '<div class="sr-empty">موردی پیدا نشد.</div>';
      searchResults.classList.add('open');
      return;
    }

    searchResults.innerHTML = hits
      .map((h) => {
        const pg = h.page ? `ص ${h.page_fa || h.page}` : 'واژه‌نامه';
        return `<button type="button" class="sr-item" data-target="${h.id}">
          <div class="sr-meta"><span class="sr-badge">${h.kind}</span><span>${pg}</span></div>
          <div class="sr-snippet">${h.snippet}</div>
        </button>`;
      })
      .join('');
    searchResults.classList.add('open');
  }

  if (searchInput && searchResults) {
    searchInput.addEventListener('input', (e) => renderSearch(e.target.value));
    searchResults.addEventListener('click', (e) => {
      const btn = e.target.closest('.sr-item');
      if (!btn) return;
      const id = btn.getAttribute('data-target');
      searchResults.classList.remove('open');
      if (document.body.classList.contains('quick-review')) setQuickReview(false);
      const target = document.getElementById(id);
      if (target) flashElement(target);
    });
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.search-wrap')) searchResults.classList.remove('open');
    });
  }

  // Keyboard shortcuts: / or Ctrl/Cmd+K -> Search; Esc -> close modals/search
  document.addEventListener('keydown', (e) => {
    if ((e.key === '/' || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) && document.activeElement !== searchInput) {
      if (e.key === '/' && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
      e.preventDefault();
      if (searchInput) searchInput.focus();
    } else if (e.key === 'Escape') {
      if (searchResults) searchResults.classList.remove('open');
      closeLightbox();
      closeGlossary();
      toggleDrawer(false);
    }
  });

  // 7. Interactive SVG Lightbox with Zoom
  const lbModal = document.getElementById('lightbox-modal');
  const lbTitle = document.getElementById('lightbox-title');
  const lbStage = document.getElementById('lightbox-stage');
  const lbZoomIn = document.getElementById('lb-zoom-in');
  const lbZoomOut = document.getElementById('lb-zoom-out');
  const lbZoomReset = document.getElementById('lb-zoom-reset');
  const lbClose = document.getElementById('lb-close');
  let zoomLevel = 1;

  function applyZoom() {
    if (!lbStage) return;
    lbStage.style.transform = `scale(${zoomLevel.toFixed(2)})`;
    if (lbZoomReset) lbZoomReset.textContent = Math.round(zoomLevel * 100) + '%';
  }
  function openLightbox(card) {
    if (!lbModal || !lbStage) return;
    const svg = card.querySelector('svg');
    const cap = card.getAttribute('data-caption') || 'نمودار';
    if (!svg) return;
    lbStage.innerHTML = '';
    lbStage.appendChild(svg.cloneNode(true));
    if (lbTitle) lbTitle.textContent = cap;
    zoomLevel = 1;
    applyZoom();
    lbModal.classList.add('open');
  }
  function closeLightbox() {
    if (lbModal) lbModal.classList.remove('open');
  }

  document.querySelectorAll('.diagram-card').forEach((card) => {
    card.addEventListener('click', () => openLightbox(card));
  });
  if (lbZoomIn) lbZoomIn.addEventListener('click', () => { zoomLevel = Math.min(2.6, zoomLevel + 0.25); applyZoom(); });
  if (lbZoomOut) lbZoomOut.addEventListener('click', () => { zoomLevel = Math.max(0.6, zoomLevel - 0.25); applyZoom(); });
  if (lbZoomReset) lbZoomReset.addEventListener('click', () => { zoomLevel = 1; applyZoom(); });
  if (lbClose) lbClose.addEventListener('click', closeLightbox);
  if (lbModal) {
    lbModal.addEventListener('click', (e) => { if (e.target === lbModal) closeLightbox(); });
    lbModal.addEventListener('wheel', (e) => {
      if (!lbModal.classList.contains('open')) return;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomLevel = Math.max(0.6, Math.min(2.6, zoomLevel + (e.deltaY < 0 ? 0.15 : -0.15)));
        applyZoom();
      }
    }, { passive: false });
  }

  // 8. Glossary Modal
  const glModal = document.getElementById('glossary-modal');
  const btnGl = document.getElementById('btn-glossary');
  const glClose = document.getElementById('gl-close');
  const glFilter = document.getElementById('glossary-filter');

  function closeGlossary() {
    if (glModal) glModal.classList.remove('open');
  }
  if (btnGl && glModal) {
    btnGl.addEventListener('click', () => {
      glModal.classList.add('open');
      if (glFilter) { glFilter.value = ''; filterGlossary(''); glFilter.focus(); }
    });
  }
  if (glClose) glClose.addEventListener('click', closeGlossary);
  if (glModal) glModal.addEventListener('click', (e) => { if (e.target === glModal) closeGlossary(); });

  function filterGlossary(q) {
    const nq = normalizeText(q);
    document.querySelectorAll('.gl-row').forEach((row) => {
      const hay = normalizeText(row.getAttribute('data-hay') || '');
      row.style.display = (!nq || hay.includes(nq)) ? 'flex' : 'none';
    });
  }
  if (glFilter) glFilter.addEventListener('input', (e) => filterGlossary(e.target.value));
  document.querySelectorAll('.gl-jump').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tid = btn.getAttribute('data-target');
      closeGlossary();
      if (document.body.classList.contains('quick-review')) setQuickReview(false);
      const target = document.getElementById(tid);
      if (target) flashElement(target);
    });
  });
})();

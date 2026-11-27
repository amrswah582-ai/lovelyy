/* ============================================================
   Lovelyy — كل اللي بيحرك الهدية
   ============================================================ */
(() => {
  'use strict';

  const CFG = window.LOVELYY_CONFIG || {};
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const DAY_MS = 86400000;
  const UNLOCK_KEY = 'lovelyy:unlockedAt';
  const DB_NAME = 'lovelyy-db';
  const DB_VERSION = 1;
  const STORE = 'items';
  const REMEMBER_DAYS = Math.max(0, Number(CFG.site && CFG.site.rememberDays) || 30);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const state = {
    added: { photo: [], song: [], note: [], date: [] },
    photoURLs: new Map(),
    songURLs: new Map(),
    photos: [],
    songs: [],
    notes: [],
    dates: [],
    lightboxList: [],
    lightboxIndex: 0,
    currentSongId: null,
    isPlaying: false,
    isUnlocked: false,
    started: false,
    activeOverlay: null,
    lastFocus: null,
    addType: 'photo',
    failedAttempts: 0,
    checkingPassword: false,
    toastTimer: 0,
    whisperTimer: 0,
    whisperIndex: -1,
    lastAudioErrorAt: 0,
    seeking: false,
    storageError: false
  };

  const els = {};
  const closeTimers = new WeakMap();
  let audio = null;
  let dbPromise = null;

  const numberFmt = new Intl.NumberFormat('en-US');
  const longDateFmt = new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
  const shortDateFmt = new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short' });

  const ICON = (name, cls = 'icon') =>
    `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;

  /* ------------------------------------------------------------
     أدوات صغيرة
     ------------------------------------------------------------ */

  function cacheEls() {
    [
      'lockScreen', 'lockCard', 'unlockForm', 'unlockBtn', 'passwordInput', 'togglePassword',
      'lockError', 'lockHint', 'hintBtn', 'site', 'topbar', 'scrollProgress', 'menuBtn',
      'mobileNav', 'lockBtn', 'mobileLockBtn', 'heroPolaroids', 'heroTitle', 'togetherDays',
      'togetherClock', 'togetherSince', 'statDays', 'statPhotos', 'statSongs', 'statNotes',
      'storyTitle', 'storyText', 'storySignature', 'galleryGrid', 'galleryCount', 'addPhotoBtn',
      'addSongBtn', 'addSongBtn2', 'playlist', 'songsCount', 'audio', 'npKicker', 'npTitle',
      'npArtist', 'vinyl', 'playBtn', 'prevBtn', 'nextBtn', 'seek', 'curTime', 'durTime',
      'addNoteBtn', 'notesGrid', 'addDateBtn', 'timeline', 'fab', 'heartBtn', 'finaleWhisper',
      'footerLockBtn', 'backupBtn', 'year', 'lightbox', 'lbImg', 'lbCaption', 'lbCount',
      'lbClose', 'lbPrev', 'lbNext', 'addModal', 'addClose', 'photoForm', 'photoFile',
      'photoCaption', 'photoDate', 'songForm', 'songFile', 'songTitle', 'songArtist',
      'noteForm', 'noteTitle', 'noteBody', 'noteDate', 'dateForm', 'dateTitle', 'dateValue',
      'dateNote', 'dateRepeat', 'noteModal', 'noteClose', 'noteModalTitle', 'noteViewDate',
      'noteViewBody', 'backupModal', 'backupClose', 'exportBtn', 'importInput', 'toast',
      'heartBurst', 'ambientHearts'
    ].forEach((id) => { els[id] = document.getElementById(id); });

    els.addTabs = $$('.add-tab');
    els.addPanels = $$('.add-panel');
    els.heroReveals = $$('.hero .reveal');
    audio = els.audio;
  }

  function safeGet(key) {
    try { return localStorage.getItem(key); } catch (err) { return null; }
  }

  function safeSet(key, value) {
    try { localStorage.setItem(key, value); } catch (err) { /* private mode */ }
  }

  function safeRemove(key) {
    try { localStorage.removeItem(key); } catch (err) { /* private mode */ }
  }

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function formatNum(value) {
    const n = Number(value) || 0;
    try { return numberFmt.format(n); } catch (err) { return String(n); }
  }

  function parseDate(value) {
    if (!value) return null;
    if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
    const text = String(value).trim();
    const match = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) {
      return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    }
    const date = new Date(text);
    return isNaN(date.getTime()) ? null : date;
  }

  function formatDate(value) {
    const date = parseDate(value);
    return date ? longDateFmt.format(date) : '';
  }

  function formatShortDate(value) {
    const date = parseDate(value);
    return date ? shortDateFmt.format(date) : '';
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function daysTogether() {
    const start = parseDate(CFG.site && CFG.site.startDate);
    if (!start) return 0;
    return Math.max(0, Math.floor((Date.now() - start.getTime()) / DAY_MS));
  }

  function uid() {
    return `i_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  }

  function toast(message, type = 'ok') {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.classList.toggle('toast--error', type === 'error');
    els.toast.classList.add('is-visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => {
      els.toast.classList.remove('is-visible');
    }, 3400);
  }

  async function sha256(text) {
    if (!window.crypto || !window.crypto.subtle) {
      throw new Error('Web Crypto غير متاح في المتصفح ده');
    }
    const bytes = new TextEncoder().encode(text);
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  }

  function negativeNumber(value) {
    return Math.max(0, Number(value) || 0);
  }

  function animateNumber(node, target, duration = 1150) {
    if (!node) return;
    const from = negativeNumber(node.dataset.value);
    const to = negativeNumber(target);
    if (reduceMotion || from === to) {
      node.dataset.value = String(to);
      node.textContent = formatNum(to);
      return;
    }
    const started = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const value = Math.round(from + (to - from) * eased);
      node.textContent = formatNum(value);
      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        node.dataset.value = String(to);
        node.textContent = formatNum(to);
      }
    };
    requestAnimationFrame(step);
  }

  /* ------------------------------------------------------------
     تشغيل الصفحة
     ------------------------------------------------------------ */

  function init() {
    cacheEls();

    if (!CFG || !CFG.site) {
      if (els.lockError) {
        els.lockError.textContent = 'إعدادات الموقع ناقصة… راجع ملف assets/js/config.js';
      }
      if (els.unlockBtn) els.unlockBtn.disabled = true;
      return;
    }

    hydrateConfig();
    bindEvents();
    buildAmbientHearts();
    refreshCollections();
    renderAll();
    updateClock();
    window.setInterval(updateClock, 1000);

    const params = new URLSearchParams(window.location.search);
    if (params.get('lock') === '1') safeRemove(UNLOCK_KEY);

    loadAdded().then(() => {
      renderAll();
    });

    if (shouldStayUnlocked()) {
      unlock({ instant: true });
    }
  }

  function hydrateConfig() {
    const site = CFG.site || {};
    $$('[data-her]').forEach((node) => { node.textContent = site.her || 'حبيبتي'; });
    $$('[data-him]').forEach((node) => { node.textContent = site.him || 'اللي بيحبك'; });

    if (site.startDate && els.togetherSince) {
      els.togetherSince.textContent = `من ${formatDate(site.startDate)}`;
    }

    if (els.lockHint) {
      els.lockHint.textContent = (CFG.password && CFG.password.hint) || 'فكر في اليوم اللي بدأ فيه كل حاجة 🤍';
    }

    const story = CFG.story || {};
    if (els.storyTitle && story.title) setStoryTitle(story.title);
    if (els.storyText && Array.isArray(story.paragraphs)) {
      els.storyText.innerHTML = '';
      story.paragraphs.filter(Boolean).forEach((paragraph) => {
        const p = document.createElement('p');
        p.textContent = paragraph;
        els.storyText.appendChild(p);
      });
    }
    if (els.storySignature && story.signature) {
      els.storySignature.textContent = story.signature;
    }

    if (els.year) els.year.textContent = String(new Date().getFullYear());
  }

  function setStoryTitle(title) {
    const words = String(title).trim().split(/\s+/).filter(Boolean);
    if (!els.storyTitle) return;
    els.storyTitle.textContent = '';
    if (words.length < 2) {
      els.storyTitle.textContent = words.join(' ');
      return;
    }
    const last = words.pop();
    els.storyTitle.appendChild(document.createTextNode(`${words.join(' ')} `));
    const span = document.createElement('span');
    span.className = 'grad-text';
    span.textContent = last;
    els.storyTitle.appendChild(span);
  }

  function shouldStayUnlocked() {
    const stamp = Number(safeGet(UNLOCK_KEY));
    if (!stamp || REMEMBER_DAYS === 0) return false;
    return Date.now() - stamp < REMEMBER_DAYS * DAY_MS;
  }

  function updateClock() {
    const start = parseDate(CFG.site && CFG.site.startDate);
    if (!start) {
      if (els.togetherDays) els.togetherDays.textContent = '0';
      return;
    }

    const diff = Date.now() - start.getTime();
    if (diff < 0) {
      if (els.togetherDays) els.togetherDays.textContent = '0';
      if (els.togetherClock) els.togetherClock.textContent = 'لسه بادين';
      if (els.togetherSince) els.togetherSince.textContent = 'لسه بادين';
      return;
    }

    const days = Math.floor(diff / DAY_MS);
    const rest = diff % DAY_MS;
    const hours = Math.floor(rest / 3600000);
    const minutes = Math.floor((rest % 3600000) / 60000);
    const seconds = Math.floor((rest % 60000) / 1000);

    if (els.togetherDays) els.togetherDays.textContent = formatNum(days);
    if (els.togetherClock) els.togetherClock.textContent = `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  }

  function updateStats(animate = false) {
    const values = [
      daysTogether(),
      state.photos.length,
      state.songs.length,
      state.notes.length
    ];
    const nodes = [els.statDays, els.statPhotos, els.statSongs, els.statNotes];
    nodes.forEach((node, index) => {
      if (!node) return;
      if (animate) {
        animateNumber(node, values[index]);
      } else {
        node.dataset.value = String(values[index]);
        node.textContent = formatNum(values[index]);
      }
    });
  }

  function refreshCollections() {
    const configPhotos = (CFG.photos || [])
      .filter((photo) => photo && photo.src)
      .map((photo, index) => ({ ...photo, id: `cfg-photo-${index}`, isLocal: false }));

    const configSongs = (CFG.songs || [])
      .filter((song) => song && (song.title || song.src))
      .map((song, index) => ({ ...song, id: `cfg-song-${index}`, isLocal: false }));

    const configNotes = (CFG.notes || [])
      .filter((note) => note && (note.title || note.body))
      .map((note, index) => ({ ...note, id: `cfg-note-${index}`, isLocal: false }));

    const configDates = (CFG.dates || [])
      .filter((date) => date && (date.title || date.date))
      .map((date, index) => ({ ...date, id: `cfg-date-${index}`, isLocal: false }));

    state.photos = [...state.added.photo, ...configPhotos];
    state.songs = [...state.added.song, ...configSongs];
    state.notes = [...state.added.note, ...configNotes];
    state.dates = [...state.added.date, ...configDates];
  }

  function renderAll() {
    refreshCollections();
    renderHeroPolaroids();
    renderGallery();
    renderSongs();
    renderNotes();
    renderDates();
    updateStats(false);
  }

  function buildAmbientHearts() {
    if (!els.ambientHearts || reduceMotion) return;
    els.ambientHearts.innerHTML = '';
    for (let i = 0; i < 14; i += 1) {
      const heart = document.createElement('span');
      heart.className = 'ambient-heart';
      heart.textContent = i % 3 === 0 ? '❥' : '♥';
      heart.style.left = `${4 + Math.random() * 92}%`;
      heart.style.setProperty('--size', `${8 + Math.random() * 13}px`);
      heart.style.setProperty('--dur', `${19 + Math.random() * 22}s`);
      heart.style.setProperty('--delay', `${-Math.random() * 38}s`);
      heart.style.setProperty('--opacity', (0.07 + Math.random() * 0.16).toFixed(2));
      heart.style.setProperty('--blur', `${Math.random() * 1.4}px`);
      els.ambientHearts.appendChild(heart);
    }
  }

  /* ------------------------------------------------------------
     فتح الهدية والقفل
     ------------------------------------------------------------ */

  function showLockError(message) {
    if (els.lockError) els.lockError.textContent = message;
  }

  function revealHint(show) {
    if (!els.lockHint || !els.hintBtn) return;
    els.lockHint.hidden = !show;
    els.hintBtn.textContent = show ? 'اخفي التلميح' : 'مش فاكر الباسورد؟';
  }

  function togglePasswordVisibility() {
    const showing = els.passwordInput.type === 'text';
    els.passwordInput.type = showing ? 'password' : 'text';
    els.togglePassword.setAttribute('aria-pressed', String(!showing));
    els.togglePassword.setAttribute('aria-label', showing ? 'إظهار الباسورد' : 'إخفاء الباسورد');
    const use = els.togglePassword.querySelector('use');
    if (use) use.setAttribute('href', showing ? '#i-eye' : '#i-eye-off');
    els.passwordInput.focus({ preventScroll: true });
  }

  async function handleUnlock(event) {
    event.preventDefault();
    if (state.checkingPassword) return;

    const value = els.passwordInput.value;
    if (!value) {
      showLockError('اكتب الباسورد الأول 🤍');
      els.passwordInput.focus();
      return;
    }

    const expected = String((CFG.password && CFG.password.sha256) || '').trim().toLowerCase();
    if (!expected) {
      showLockError('مفيش باسورد متظبط… راجع ملف assets/js/config.js');
      return;
    }

    state.checkingPassword = true;
    setBusy(els.unlockBtn, true, 'بنتأكد…');
    els.lockCard.classList.remove('is-shaking');
    showLockError('');

    try {
      const digest = await sha256(value);
      if (digest === expected) {
        els.passwordInput.value = '';
        revealHint(false);
        unlock();
      } else {
        state.failedAttempts += 1;
        showLockError(
          state.failedAttempts >= 2
            ? 'لسه مش ده… بص على التلميح تحت 👇'
            : 'مش ده الباسورد… جرّب تاني 🤍'
        );
        els.passwordInput.select();
        void els.lockCard.offsetWidth;
        els.lockCard.classList.add('is-shaking');
        if (state.failedAttempts >= 2) revealHint(true);
      }
    } catch (err) {
      console.error(err);
      showLockError('المتصفح مش قادر يتحقق من الباسورد. جرّب تفتح الموقع من سيرفر محلي أو متصفح تاني.');
    } finally {
      state.checkingPassword = false;
      setBusy(els.unlockBtn, false);
    }
  }

  function unlock(options = {}) {
    if (state.isUnlocked) return;
    const instant = Boolean(options.instant);
    state.isUnlocked = true;
    safeSet(UNLOCK_KEY, String(Date.now()));

    document.body.classList.remove('is-locked');
    els.site.inert = false;
    els.site.removeAttribute('inert');
    els.site.removeAttribute('aria-hidden');
    els.site.classList.add('is-ready');
    els.lockScreen.classList.add('is-open');

    const finishLock = () => { els.lockScreen.hidden = true; };
    if (instant) {
      finishLock();
    } else {
      window.setTimeout(finishLock, reduceMotion ? 80 : 720);
    }

    startPage();

    if (!instant) {
      window.setTimeout(() => {
        if (!els.heroTitle) return;
        els.heroTitle.setAttribute('tabindex', '-1');
        els.heroTitle.focus({ preventScroll: true });
      }, reduceMotion ? 100 : 800);
    }
  }

  function startPage() {
    if (state.started) return;
    state.started = true;

    els.heroReveals.forEach((node, index) => {
      node.style.transitionDelay = `${Math.min(index, 6) * 70}ms`;
    });

    setupReveals();
    onScroll();
    updateStats(true);
  }

  function setupReveals() {
    const items = $$('.reveal');
    if (!('IntersectionObserver' in window) || reduceMotion) {
      items.forEach((item) => item.classList.add('is-visible'));
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -55px 0px' });

    items.forEach((item) => observer.observe(item));
  }

  function updateActiveNav() {
    const links = $$('[data-nav]');
    if (!links.length) return;
    const sections = [];
    links.forEach((link) => {
      const section = document.getElementById(link.dataset.nav);
      if (section && !sections.includes(section)) sections.push(section);
    });
    const marker = window.innerHeight * 0.42;
    let active = '';
    sections.forEach((section) => {
      const rect = section.getBoundingClientRect();
      if (rect.top <= marker && rect.bottom > marker) active = section.id;
    });
    links.forEach((link) => link.classList.toggle('is-active', link.dataset.nav === active));
  }

  function onScroll() {
    if (els.topbar) els.topbar.classList.toggle('is-scrolled', window.scrollY > 12);
    if (els.scrollProgress) {
      const doc = document.documentElement;
      const max = doc.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      els.scrollProgress.style.transform = `scaleX(${progress})`;
    }
    if (state.isUnlocked) updateActiveNav();
  }

  function lockSite() {
    if (audio) audio.pause();
    safeRemove(UNLOCK_KEY);
    window.location.reload();
  }

  function openMenu() {
    if (!els.mobileNav) return;
    els.mobileNav.hidden = false;
    els.mobileNav.classList.add('is-open');
    els.menuBtn.setAttribute('aria-expanded', 'true');
  }

  function closeMenu() {
    if (!els.mobileNav) return;
    els.mobileNav.classList.remove('is-open');
    els.mobileNav.hidden = true;
    els.menuBtn.setAttribute('aria-expanded', 'false');
  }

  /* ------------------------------------------------------------
     الطبقات والتركيز
     ------------------------------------------------------------ */

  function syncPageModes() {
    const anyOverlay = Boolean(document.querySelector('.overlay:not([hidden])'));
    document.body.classList.toggle('no-scroll', anyOverlay);
    if (state.isUnlocked) els.site.inert = anyOverlay;
  }

  function openOverlay(overlay, focusTarget) {
    if (!overlay) return;
    const pending = closeTimers.get(overlay);
    if (pending) {
      clearTimeout(pending);
      closeTimers.delete(overlay);
    }

    document.querySelectorAll('.overlay:not([hidden])').forEach((other) => {
      if (other === overlay) return;
      other.classList.remove('is-open');
      other.hidden = true;
    });

    if (!state.activeOverlay) {
      state.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }

    overlay.hidden = false;
    void overlay.offsetWidth;
    overlay.classList.add('is-open');
    state.activeOverlay = overlay;
    syncPageModes();

    window.setTimeout(() => {
      if (state.activeOverlay !== overlay) return;
      const target = focusTarget || overlay.querySelector('.overlay__close, button, input, textarea, a[href]');
      if (target) target.focus({ preventScroll: true });
    }, 70);
  }

  function closeOverlay(overlay) {
    if (!overlay || overlay.hidden) return;
    overlay.classList.remove('is-open');
    if (state.activeOverlay === overlay) state.activeOverlay = null;

    const timer = window.setTimeout(() => {
      overlay.hidden = true;
      syncPageModes();
      if (!state.activeOverlay && state.lastFocus && document.contains(state.lastFocus)) {
        const target = state.lastFocus;
        state.lastFocus = null;
        if (!target.closest('[hidden]')) target.focus({ preventScroll: true });
      }
    }, 260);
    closeTimers.set(overlay, timer);
  }

  function trapFocus(event, overlay) {
    const focusables = $$(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      overlay
    ).filter((node) => node.offsetWidth || node.offsetHeight || node.getClientRects().length);

    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];

    if (event.shiftKey) {
      if (document.activeElement === first || !overlay.contains(document.activeElement)) {
        event.preventDefault();
        last.focus();
      }
    } else if (document.activeElement === last || !overlay.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
    }
  }

  function setBusy(button, busy, label = 'بيتحفظ…') {
    if (!button) return;
    if (busy) {
      if (!button.dataset.savedHtml) button.dataset.savedHtml = button.innerHTML;
      button.disabled = true;
      button.textContent = label;
    } else {
      button.disabled = false;
      if (button.dataset.savedHtml) {
        button.innerHTML = button.dataset.savedHtml;
        delete button.dataset.savedHtml;
      }
    }
  }

  /* ------------------------------------------------------------
     التخزين المحلي (IndexedDB)
     ------------------------------------------------------------ */

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB غير متاح'));
        return;
      }
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE)) {
          const store = database.createObjectStore(STORE, { keyPath: 'id' });
          store.createIndex('type', 'type', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('فشل فتح قاعدة البيانات'));
      request.onblocked = () => reject(new Error('قاعدة البيانات مقفولة'));
    });
    return dbPromise;
  }

  function dbRequest(mode, build) {
    return openDB().then((database) => new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const store = transaction.objectStore(STORE);
      const request = build(store);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('فشل طلب قاعدة البيانات'));
    }));
  }

  const dbGetAll = () => dbRequest('readonly', (store) => store.getAll());
  const dbGet = (id) => dbRequest('readonly', (store) => store.get(id));
  const dbPut = (item) => dbRequest('readwrite', (store) => store.put(item));
  const dbDelete = (id) => dbRequest('readwrite', (store) => store.delete(id));

  async function loadAdded() {
    let items;
    try {
      items = await dbGetAll();
      state.storageError = false;
    } catch (err) {
      console.warn('Lovelyy: التخزين المحلي غير متاح', err);
      state.storageError = true;
      return;
    }

    items.sort((a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0));

    const next = { photo: [], song: [], note: [], date: [] };
    const nextPhotoURLs = new Map();
    const nextSongURLs = new Map();

    items.forEach((item) => {
      if (!item || !item.id || !['photo', 'song', 'note', 'date'].includes(item.type)) return;

      if (item.type === 'photo') {
        if (!(item.blob instanceof Blob)) return;
        let url = state.photoURLs.get(item.id);
        if (!url) url = URL.createObjectURL(item.blob);
        nextPhotoURLs.set(item.id, url);
        next.photo.push({ ...item, src: url, isLocal: true });
      } else if (item.type === 'song') {
        if (!(item.blob instanceof Blob)) return;
        let url = state.songURLs.get(item.id);
        if (!url) url = URL.createObjectURL(item.blob);
        nextSongURLs.set(item.id, url);
        next.song.push({ ...item, src: url, isLocal: true });
      } else if (item.type === 'note') {
        next.note.push({ ...item, isLocal: true });
      } else {
        next.date.push({ ...item, isLocal: true });
      }
    });

    state.photoURLs.forEach((url, id) => {
      if (!nextPhotoURLs.has(id)) URL.revokeObjectURL(url);
    });
    state.songURLs.forEach((url, id) => {
      if (!nextSongURLs.has(id)) URL.revokeObjectURL(url);
    });

    state.added = next;
    state.photoURLs = nextPhotoURLs;
    state.songURLs = nextSongURLs;
  }

  /* ------------------------------------------------------------
     شيت الإضافة
     ------------------------------------------------------------ */

  function setAddTab(type) {
    const valid = ['photo', 'song', 'note', 'date'];
    const nextType = valid.includes(type) ? type : 'photo';
    state.addType = nextType;

    els.addTabs.forEach((tab) => {
      const active = tab.dataset.addTab === nextType;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });

    els.addPanels.forEach((panel) => {
      panel.hidden = panel.dataset.panel !== nextType;
    });

    if (nextType === 'note' && els.noteDate && !els.noteDate.value) {
      els.noteDate.value = todayISO();
    }
  }

  function openAdd(type = 'photo') {
    setAddTab(type);
    const activeTab = els.addTabs.find((tab) => tab.dataset.addTab === state.addType);
    openOverlay(els.addModal, activeTab);
  }

  function resetForm(form) {
    if (!form) return;
    form.reset();
    const name = form.querySelector('[data-file-name]');
    if (name) name.textContent = '';
  }

  /* ------------------------------------------------------------
     الهيرو + الصور + اللايت بوكس
     ------------------------------------------------------------ */

  function renderHeroPolaroids() {
    if (!els.heroPolaroids) return;
    const photos = state.photos.filter((photo) => photo.src).slice(0, 3);
    els.heroPolaroids.innerHTML = '';

    photos.forEach((photo) => {
      const figure = document.createElement('figure');
      figure.className = 'polaroid';

      const img = document.createElement('img');
      img.src = photo.src;
      img.alt = '';
      img.loading = 'eager';
      img.decoding = 'async';
      img.addEventListener('error', () => { img.src = 'assets/img/photo-1.svg'; }, { once: true });

      const caption = document.createElement('figcaption');
      caption.className = 'polaroid__caption';
      caption.textContent = photo.caption || 'ذكرى';

      figure.append(img, caption);
      els.heroPolaroids.appendChild(figure);
    });
  }

  function makeDeleteButton(label, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'item-del';
    button.setAttribute('aria-label', `احذف ${label}`);
    button.innerHTML = ICON('trash');
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      handler();
    });
    return button;
  }

  function emptyState({ icon = 'heart', title, text, button, onClick }) {
    const wrap = document.createElement('div');
    wrap.className = 'empty-state';

    const iconWrap = document.createElement('div');
    iconWrap.className = 'empty-state__icon';
    iconWrap.innerHTML = ICON(icon);

    const heading = document.createElement('h3');
    heading.textContent = title;

    const paragraph = document.createElement('p');
    paragraph.textContent = text;

    wrap.append(iconWrap, heading, paragraph);

    if (button) {
      const action = document.createElement('button');
      action.type = 'button';
      action.className = 'btn btn--soft';
      action.textContent = button;
      action.addEventListener('click', onClick);
      wrap.appendChild(action);
    }
    return wrap;
  }

  function renderGallery() {
    if (!els.galleryGrid) return;
    const photos = state.photos;
    els.galleryGrid.innerHTML = '';

    if (els.galleryCount) {
      els.galleryCount.textContent = photos.length ? `${photos.length} صورة` : '';
    }

    if (!photos.length) {
      els.galleryGrid.appendChild(emptyState({
        icon: 'image',
        title: 'لسه مفيش صور هنا',
        text: 'أول صورة بينا ليها مكان مخصوص… ضيفها وابدأ الحكاية.',
        button: 'ضيف أول صورة',
        onClick: () => openAdd('photo')
      }));
      return;
    }

    photos.forEach((photo, index) => {
      const card = document.createElement('figure');
      card.className = 'photo-card';

      const media = document.createElement('button');
      media.type = 'button';
      media.className = 'photo-card__media';
      media.setAttribute('aria-label', `افتح صورة: ${photo.caption || 'ذكرى'}`);

      const img = document.createElement('img');
      img.src = photo.src;
      img.alt = photo.caption || 'صورة من ذكرياتنا';
      img.loading = index > 2 ? 'lazy' : 'eager';
      img.decoding = 'async';
      img.addEventListener('error', () => { img.src = 'assets/img/photo-1.svg'; }, { once: true });
      media.appendChild(img);
      media.addEventListener('click', () => openLightbox(index));

      const captionWrap = document.createElement('figcaption');
      const caption = document.createElement('span');
      caption.className = 'photo-card__caption';
      caption.textContent = photo.caption || 'ذكرى من ذكرياتنا';

      const date = document.createElement('span');
      date.className = 'photo-card__date';
      date.textContent = photo.date ? formatShortDate(photo.date) : '';

      captionWrap.append(caption, date);
      card.append(media, captionWrap);

      if (photo.isLocal) {
        card.appendChild(makeDeleteButton('الصورة', () => deleteLocal(photo, 'الصورة')));
      }

      els.galleryGrid.appendChild(card);
    });
  }

  function openLightbox(index) {
    if (!state.photos.length) return;
    state.lightboxList = state.photos.slice();
    state.lightboxIndex = Math.max(0, Math.min(index, state.lightboxList.length - 1));
    updateLightbox();
    openOverlay(els.lightbox, els.lbClose);
  }

  function updateLightbox() {
    const list = state.lightboxList;
    const photo = list[state.lightboxIndex];
    if (!photo) return;

    els.lbImg.src = photo.src;
    els.lbImg.alt = photo.caption || 'صورة من ذكرياتنا';
    els.lbCaption.textContent = photo.caption || '';
    els.lbCount.textContent = `${formatNum(state.lightboxIndex + 1)} / ${formatNum(list.length)}`;
    els.lbPrev.hidden = list.length < 2;
    els.lbNext.hidden = list.length < 2;
  }

  function stepPhoto(direction) {
    const length = state.lightboxList.length;
    if (length < 2) return;
    state.lightboxIndex = (state.lightboxIndex + direction + length) % length;
    updateLightbox();
  }

  /* ------------------------------------------------------------
     الرسايل
     ------------------------------------------------------------ */

  function renderNotes() {
    if (!els.notesGrid) return;
    const notes = state.notes;
    els.notesGrid.innerHTML = '';

    if (!notes.length) {
      els.notesGrid.appendChild(emptyState({
        icon: 'mail',
        title: 'لسه مفيش رسايل',
        text: 'كل حاجة حبيت تقولها ومقلتهاش… اكتبها هنا وسيبها لوقتها.',
        button: 'اكتب أول رسالة',
        onClick: () => openAdd('note')
      }));
      return;
    }

    notes.forEach((note) => {
      const card = document.createElement('article');
      card.className = 'note-card';

      const content = document.createElement('div');
      content.className = 'note-card__content';

      const top = document.createElement('div');
      top.className = 'note-card__top';

      const seal = document.createElement('span');
      seal.className = 'note-card__seal';
      seal.innerHTML = ICON('heart', 'icon icon--fill');

      const noteDate = document.createElement('span');
      noteDate.className = 'note-card__date';
      const dateValue = note.date || (note.createdAt ? new Date(note.createdAt) : '');
      noteDate.textContent = formatDate(dateValue);

      top.append(seal, noteDate);

      const title = document.createElement('h3');
      title.className = 'note-card__title';
      title.textContent = note.title || 'رسالة من القلب';

      const preview = document.createElement('p');
      preview.className = 'note-card__preview';
      preview.textContent = (note.body || '').trim().slice(0, 230);

      const cta = document.createElement('span');
      cta.className = 'note-card__cta';
      cta.innerHTML = `اقرا الرسالة ${ICON('chevron-left')}`;

      content.append(top, title, preview, cta);

      const hit = document.createElement('button');
      hit.type = 'button';
      hit.className = 'note-card__hit';
      hit.setAttribute('aria-label', `اقرا رسالة: ${note.title || 'رسالة من القلب'}`);
      hit.addEventListener('click', () => openNote(note));

      card.append(content, hit);
      if (note.isLocal) {
        card.appendChild(makeDeleteButton('الرسالة', () => deleteLocal(note, 'الرسالة')));
      }
      els.notesGrid.appendChild(card);
    });
  }

  function openNote(note) {
    if (!note) return;
    els.noteModalTitle.textContent = note.title || 'رسالة من القلب';
    const dateValue = note.date || (note.createdAt ? new Date(note.createdAt) : '');
    els.noteViewDate.textContent = formatDate(dateValue);
    els.noteViewBody.textContent = note.body || '';
    openOverlay(els.noteModal, els.noteClose);
  }

  /* ------------------------------------------------------------
     التواريخ
     ------------------------------------------------------------ */

  function dateInfo(item) {
    const date = parseDate(item.date);
    if (!date) return { label: '', state: 'past', timestamp: 0 };

    const today = startOfDay(new Date());
    if (item.repeat) {
      const next = new Date(today.getFullYear(), date.getMonth(), date.getDate());
      if (next < today) next.setFullYear(today.getFullYear() + 1);
      const days = Math.round((next - today) / DAY_MS);
      if (days === 0) return { label: 'النهاردة 🎉', state: 'today', timestamp: next.getTime() };
      return { label: `باقي ${formatNum(days)} يوم`, state: 'upcoming', timestamp: next.getTime() };
    }

    const diff = Math.round((startOfDay(date) - today) / DAY_MS);
    if (diff === 0) return { label: 'النهاردة', state: 'today', timestamp: date.getTime() };
    if (diff > 0) return { label: `باقي ${formatNum(diff)} يوم`, state: 'upcoming', timestamp: date.getTime() };
    return { label: `فات ${formatNum(Math.abs(diff))} يوم`, state: 'past', timestamp: date.getTime() };
  }

  function renderDates() {
    if (!els.timeline) return;
    els.timeline.innerHTML = '';

    if (!state.dates.length) {
      els.timeline.appendChild(emptyState({
        icon: 'calendar',
        title: 'لسه مفيش تواريخ',
        text: 'أول يوم، أول «بحبك»، وأول مرة عيدنا مع بعض… سجلها هنا.',
        button: 'ضيف أول تاريخ',
        onClick: () => openAdd('date')
      }));
      return;
    }

    state.dates.forEach((item) => {
      const info = dateInfo(item);
      const wrap = document.createElement('div');
      wrap.className = 'tl-item';
      if (info.state === 'upcoming') wrap.classList.add('is-upcoming');
      if (info.state === 'today') wrap.classList.add('is-upcoming', 'is-today');

      const dot = document.createElement('span');
      dot.className = 'tl-dot';
      dot.setAttribute('aria-hidden', 'true');

      const card = document.createElement('div');
      card.className = 'tl-card';

      const top = document.createElement('div');
      top.className = 'tl-top';

      const title = document.createElement('h3');
      title.className = 'tl-title';
      title.textContent = item.title || 'تاريخ مميز';

      const badge = document.createElement('span');
      badge.className = 'tl-badge';
      badge.textContent = info.label;

      top.append(title, badge);

      const dateRow = document.createElement('div');
      dateRow.className = 'tl-date';
      const dateIcon = document.createElement('span');
      dateIcon.innerHTML = ICON('calendar');
      const dateText = document.createElement('span');
      const repeatText = item.repeat ? ' · كل سنة' : '';
      dateText.textContent = `${formatDate(item.date)}${repeatText}`;
      dateRow.append(dateIcon, dateText);

      card.append(top, dateRow);

      if (item.note) {
        const note = document.createElement('p');
        note.className = 'tl-note';
        note.textContent = item.note;
        card.appendChild(note);
      }

      if (item.isLocal) {
        card.appendChild(makeDeleteButton('التاريخ', () => deleteLocal(item, 'التاريخ')));
      }

      wrap.append(dot, card);
      els.timeline.appendChild(wrap);
    });
  }

  async function deleteLocal(item, label) {
    if (!item || !item.isLocal) return;
    const feminine = label !== 'التاريخ';
    if (!window.confirm(`${feminine ? 'هتتحذف' : 'هيتحذف'} ${label} من الموقع… متأكد؟`)) return;

    try {
      if (item.type === 'song' && state.currentSongId === item.id) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        state.currentSongId = null;
        updatePlaylistState();
        setPlaying(false);
      }
      await dbDelete(item.id);
      await loadAdded();
      renderAll();
      toast(`${feminine ? 'اتحذفت' : 'اتحذف'} ${label}… بس الذكرى فضلت 🤍`);
    } catch (err) {
      console.error(err);
      toast('مقدرتش أحذفها… جرّب تاني', 'error');
    }
  }

  /* ------------------------------------------------------------
     الأغاني والمشغل
     ------------------------------------------------------------ */

  function renderSongs() {
    if (!els.playlist) return;

    if (state.currentSongId && !state.songs.some((song) => song.id === state.currentSongId)) {
      if (audio) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }
      state.currentSongId = null;
      state.isPlaying = false;
    }

    els.playlist.innerHTML = '';
    if (els.songsCount) {
      els.songsCount.textContent = state.songs.length ? `${state.songs.length} أغنية` : '';
    }

    if (!state.songs.length) {
      const empty = document.createElement('div');
      empty.className = 'playlist__empty';
      empty.textContent = 'لسه مفيش أغاني… اضغط + وضيف أول أغنية بتفكرك بينا.';
      els.playlist.appendChild(empty);
    }

    state.songs.forEach((song, index) => {
      const row = document.createElement('div');
      row.className = 'track';
      row.dataset.id = song.id;

      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'track__main';
      main.setAttribute(
        'aria-label',
        song.src ? `شغّل ${song.title || 'الأغنية'}` : `ضيف ملف ${song.title || 'الأغنية'}`
      );
      main.addEventListener('click', () => onTrackClick(song));

      const number = document.createElement('span');
      number.className = 'track__num';
      number.textContent = String(index + 1).padStart(2, '0');

      const eq = document.createElement('span');
      eq.className = 'eq';
      eq.setAttribute('aria-hidden', 'true');
      eq.innerHTML = '<i></i><i></i><i></i>';

      const info = document.createElement('span');
      info.className = 'track__info';

      const title = document.createElement('span');
      title.className = 'track__title';
      title.textContent = song.title || 'أغنية بدون اسم';

      const artist = document.createElement('span');
      artist.className = 'track__artist';
      artist.textContent = song.artist || (song.src ? 'من أغانينا' : 'لسه مفيش ملف');

      info.append(title, artist);
      main.append(number, eq, info);

      if (!song.src) {
        const badge = document.createElement('span');
        badge.className = 'track__badge';
        badge.textContent = 'ضيف الملف';
        main.appendChild(badge);
      }

      row.appendChild(main);

      if (song.isLocal) {
        const actions = document.createElement('div');
        actions.className = 'track__actions';
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'track__del';
        del.setAttribute('aria-label', `احذف ${song.title || 'الأغنية'}`);
        del.innerHTML = ICON('trash');
        del.addEventListener('click', () => deleteLocal(song, 'الأغنية'));
        actions.appendChild(del);
        row.appendChild(actions);
      }

      els.playlist.appendChild(row);
    });

    updatePlaylistState();
    updatePlayerMeta();
  }

  function onTrackClick(song) {
    if (!song) return;
    if (!song.src) {
      openAdd('song');
      toast('ضيف ملف الأغنية… وبعدها هتشتغل من هنا 🤍');
      return;
    }
    if (state.currentSongId === song.id) {
      togglePlayback();
      return;
    }
    playSong(song);
  }

  function playSong(song) {
    if (!song || !song.src) return;
    state.currentSongId = song.id;
    audio.pause();
    audio.src = song.src;
    audio.load();
    resetProgressBar();
    updatePlayerMeta();
    updatePlaylistState();

    const promise = audio.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch((err) => {
        if (err && err.name === 'AbortError') return;
        console.warn('Lovelyy audio:', err);
        if (err && err.name === 'NotAllowedError') {
          toast('المتصفح منع التشغيل… دوس على زرار التشغيل تاني');
        } else {
          handleAudioError();
        }
      });
    }
  }

  function togglePlayback() {
    if (!audio) return;

    if (!state.currentSongId) {
      const first = state.songs.find((song) => song.src);
      if (first) {
        playSong(first);
      } else {
        openAdd('song');
        toast('لسه مفيش أغنية… ضيف أغنيتك الأول 🤍');
      }
      return;
    }

    if (audio.paused) {
      const promise = audio.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch((err) => {
          if (err && err.name === 'NotAllowedError') {
            toast('المتصفح منع التشغيل… دوس تاني');
          } else {
            handleAudioError();
          }
        });
      }
    } else {
      audio.pause();
    }
  }

  function setPlaying(playing) {
    state.isPlaying = Boolean(playing);
    setPlayIcon(state.isPlaying);
    if (els.vinyl) {
      els.vinyl.classList.toggle('is-spinning', state.isPlaying && Boolean(state.currentSongId));
    }
    updatePlaylistState();
  }

  function setPlayIcon(playing) {
    if (!els.playBtn) return;
    const use = els.playBtn.querySelector('use');
    if (use) use.setAttribute('href', playing ? '#i-pause' : '#i-play');
    els.playBtn.setAttribute('aria-label', playing ? 'وقّف الأغنية' : 'شغّل الأغنية');
  }

  function updatePlaylistState() {
    if (!els.playlist) return;
    $$('.track', els.playlist).forEach((row) => {
      const active = row.dataset.id === state.currentSongId;
      row.classList.toggle('is-active', active);
      row.classList.toggle('is-playing', active && state.isPlaying);
    });
  }

  function updatePlayerMeta() {
    if (!els.npTitle) return;
    const song = state.songs.find((item) => item.id === state.currentSongId);

    if (!song) {
      els.npKicker.textContent = 'أغانينا';
      els.npTitle.textContent = 'اختار أغنية من القايمة';
      els.npArtist.textContent = 'أغانينا كلها هنا… مستنية تتدغدغ';
      if (els.vinyl) els.vinyl.classList.remove('is-spinning');
      return;
    }

    els.npKicker.textContent = 'دلوقتي بتسمع';
    els.npTitle.textContent = song.title || 'أغنية';
    els.npArtist.textContent = song.artist || 'من أغانينا';
    if (els.vinyl) {
      els.vinyl.classList.toggle('is-spinning', state.isPlaying);
    }
  }

  function formatTime(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hours > 0) return `${hours}:${pad2(minutes)}:${pad2(secs)}`;
    return `${minutes}:${pad2(secs)}`;
  }

  function updateProgress() {
    if (!audio || !els.seek) return;
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    const current = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;

    els.curTime.textContent = formatTime(current);
    els.durTime.textContent = duration ? formatTime(duration) : '0:00';
    els.seek.disabled = !duration || !state.currentSongId;
    els.seek.max = String(duration || 100);
    if (!state.seeking) els.seek.value = String(current);

    const progress = duration ? Math.min(100, (current / duration) * 100) : 0;
    els.seek.style.setProperty('--progress', `${progress}%`);
  }

  function resetProgressBar() {
    if (!els.seek) return;
    els.curTime.textContent = '0:00';
    els.durTime.textContent = '0:00';
    els.seek.value = '0';
    els.seek.max = '100';
    els.seek.disabled = true;
    els.seek.style.setProperty('--progress', '0%');
  }

  function nextSong(direction = 1) {
    const playable = state.songs.filter((song) => song.src);
    if (!playable.length) {
      toast('ضيف أغنيتك الأول… وبعدها نسمعها مع بعض 🤍');
      return;
    }
    let index = playable.findIndex((song) => song.id === state.currentSongId);
    if (index === -1) {
      index = direction > 0 ? 0 : playable.length - 1;
    } else {
      index = (index + direction + playable.length) % playable.length;
    }
    playSong(playable[index]);
  }

  function handleAudioError() {
    const now = Date.now();
    if (now - state.lastAudioErrorAt < 2800) return;
    state.lastAudioErrorAt = now;
    setPlaying(false);
    toast('في مشكلة في ملف الأغنية… جرّب تضيفه تاني أو تقلل حجمه', 'error');
  }

  /* ------------------------------------------------------------
     إضافة الصور والأغاني والرسايل والتواريخ
     ------------------------------------------------------------ */

  function readAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error || new Error('فشل قراءة الملف'));
      reader.readAsDataURL(file);
    });
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('صيغة الصورة غير مدعومة'));
      image.src = src;
    });
  }

  async function compressImage(file) {
    const dataUrl = await readAsDataURL(file);
    const image = await loadImage(dataUrl);
    const maxSide = 1600;
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('الكانفس مش متاح');
    context.fillStyle = '#fbf7ff';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);

    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('فشل ضغط الصورة'));
      }, 'image/jpeg', 0.84);
    });
  }

  async function handlePhotoSubmit(event) {
    event.preventDefault();
    const file = els.photoFile.files && els.photoFile.files[0];
    if (!file) {
      toast('اختار صورة الأول 🤍', 'error');
      return;
    }
    if (!file.type.startsWith('image/')) {
      toast('الملف ده مش صورة… اختار JPG أو PNG', 'error');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      toast('الصورة كبيرة أوي… اختار صورة أقل من 30 ميجا', 'error');
      return;
    }

    const button = els.photoForm.querySelector('button[type="submit"]');
    setBusy(button, true, 'بنضغط الصورة…');

    try {
      const blob = await compressImage(file);
      const item = {
        id: uid(),
        type: 'photo',
        caption: els.photoCaption.value.trim().slice(0, 120),
        date: els.photoDate.value || '',
        blob,
        createdAt: Date.now(),
        name: file.name
      };
      await dbPut(item);
      await loadAdded();
      renderAll();
      resetForm(els.photoForm);
      closeOverlay(els.addModal);
      toast('الصورة بقت جزء من الحكاية 🤍');
    } catch (err) {
      console.error(err);
      toast('مقدرتش أضيف الصورة… جرّب صورة تانية أو متصفح تاني', 'error');
    } finally {
      setBusy(button, false);
    }
  }

  async function handleSongSubmit(event) {
    event.preventDefault();
    const file = els.songFile.files && els.songFile.files[0];
    if (!file) {
      toast('اختار ملف الأغنية الأول 🎵', 'error');
      return;
    }
    if (file.type && !file.type.startsWith('audio/')) {
      toast('الملف ده مش صوت… اختار MP3 أو M4A', 'error');
      return;
    }
    if (file.size > 30 * 1024 * 1024) {
      toast('الأغنية كبيرة أوي… خليها أقل من 30 ميجا', 'error');
      return;
    }

    const button = els.songForm.querySelector('button[type="submit"]');
    setBusy(button, true, 'بنرفع الأغنية…');

    try {
      const fallbackTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const item = {
        id: uid(),
        type: 'song',
        title: els.songTitle.value.trim().slice(0, 80) || fallbackTitle || 'أغنية جديدة',
        artist: els.songArtist.value.trim().slice(0, 80),
        blob: file,
        mime: file.type || '',
        createdAt: Date.now(),
        name: file.name
      };
      await dbPut(item);
      await loadAdded();
      renderAll();
      resetForm(els.songForm);
      closeOverlay(els.addModal);
      toast('الأغنية اتضافت… دوس عليها واسمعها 🤍');
    } catch (err) {
      console.error(err);
      toast('مقدرتش أضيف الأغنية… جرّب ملف أصغر أو متصفح تاني', 'error');
    } finally {
      setBusy(button, false);
    }
  }

  async function handleNoteSubmit(event) {
    event.preventDefault();
    const body = els.noteBody.value.trim();
    if (!body) {
      toast('اكتب حاجة في الرسالة الأول ✍️', 'error');
      els.noteBody.focus();
      return;
    }

    const button = els.noteForm.querySelector('button[type="submit"]');
    setBusy(button, true);

    try {
      const item = {
        id: uid(),
        type: 'note',
        title: els.noteTitle.value.trim().slice(0, 80) || 'رسالة من القلب',
        body: body.slice(0, 2000),
        date: els.noteDate.value || todayISO(),
        createdAt: Date.now()
      };
      await dbPut(item);
      await loadAdded();
      renderAll();
      resetForm(els.noteForm);
      closeOverlay(els.addModal);
      toast('الرسالة اتحفظت… هتفضل هنا لما تحتاجها 🤍');
    } catch (err) {
      console.error(err);
      toast('مقدرتش أحفظ الرسالة… جرّب تاني', 'error');
    } finally {
      setBusy(button, false);
    }
  }

  async function handleDateSubmit(event) {
    event.preventDefault();
    const title = els.dateTitle.value.trim();
    const date = els.dateValue.value;
    if (!title) {
      toast('اكتب اسم المناسبة الأول', 'error');
      els.dateTitle.focus();
      return;
    }
    if (!date) {
      toast('اختار تاريخ المناسبة', 'error');
      els.dateValue.focus();
      return;
    }

    const button = els.dateForm.querySelector('button[type="submit"]');
    setBusy(button, true);

    try {
      const item = {
        id: uid(),
        type: 'date',
        title: title.slice(0, 80),
        date,
        note: els.dateNote.value.trim().slice(0, 300),
        repeat: els.dateRepeat.checked,
        createdAt: Date.now()
      };
      await dbPut(item);
      await loadAdded();
      renderAll();
      resetForm(els.dateForm);
      closeOverlay(els.addModal);
      toast('التاريخ اتضاف… وفضل جزء من الحكاية 🤍');
    } catch (err) {
      console.error(err);
      toast('مقدرتش أحفظ التاريخ… جرّب تاني', 'error');
    } finally {
      setBusy(button, false);
    }
  }

  /* ------------------------------------------------------------
     النسخة الاحتياطية
     ------------------------------------------------------------ */

  function dataURLToBlob(dataUrl, fallbackType) {
    const parts = String(dataUrl).split(',');
    const meta = parts[0] || '';
    const match = meta.match(/data:([^;]+)/);
    const mime = (match && match[1]) || fallbackType || 'application/octet-stream';
    const binary = atob(parts[1] || '');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mime });
  }

  async function exportBackup() {
    if (!els.exportBtn) return;
    setBusy(els.exportBtn, true, 'بنجهز النسخة…');

    try {
      const items = await dbGetAll();
      if (!items.length) {
        toast('مفيش حاجات مضافة لسه… ضيف ذكرى الأول 🤍');
        return;
      }

      const output = [];
      for (const item of items) {
        const copy = { ...item };
        if (copy.blob instanceof Blob) {
          copy.blobData = await readAsDataURL(copy.blob);
          copy.blobType = copy.blob.type || copy.mime || '';
          delete copy.blob;
        }
        output.push(copy);
      }

      const payload = {
        app: 'Lovelyy',
        version: 1,
        exportedAt: new Date().toISOString(),
        items: output
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `lovelyy-backup-${todayISO()}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2500);
      toast('النسخة نزلت… خليها في مكان أمين 🤍');
    } catch (err) {
      console.error(err);
      toast('مقدرتش أجهز النسخة… جرّب تاني', 'error');
    } finally {
      setBusy(els.exportBtn, false);
    }
  }

  async function importBackup(file) {
    if (!file) return;
    let imported = 0;
    let skipped = 0;

    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      if (!payload || !Array.isArray(payload.items)) {
        throw new Error('صيغة غير معروفة');
      }

      for (const raw of payload.items) {
        if (!raw || typeof raw !== 'object' || !raw.id || !['photo', 'song', 'note', 'date'].includes(raw.type)) {
          skipped += 1;
          continue;
        }

        const existing = await dbGet(raw.id);
        if (existing) {
          skipped += 1;
          continue;
        }

        const copy = { ...raw };
        if (copy.blobData) {
          const fallback = copy.type === 'photo' ? 'image/jpeg' : copy.type === 'song' ? 'audio/mpeg' : '';
          copy.blob = dataURLToBlob(copy.blobData, copy.blobType || fallback);
          delete copy.blobData;
          delete copy.blobType;
        }

        if ((copy.type === 'photo' || copy.type === 'song') && !(copy.blob instanceof Blob)) {
          skipped += 1;
          continue;
        }

        delete copy.isLocal;
        delete copy.src;
        await dbPut(copy);
        imported += 1;
      }

      await loadAdded();
      renderAll();

      if (imported) {
        toast(
          skipped
            ? `تم استيراد ${formatNum(imported)} ذكرى، وتجاهلنا ${formatNum(skipped)} موجودين قبل كده`
            : `تم استيراد ${formatNum(imported)} ذكرى بنجاح 🤍`
        );
        closeOverlay(els.backupModal);
      } else {
        toast('مفيش حاجات جديدة في النسخة دي');
      }
    } catch (err) {
      console.error(err);
      toast('الملف مش واضح… تأكد إنه نسخة Lovelyy', 'error');
    } finally {
      if (els.importInput) els.importInput.value = '';
    }
  }

  /* ------------------------------------------------------------
     قلوب الختام
     ------------------------------------------------------------ */

  const whispers = ['بحبك ❤️', 'دايمًا 🤍', 'مش هتترمي', 'قلبي عندك', 'إنتي البداية'];

  function burstHearts(x, y, count = 22) {
    if (reduceMotion || !els.heartBurst) return;
    for (let i = 0; i < count; i += 1) {
      const heart = document.createElement('span');
      heart.className = 'burst-heart';
      heart.textContent = Math.random() > 0.45 ? '♥' : '❤';
      heart.style.left = `${x}px`;
      heart.style.top = `${y}px`;
      heart.style.setProperty('--dx', `${(Math.random() - 0.5) * 440}px`);
      heart.style.setProperty('--dy', `${-80 - Math.random() * 400}px`);
      heart.style.setProperty('--rot', `${(Math.random() - 0.5) * 130}deg`);
      heart.style.setProperty('--size', `${12 + Math.random() * 22}px`);
      heart.style.setProperty('--scale', (0.2 + Math.random() * 0.4).toFixed(2));
      heart.style.animationDelay = `${Math.random() * 0.16}s`;
      els.heartBurst.appendChild(heart);
      window.setTimeout(() => heart.remove(), 1900);
    }
  }

  function updateWhisper() {
    if (!els.finaleWhisper) return;
    state.whisperIndex = (state.whisperIndex + 1) % whispers.length;
    els.finaleWhisper.classList.add('is-swapping');
    clearTimeout(state.whisperTimer);
    state.whisperTimer = window.setTimeout(() => {
      els.finaleWhisper.textContent = whispers[state.whisperIndex];
      els.finaleWhisper.classList.remove('is-swapping');
    }, 160);
  }

  /* ------------------------------------------------------------
     تشغيل الأغاني والربط النهائي
     ------------------------------------------------------------ */

  function handleEnded() {
    const playable = state.songs.filter((song) => song.src);
    if (playable.length > 1) {
      nextSong(1);
      return;
    }
    setPlaying(false);
    if (audio) audio.currentTime = 0;
    resetProgressBar();
    updatePlaylistState();
    updatePlayerMeta();
  }

  function bindEvents() {
    if (els.unlockForm) els.unlockForm.addEventListener('submit', handleUnlock);
    if (els.togglePassword) els.togglePassword.addEventListener('click', togglePasswordVisibility);
    if (els.hintBtn) {
      els.hintBtn.addEventListener('click', () => {
        if (!els.lockHint) return;
        revealHint(els.lockHint.hidden);
      });
    }

    [els.lockBtn, els.mobileLockBtn, els.footerLockBtn].forEach((button) => {
      if (button) button.addEventListener('click', lockSite);
    });

    if (els.menuBtn) {
      els.menuBtn.addEventListener('click', () => {
        if (!els.mobileNav) return;
        if (els.mobileNav.classList.contains('is-open')) closeMenu();
        else openMenu();
      });
    }

    $$('[data-nav]').forEach((link) => {
      link.addEventListener('click', closeMenu);
    });

    document.addEventListener('click', (event) => {
      if (!els.mobileNav || els.mobileNav.hidden) return;
      if (event.target instanceof Element && event.target.closest('.topbar')) return;
      closeMenu();
    });

    window.addEventListener('scroll', onScroll, { passive: true });

    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (state.isUnlocked) updateActiveNav();
      }, 120);
    });

    const addButtons = [
      [els.addPhotoBtn, 'photo'],
      [els.addSongBtn, 'song'],
      [els.addSongBtn2, 'song'],
      [els.addNoteBtn, 'note'],
      [els.addDateBtn, 'date'],
      [els.fab, 'photo']
    ];
    addButtons.forEach(([button, type]) => {
      if (button) button.addEventListener('click', () => openAdd(type));
    });

    els.addTabs.forEach((tab, index) => {
      tab.addEventListener('click', () => setAddTab(tab.dataset.addTab));
      tab.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        let nextIndex = index;
        if (event.key === 'ArrowLeft') nextIndex = (index + 1) % els.addTabs.length;
        else if (event.key === 'ArrowRight') nextIndex = (index - 1 + els.addTabs.length) % els.addTabs.length;
        else if (event.key === 'Home') nextIndex = 0;
        else if (event.key === 'End') nextIndex = els.addTabs.length - 1;
        setAddTab(els.addTabs[nextIndex].dataset.addTab);
        els.addTabs[nextIndex].focus();
      });
    });

    [els.photoFile, els.songFile].forEach((input) => {
      if (!input) return;
      input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        const target = input.form && input.form.querySelector('[data-file-name]');
        if (target) target.textContent = file ? file.name : '';
      });
    });

    if (els.photoForm) els.photoForm.addEventListener('submit', handlePhotoSubmit);
    if (els.songForm) els.songForm.addEventListener('submit', handleSongSubmit);
    if (els.noteForm) els.noteForm.addEventListener('submit', handleNoteSubmit);
    if (els.dateForm) els.dateForm.addEventListener('submit', handleDateSubmit);

    if (els.addClose) els.addClose.addEventListener('click', () => closeOverlay(els.addModal));
    if (els.lbClose) els.lbClose.addEventListener('click', () => closeOverlay(els.lightbox));
    if (els.noteClose) els.noteClose.addEventListener('click', () => closeOverlay(els.noteModal));
    if (els.backupClose) els.backupClose.addEventListener('click', () => closeOverlay(els.backupModal));

    $$('.overlay').forEach((overlay) => {
      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) closeOverlay(overlay);
      });
    });

    if (els.lbPrev) els.lbPrev.addEventListener('click', () => stepPhoto(-1));
    if (els.lbNext) els.lbNext.addEventListener('click', () => stepPhoto(1));

    if (els.backupBtn) els.backupBtn.addEventListener('click', () => openOverlay(els.backupModal, els.backupClose));
    if (els.exportBtn) els.exportBtn.addEventListener('click', exportBackup);
    if (els.importInput) {
      els.importInput.addEventListener('change', (event) => {
        const file = event.target.files && event.target.files[0];
        importBackup(file);
      });
    }

    if (els.heartBtn) {
      els.heartBtn.addEventListener('click', (event) => {
        const rect = els.heartBtn.getBoundingClientRect();
        const x = event.clientX || rect.left + rect.width / 2;
        const y = event.clientY || rect.top + rect.height / 2;
        burstHearts(x, y, 26);
        updateWhisper();
      });
    }

    if (audio) {
      audio.addEventListener('play', () => {
        setPlaying(true);
        updatePlayerMeta();
      });
      audio.addEventListener('pause', () => setPlaying(false));
      audio.addEventListener('timeupdate', updateProgress);
      audio.addEventListener('durationchange', updateProgress);
      audio.addEventListener('loadedmetadata', updateProgress);
      audio.addEventListener('seeked', updateProgress);
      audio.addEventListener('ended', handleEnded);
      audio.addEventListener('error', () => {
        if (audio.getAttribute('src')) handleAudioError();
      });
    }

    if (els.playBtn) els.playBtn.addEventListener('click', togglePlayback);
    if (els.prevBtn) els.prevBtn.addEventListener('click', () => nextSong(-1));
    if (els.nextBtn) els.nextBtn.addEventListener('click', () => nextSong(1));

    if (els.seek) {
      const finishSeek = () => {
        state.seeking = false;
        updateProgress();
      };

      els.seek.addEventListener('input', () => {
        if (!audio || !Number.isFinite(audio.duration) || !audio.duration) return;
        state.seeking = true;
        audio.currentTime = Math.min(audio.duration, Math.max(0, Number(els.seek.value) || 0));
        updateProgress();
      });

      ['change', 'pointerup', 'pointercancel', 'keyup', 'blur'].forEach((name) => {
        els.seek.addEventListener(name, finishSeek);
      });
    }

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        if (state.activeOverlay) {
          event.preventDefault();
          closeOverlay(state.activeOverlay);
          return;
        }
        if (els.mobileNav && !els.mobileNav.hidden) {
          closeMenu();
          if (els.menuBtn) els.menuBtn.focus();
          return;
        }
      }

      if (state.activeOverlay && event.key === 'Tab') {
        trapFocus(event, state.activeOverlay);
        return;
      }

      if (els.lightbox && state.activeOverlay === els.lightbox) {
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          stepPhoto(1);
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          stepPhoto(-1);
        }
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }




})();

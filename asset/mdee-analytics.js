/* M'DEELICIOUS optional analytics. No Google script runs before opt-in. */
(function () {
  'use strict';
  if (window.MdeeAnalytics) return;
  var ID = 'G-TMZQ9FFXJS';
  var KEY = 'mdee.analytics.consent.v1';
  var titles = {
    '/': "Home | M'DEELICIOUS",
    '/home-shop.html': "Products | M'DEELICIOUS",
    '/recipes.html': "Recipes | M'DEELICIOUS",
    '/how-it-works.html': "Char Koay Teow Guide | M'DEELICIOUS",
    '/our-story.html': "Our Story | M'DEELICIOUS",
    '/contact.html': "Contact | M'DEELICIOUS",
    '/mi-goreng-mamak.html': "Mi Goreng Mamak Guide | M'DEELICIOUS",
    '/nasi-goreng-kampung.html': "Nasi Goreng Kampung Guide | M'DEELICIOUS",
    '/privacy.html': "Privacy Notice | M'DEELICIOUS"
  };
  var path = location.pathname === '/index.html' ? '/' : location.pathname;
  var production = location.origin === 'https://www.mdeelicious.com' || location.origin === 'https://mdeelicious.com';
  var configured = false;
  var privateNavigation = false;
  var memory = null;
  var withdrawn = false;
  var retainedDenied = false;
  function read() {
    if (withdrawn) return 'denied';
    var record = memory;
    try { record = JSON.parse(localStorage.getItem(KEY)); } catch (_) { /* Storage unavailable: current page only. */ }
    return record && record.version === 1 &&
      (record.choice === 'granted' || record.choice === 'denied') &&
      typeof record.expires === 'number' && record.expires > Date.now() ? record.choice : null;
  }
  function save(choice) {
    memory = { version: 1, choice: choice, expires: Date.now() + 180 * 24 * 60 * 60 * 1000 };
    try {
      var serialized = JSON.stringify(memory);
      localStorage.setItem(KEY, serialized);
      return localStorage.getItem(KEY) === serialized;
    } catch (_) { return false; /* Never require storage to browse. */ }
  }
  function safeReferrer() {
    try {
      if (!document.referrer) return '';
      var ref = new URL(document.referrer);
      if (ref.protocol !== 'https:' && ref.protocol !== 'http:') return '';
      var p = ref.pathname === '/index.html' ? '/' : ref.pathname;
      return ref.origin + ((ref.origin === location.origin && titles[p]) ? p : '/');
    } catch (_) { return ''; }
  }
  // Guard dispatch, not just event creation: the SDK can retain consented batches.
  // Never fabricate an acknowledgement. Already accepted/in-flight requests cannot
  // be recalled; these hooks prevent new covered invocations after withdrawal.
  function collection(value) {
    try {
      var u = new URL(value && value.url ? value.url : String(value), location.origin + '/');
      var h = u.hostname.toLowerCase();
      function domain(base) { return h === base || h.slice(-(base.length + 1)) === '.' + base; }
      return domain('google-analytics.com') || domain('analytics.google.com') ||
        domain('googleadservices.com') || domain('doubleclick.net') ||
        (domain('google.com') && /^\/(?:g\/|j\/|ccm\/)?collect\/?$/.test(u.pathname));
    } catch (_) { return false; }
  }
  function permitted() {
    return !withdrawn && !privateNavigation && production &&
      Object.prototype.hasOwnProperty.call(titles, path) && read() === 'granted';
  }
  var fenceReady = true;
  function replace(object, key, wrapped) {
    try { object[key] = wrapped; if (object[key] !== wrapped) fenceReady = false; }
    catch (_) { fenceReady = false; }
  }
  if (window.fetch) {
    var nativeFetch = window.fetch;
    replace(window, 'fetch', function (input) {
      if (collection(input) && !permitted()) return Promise.reject(new TypeError('Analytics consent not granted'));
      return nativeFetch.apply(this, arguments);
    });
  }
  if (window.navigator && window.navigator.sendBeacon) {
    var nativeBeacon = window.navigator.sendBeacon;
    replace(window.navigator, 'sendBeacon', function (url) {
      if (collection(url) && !permitted()) return false;
      return nativeBeacon.apply(this, arguments);
    });
  }
  if (window.XMLHttpRequest) {
    var requests = new WeakMap();
    var xp = window.XMLHttpRequest.prototype, nativeOpen = xp.open, nativeSend = xp.send;
    replace(xp, 'open', function (method, url) { requests.set(this, url); return nativeOpen.apply(this, arguments); });
    replace(xp, 'send', function () {
      if (collection(requests.get(this)) && !permitted()) { this.abort(); return; }
      return nativeSend.apply(this, arguments);
    });
  }
  function guardSource(Constructor) {
    if (!Constructor) return;
    var proto = Constructor.prototype, descriptor = Object.getOwnPropertyDescriptor(proto, 'src');
    if (!descriptor || !descriptor.set) { fenceReady = false; return; }
    var setter = function (value) {
      if (collection(value) && !permitted()) return;
      return descriptor.set.call(this, value);
    };
    try {
      Object.defineProperty(proto, 'src', { configurable: descriptor.configurable, enumerable: descriptor.enumerable, get: descriptor.get, set: setter });
      if (Object.getOwnPropertyDescriptor(proto, 'src').set !== setter) fenceReady = false;
    } catch (_) { fenceReady = false; }
  }
  guardSource(window.HTMLImageElement);
  guardSource(window.HTMLScriptElement);
  guardSource(window.HTMLIFrameElement);
  if (window.Element) {
    var ep = window.Element.prototype, nativeAttribute = ep.setAttribute, nativeAttributeNS = ep.setAttributeNS;
    replace(ep, 'setAttribute', function (name, value) {
      if (String(name).toLowerCase() === 'src' && collection(value) && !permitted()) return;
      return nativeAttribute.apply(this, arguments);
    });
    if (nativeAttributeNS) replace(ep, 'setAttributeNS', function (namespace, name, value) {
      if (String(name).toLowerCase() === 'src' && collection(value) && !permitted()) return;
      return nativeAttributeNS.apply(this, arguments);
    });
  }
  function start() {
    if (!fenceReady || !permitted()) return;
    window['ga-disable-' + ID] = false;
    if (configured) return;
    configured = true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
    window.gtag('consent', 'default', {
      analytics_storage: 'denied', ad_storage: 'denied',
      ad_user_data: 'denied', ad_personalization: 'denied'
    });
    window.gtag('consent', 'update', {
      analytics_storage: 'granted', ad_storage: 'denied',
      ad_user_data: 'denied', ad_personalization: 'denied'
    });
    window.gtag('set', 'ads_data_redaction', true);
    window.gtag('set', 'url_passthrough', false);
    var settings = {
      page_location: location.origin + path,
      page_referrer: safeReferrer(),
      page_title: titles[path],
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_expires: 90 * 24 * 60 * 60,
      cookie_update: false,
      cookie_path: '/',
      cookie_flags: 'SameSite=Lax;Secure'
    };
    // Set before initialization too: destination defaults must never restore a
    // raw URL or a longer cookie lifetime during the initial automatic event.
    window.gtag('set', settings);
    window.gtag('js', new Date());
    // One config supplies the automatic page view; never send a manual duplicate.
    window.gtag('config', ID, settings);
    var tag = document.createElement('script');
    tag.id = 'mdee-ga4-tag';
    tag.async = true;
    tag.referrerPolicy = 'origin';
    tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + ID;
    document.head.appendChild(tag);
  }
  function stop() {
    // The documented opt-out flag blocks future collection, without a denied
    // consent ping. Other Google services (such as Maps) are independent.
    window['ga-disable-' + ID] = true;
    var host = location.hostname;
    var domains = ['', host, '.' + host];
    if (host === 'www.mdeelicious.com' || host === 'mdeelicious.com') domains.push('mdeelicious.com', '.mdeelicious.com');
    document.cookie.split(';').forEach(function (cookie) {
      var name = cookie.trim().split('=')[0];
      if (!/^_ga(?:_|$)/.test(name)) return;
      domains.forEach(function (domain) {
        document.cookie = name + '=; Max-Age=0; path=/' + (domain ? '; domain=' + domain : '') + '; SameSite=Lax';
      });
    });
  }
  function apply() {
    var choice = read();
    panel.hidden = choice !== null;
    if (choice === 'granted') start();
    else {
      stop();
      // Discard the loaded/loading SDK and its retained batches/listeners. The
      // dispatch fence stays active during unload; a later grant starts fresh.
      if (configured && !retainedDenied) location.reload();
    }
  }
  function choose(choice) {
    // A retained SDK must never be re-enabled with old batches after a failed
    // persistence operation. Only a verified save followed by a fresh document
    // can restore opt-in; keep the old document's fence denied during unload.
    if (retainedDenied && choice === 'granted') {
      if (save(choice)) location.reload();
      return;
    }
    withdrawn = choice === 'denied';
    var persisted = save(choice);
    if (withdrawn && !persisted) {
      try {
        localStorage.removeItem(KEY);
        persisted = localStorage.getItem(KEY) === null;
      } catch (_) { /* Keep this document denied if the old grant cannot be removed. */ }
    }
    retainedDenied = configured && withdrawn && !persisted;
    apply();
  }
  function openPreferences() {
    panel.hidden = false;
    panel.scrollIntoView({ block: 'center', behavior: 'smooth' });
    panel.querySelector('[data-mdee-consent="denied"]').focus({ preventScroll: true });
  }
  var panel = document.createElement('section');
  panel.id = 'mdee-analytics-consent';
  panel.setAttribute('aria-labelledby', 'mdee-consent-title');
  panel.innerHTML = '<div class="mdee-consent-inner"><div class="mdee-consent-copy">' +
    '<h2 id="mdee-consent-title">Optional analytics / Analitik pilihan</h2>' +
    '<p>May we use Google Analytics cookies to understand visits and link clicks? You can browse without accepting. ' +
    '<span lang="ms">Bolehkah kami menggunakan kuki Google Analytics untuk memahami lawatan dan klik pautan? Anda boleh melayari tanpa bersetuju.</span> ' +
    '<a href="/privacy.html">Privacy Notice / Notis Privasi</a></p></div>' +
    '<div class="mdee-consent-actions"><button type="button" data-mdee-consent="denied">Reject / Tolak</button>' +
    '<button type="button" data-mdee-consent="granted">Accept / Setuju</button></div></div>';
  var header = document.querySelector('.navbar, body > header');
  if (header) header.insertAdjacentElement('afterend', panel);
  else document.body.prepend(panel);
  panel.querySelectorAll('[data-mdee-consent]').forEach(function (button) {
    button.addEventListener('click', function () { choose(button.getAttribute('data-mdee-consent')); });
  });
  document.querySelectorAll('[data-mdee-analytics-preferences]').forEach(function (button) {
    button.hidden = false;
    button.addEventListener('click', openPreferences);
  });
  window.MdeeAnalytics = Object.freeze({ openPreferences: openPreferences, getConsent: read });
  // Enhanced Measurement can otherwise put an unfiltered history URL into a
  // virtual page_view. Keep normal static anchors working, but fail closed on
  // query strings, unknown paths or unknown fragments until the next full load.
  function guardHistory() {
    if (!configured) return;
    var p = location.pathname === '/index.html' ? '/' : location.pathname;
    var fragment = location.hash.slice(1);
    var knownFragment = !fragment || !!document.getElementById(fragment);
    if (location.search || !Object.prototype.hasOwnProperty.call(titles, p) || !knownFragment) {
      privateNavigation = true;
      stop();
    }
  }
  ['pushState', 'replaceState'].forEach(function (method) {
    var original = history[method];
    history[method] = function () {
      var result = original.apply(this, arguments);
      guardHistory();
      return result;
    };
  });
  window.addEventListener('popstate', guardHistory, true);
  window.addEventListener('pageshow', function (event) { if (event.persisted) { guardHistory(); apply(); } }, true);
  window.addEventListener('storage', function (event) {
    if (event.key === KEY || event.key === null) { memory = null; apply(); }
  });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) apply(); });
  apply();
}());

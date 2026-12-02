/* Depth: turns on the Depth look (depth.css), picks light or dark, and gives moving between pages a sense of depth.
   A classic script in <head>, so the right theme is in place before the first paint.

   Light or dark: the Default theme follows the phone (the Android app answers Android.nightMode and calls
   window.__pbNight when the phone switches; a browser answers prefers-color-scheme). AMOLED, Midnight, Warm and
   Graphite stay dark. Previews can force one with ?depth=light or ?depth=dark, and ?depth=lite turns live blur off. */
(function () {
  'use strict';
  var root = document.documentElement;
  root.classList.add('depth');

  var search = location.search || '';
  var forced = (/[?&]depth=(light|dark)\b/.exec(search) || [])[1] || null;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var appNight = null;

  function phoneNight() {
    if (appNight !== null) return appNight;
    try {
      var A = window.Android;
      if (A && typeof A.nightMode === 'function' && window.__phoneboxKey) return !!A.nightMode(window.__phoneboxKey);
    } catch (e) { /* an app without the call: fall through */ }
    return mq ? mq.matches : true;
  }
  function apply() {
    var theme = document.body ? document.body.getAttribute('data-theme') : null;
    var followsPhone = !theme || theme === 'default';
    root.classList.toggle('depth-light', forced ? forced === 'light' : followsPhone && !phoneNight());
  }
  window.__pbNight = function (night) { appNight = !!night; apply(); };
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', apply);
    else if (mq.addListener) mq.addListener(apply);
  }
  apply();

  // Live blur costs a lot on small phones (the Glass preset measured 93 ms a frame on a Helio P35): keep the glass,
  // drop the blur where memory says the phone is a small one
  // screenshots of the panel (?depth-shot): leave out the night clock that would cover it
  if (/[?&]depth-shot\b/.test(search)) {
    var st = document.createElement('style');
    st.textContent = '#night{display:none!important}';
    document.head.appendChild(st);
  }

  var lite = /[?&]depth=lite\b/.test(search) || (navigator.deviceMemory || 8) <= 4;
  root.classList.toggle('depth-lite', lite);

  // Provider and widget colours set from scripts that are near-white (Codex, Grok, GitHub) vanish on light glass:
  // they follow the theme's text colour instead, which is near-white in the dark themes anyway
  var NEAR_WHITE = /^\s*(#(?:e5e7eb|f8fafc|f1f5f9|e2e8f0|c9d1d9|fff|ffffff)|white)\s*$/i;
  var setProperty = CSSStyleDeclaration.prototype.setProperty;
  CSSStyleDeclaration.prototype.setProperty = function (name, value, priority) {
    if (typeof value === 'string' && typeof name === 'string' && name.lastIndexOf('--', 0) === 0 && NEAR_WHITE.test(value)) value = 'var(--text)';
    return setProperty.call(this, name, value, priority);
  };

  // Pages: the page you leave steps back and the next one comes forward, following your finger. Scale only:
  // opacity on a page would switch off the blur of the glass inside it.
  var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  function initPager() {
    var pager = document.getElementById('pager');
    if (!pager) return;
    var raf = 0, idle = 0, moving = false;
    function grids() {
      var out = [], kids = pager.children;
      for (var i = 0; i < kids.length; i++) {
        var p = kids[i];
        if (!p.classList.contains('page')) continue;
        var g = p.querySelector(':scope > .grid');
        if (g) out.push([p, g]);
      }
      return out;
    }
    function frame() {
      raf = 0;
      var list = grids(), w = pager.clientWidth || 1, x = pager.scrollLeft;
      var still = reduce && reduce.matches;
      for (var i = 0; i < list.length; i++) {
        var a = Math.min(1, Math.abs((list[i][0].offsetLeft - x) / w));
        var g = list[i][1];
        var t = still || a < 0.002 ? '' : 'scale(' + (1 - 0.065 * a * (2 - a)).toFixed(4) + ')';
        if (g.style.transform !== t) g.style.transform = t;
        g.style.willChange = moving && a < 1 ? 'transform' : '';
      }
    }
    function onScroll() {
      moving = true;
      clearTimeout(idle);
      idle = setTimeout(function () { moving = false; if (!raf) raf = requestAnimationFrame(frame); }, 180);
      if (!raf) raf = requestAnimationFrame(frame);
    }
    pager.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    if (window.MutationObserver) new MutationObserver(onScroll).observe(pager, { childList: true });
    onScroll();
  }

  // The page switcher: a highlight that slides to the page you are on (depth.css draws the capsule around the icons)
  function initOrnament() {
    var dots = document.getElementById('dots');
    if (!dots || !window.MutationObserver) return;
    var hl = document.createElement('span');
    hl.className = 'orn-hl';
    hl.setAttribute('aria-hidden', 'true');
    var pending = 0, placed = false;
    function place() {
      pending = 0;
      var btns = dots.querySelectorAll('.dot');
      var dense = btns.length > 9;
      if (dots.classList.contains('orn-dense') !== dense) dots.classList.toggle('orn-dense', dense);
      if (dots.classList.contains('pagebar') || btns.length < 2) { if (hl.parentNode) hl.parentNode.removeChild(hl); placed = false; return; }
      if (hl.parentNode !== dots) dots.insertBefore(hl, dots.firstChild);
      var cur = dots.querySelector('.dot.on') || btns[0];
      if (!placed) hl.style.transition = 'none';
      hl.style.width = cur.offsetWidth + 'px';
      hl.style.transform = 'translateX(' + cur.offsetLeft + 'px)';
      if (!placed) { void hl.offsetWidth; hl.style.transition = ''; placed = true; }
    }
    function later() { if (!pending) pending = requestAnimationFrame(place); }
    new MutationObserver(later).observe(dots, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] });
    window.addEventListener('resize', later);
    later();
  }

  function ready() {
    apply();
    initOrnament();
    if (window.MutationObserver) new MutationObserver(apply).observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });
    initPager();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
  // a WebView without document-start scripts hands the bridge key over a little later: ask the phone again then
  window.addEventListener('load', apply);
  setTimeout(apply, 1500);
})();

// Depth's own pages: Home, AI & Work and System, laid out as in the Depth design (mockups/05-depth.html) and fed by
// the panel's live data. While the Depth look is on they take the place of the default Home, AI, Work and System
// pages; every other page follows them. Each is one widget filling its page, so paging, rules, the overview and the
// idle return treat them like any other page.
//
// Motion stays quiet on an always-on screen: nothing loops. Charts slide one sample in when a sample arrives and
// numbers ease to their new value, then the page draws nothing until the next change.
import { COLS, D, LOCALE, Q_STYLE, ROWS, bridge, emo, fmtClock, fmtDur, fmtMem, fmtRate, goPage, gpuMem, gpuOf, h, hist,
  aodOn, loadApprovals, nightOn, online, pager, quotaProviders, resolvePage, shortCpu, shortDur, shortGpu, tp, transport, wxLines } from '../main.js';
import { W, HOOKS } from '../registry.js';

const SVG = (d, cls = 'dp-ico') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  usb: '<path d="M9 2.5v4M15 2.5v4M6.5 6.5h11v4a5.5 5.5 0 0 1-11 0zM12 16v5.5"/>',
  wifi: '<path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.2" r="1" fill="currentColor"/>',
  bolt: '<path d="M13.2 2.5 5.5 13.2h5.6l-1 8.3 7.7-10.8h-5.6z" fill="currentColor" stroke="none"/>',
  pr: '<circle cx="6.5" cy="6" r="2.2"/><circle cx="6.5" cy="18" r="2.2"/><circle cx="17.5" cy="18" r="2.2"/><path d="M6.5 8.2v7.6M17.5 15.8V10a3 3 0 0 0-3-3h-3.5M12.8 4.6 10.6 7l2.2 2.4"/>',
  check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  draft: '<circle cx="12" cy="12" r="7.5" stroke-dasharray="3.1 2.7"/>',
  down: '<path d="M12 5v13M6.5 12.5 12 18l5.5-5.5"/>',
  up: '<path d="M12 19V6M6.5 11.5 12 6l5.5 5.5"/>',
};
const RM = matchMedia('(prefers-reduced-motion: reduce)');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const set = (el, v) => { if (el && el.textContent !== v) el.textContent = v; };
const toMs = (v) => (typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : v ? Date.parse(v) : NaN);
// marks a scroll area that has more below, so it fades out at the bottom
const more = (el) => {
  if (!el) return;
  const set = () => el.classList.toggle('more', el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  el.onscroll = set;
  set();
};
const goTo = (id) => { const i = resolvePage(id); if (i >= 0) goPage(i); };
// a provider's colour; the near-white ones (Codex, Grok) follow the theme's text colour so they read on light glass
const qcol = (id) => { const c = (Q_STYLE[String(id).split('@')[0]] || {}).color || ''; return !c || /^#(e5e7eb|f8fafc|f1f5f9|fff|ffffff)$/i.test(c) ? 'var(--text)' : c; };

// ---------------------------------------------------------------- the live timeline
// The PC sends a sample about once a second. Charts, and the numbers over them, are drawn a little behind the newest
// sample (TL.lag samples), so there is always a next point to glide towards: lines scroll without ever stopping and
// numbers count smoothly, instead of jumping when a sample lands and standing still until the next one. A gentle
// correction keeps the glide in step when samples arrive a little early or late.
const TL = { at: 0, every: 1000, sig: '', lag: 1.35 };
let vpos = null, vAt = 0; // the display's position on the timeline, and when it was last moved
function noteSample() {
  const a = hist.cpu, d = hist.down;
  const sig = `${D.state?.pc?.seq ?? ''}|${a.length}|${a[a.length - 1]}|${d[d.length - 1]}`;
  if (sig === TL.sig) return;
  TL.sig = sig;
  const now = performance.now(), gap = now - TL.at;
  // learn the real spacing of samples; a long gap (the page was away) says nothing about it
  if (TL.at && gap < TL.every * 3) TL.every = Math.max(400, Math.min(4000, TL.every * 0.8 + gap * 0.2));
  TL.at = now;
  // the newest sample is now one further on: the same spot on screen is one sample further back from it
  if (vpos != null) vpos -= 1;
  wake();
}
// where the display is, counted in samples from the newest one (0 is the newest, -1.35 a little over one behind it)
function displayPos(now) {
  if (!TL.at) return 0;
  const target = (now - TL.at) / TL.every - TL.lag;
  const dt = vAt ? Math.min(0.25, (now - vAt) / 1000) : 0;
  vAt = now;
  if (vpos == null || RM.matches || Math.abs(target - vpos) > 1.5) vpos = target;
  else { vpos += (dt * 1000) / TL.every; vpos += (target - vpos) * Math.min(1, dt * 2); }
  return Math.min(0, vpos);
}
// a series' value at a position counted back from its newest sample, read between samples
function valueAt(arr, pos) {
  const n = arr?.length || 0;
  if (!n) return null;
  const x = Math.max(0, Math.min(n - 1, n - 1 + pos)), i = Math.floor(x), f = x - i;
  const a = arr[i], b = arr[Math.min(n - 1, i + 1)];
  return a == null || b == null ? null : a + (b - a) * f;
}

// One frame loop for everything live on the Depth pages. It runs only while a Depth page is on screen, the panel is
// visible and the night clock is not up; at most 60 frames a second (a 120 Hz screen draws every other one).
const live = new Set();
function track(el, draw) {
  const it = { el, draw };
  live.add(it);
  wake();
  return it;
}
// whether any part of an element's page is on screen (the pages sit side by side in the pager)
function pageShown(el, cache) {
  const pg = el.closest('.page');
  if (!pg || !pager) return false;
  if (cache.has(pg)) return cache.get(pg);
  const on = Math.abs(pg.offsetLeft - pager.scrollLeft) < (pager.clientWidth || 1) - 1;
  cache.set(pg, on);
  return on;
}
let loopRaf = 0, lastFrame = 0;
// while something glides, ask the phone for a 60 Hz screen (an adaptive one would sink to 24 Hz); give it back 1.5 s
// after the motion stops
let smoothOn = false, smoothOff = 0;
function smooth(on) {
  const call = (v) => { try { window.Android?.smoothMotion?.(window.__phoneboxKey || '', v); } catch (_) { /* an older app */ } };
  if (on) { clearTimeout(smoothOff); smoothOff = 0; if (!smoothOn) { smoothOn = true; call(true); } }
  else if (smoothOn && !smoothOff) smoothOff = setTimeout(() => { smoothOff = 0; smoothOn = false; call(false); }, 1500);
}
function wake() {
  if (loopRaf || document.hidden) return;
  // nothing drawn for a while (the first sample, a page coming into view): draw now, then glide on frames
  if (performance.now() - lastFrame > 120) loop(performance.now());
  else loopRaf = requestAnimationFrame(loop);
}
function loop(now) {
  loopRaf = 0;
  if (document.hidden || nightOn || aodOn) { smooth(false); return; } // the night or always-on clock covers the pages
  // read where the pages are first, then draw: reads and writes are not interleaved
  const cache = new Map(), due = [];
  for (const it of live) {
    // a widget being built is not in the page yet: only one that was in it and has left is let go
    if (!it.el.isConnected) { if (it.seen) live.delete(it); continue; }
    it.seen = true;
    if (pageShown(it.el, cache)) due.push(it);
  }
  if (!due.length) { smooth(false); return; }
  if (!RM.matches) smooth(true);
  if (now - lastFrame >= 15) {
    lastFrame = now;
    const pos = displayPos(now);
    for (const it of due) it.draw(now, pos);
  }
  if (!RM.matches) loopRaf = requestAnimationFrame(loop);
}
document.addEventListener('visibilitychange', wake);
// for debugging the live loop on a phone (chrome://inspect): import('./widgets/depth-pages.js').then((m) => m.liveInfo())
export const liveInfo = () => ({ tracked: live.size, loopRaf, lastFrame, now: performance.now(), sample: { ...TL }, smoothOn });

// a number that follows its series along the timeline: it counts through the values between samples
function liveNum(el, key, fmt) {
  let shown = null;
  track(el, (now, pos) => {
    const v = valueAt(hist[key], pos);
    const t = v == null ? '—' : fmt(v);
    if (t !== shown) { shown = t; el.textContent = t; }
  });
}
// a rate (bytes a second) that follows its series, written as a value and its unit
function liveRate(valEl, unitEl, key, joined = false) {
  let shown = null;
  track(valEl, (now, pos) => {
    const v = valueAt(hist[key], pos);
    const [n, u] = fmtRate(v);
    const t = joined ? `${n} ${u}` : n;
    if (t !== shown) { shown = t; valEl.textContent = t; if (unitEl) unitEl.textContent = u; }
  });
}

// ---------------------------------------------------------------- charts (canvas): smooth line, soft fill, live end
const rgba = (hex, a) => {
  const m = /^#?([0-9a-f]{6})/i.exec(String(hex).trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};
function chart(cv, series, o = {}) {
  let colors = null, lastNow = 0;
  const scale = series.map(() => ({ lo: null, hi: null }));
  const draw = (now, pos) => {
    if (!colors) {
      const cs = getComputedStyle(cv);
      colors = { grid: cs.getPropertyValue('--dp-grid').trim(), label: cs.getPropertyValue('--dim').trim(),
        series: series.map((s) => cs.getPropertyValue(s.color).trim() || '#888888') };
    }
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
    if (!W || !H) return;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const dt = lastNow ? Math.min(0.25, (now - lastNow) / 1000) : 1;
    lastNow = now;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, W, H);
    const K = dpr, count = o.count || 30;
    const padR = 6 * K, padT = 5 * K, padB = 3 * K, w = W - padR, step = w / count;
    if (o.grid) {
      g.lineWidth = K; g.strokeStyle = colors.grid;
      for (const v of o.grid) { const y = Math.round(padT + (H - padT - padB) * (1 - v / 100)) + 0.5; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    }
    if (o.split) { const y = Math.round(o.split * H) + 0.5; g.lineWidth = K; g.strokeStyle = colors.grid; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    series.forEach((s, si) => {
      const arr = s.data(), n = arr?.length || 0;
      if (n < 2) return;
      const head = n - 1 + pos, first = Math.max(0, Math.floor(head - count - 1));
      let lo = 0, hi;
      if (s.fixed) [lo, hi] = s.fixed;
      else {
        let mx = -Infinity, mn = Infinity;
        for (let i = first; i < n; i++) { const v = arr[i]; if (v > mx) mx = v; if (v < mn) mn = v; }
        if (s.band) { const p = Math.max(0.4, (mx - mn) * 0.3); lo = mn - p; hi = mx + p; } else hi = Math.max(s.floor || 1, mx * 1.18);
      }
      // the scale eases to a new range instead of snapping
      const sc = scale[si], e = Math.min(1, dt * 2.5);
      sc.lo = sc.lo == null ? lo : sc.lo + (lo - sc.lo) * e;
      sc.hi = sc.hi == null ? hi : sc.hi + (hi - sc.hi) * e;
      let y0 = H - padB, y1 = padT;
      if (o.split) { const sy = o.split * H; if (si === 0) { y0 = sy; y1 = padT; } else { y0 = sy + K; y1 = H - padB; } }
      const span = sc.hi - sc.lo || 1;
      const yOf = (v) => y0 + (y1 - y0) * clamp01((v - sc.lo) / span);
      const P = [];
      for (let i = first; i <= Math.floor(head); i++) P.push(w - (head - i) * step, yOf(arr[i]));
      const hv = valueAt(arr, pos);
      if (P[P.length - 2] < w - 0.5) P.push(w, yOf(hv));
      if (P.length < 4) return;
      const line = new Path2D();
      line.moveTo(P[0], P[1]);
      for (let i = 2; i < P.length - 2; i += 2) line.quadraticCurveTo(P[i], P[i + 1], (P[i] + P[i + 2]) / 2, (P[i + 1] + P[i + 3]) / 2);
      line.lineTo(P[P.length - 2], P[P.length - 1]);
      const col = colors.series[si];
      if (s.fill !== false) {
        const area = new Path2D(line);
        area.lineTo(P[P.length - 2], y0); area.lineTo(P[0], y0); area.closePath();
        const gr = g.createLinearGradient(0, y1, 0, y0);
        gr.addColorStop(0, rgba(col, 0.22)); gr.addColorStop(1, rgba(col, 0));
        g.fillStyle = gr; g.fill(area);
      }
      g.lineWidth = (o.lw || 1.7) * K; g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = col; g.stroke(line);
      const hx = P[P.length - 2], hy = P[P.length - 1];
      g.fillStyle = rgba(col, 0.22); g.beginPath(); g.arc(hx, hy, 4.4 * K, 0, Math.PI * 2); g.fill();
      g.fillStyle = col; g.beginPath(); g.arc(hx, hy, 2.2 * K, 0, Math.PI * 2); g.fill();
    });
    // the oldest samples fade out at the left edge
    const fw = w * (o.fade || 0.14), fg = g.createLinearGradient(0, 0, fw, 0);
    fg.addColorStop(0, 'rgba(0,0,0,1)'); fg.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = fg; g.fillRect(0, 0, fw, H); g.globalCompositeOperation = 'source-over';
    if (o.grid && o.label) { g.font = `500 ${10.5 * K}px Inter, Roboto, sans-serif`; g.fillStyle = colors.label; g.textBaseline = 'bottom'; g.fillText(o.label, 0, Math.round(padT + (H - padT - padB) * 0.5) - 2 * K); }
  };
  track(cv, draw);
  // called on each new state: the colours are read again (the theme may have changed) and the loop is woken
  return () => { colors = null; wake(); };
}

// ---------------------------------------------------------------- the status line at the top of every Depth page
function statusBar() {
  const el = h('header', 'dp-status');
  el.innerHTML =
    `<div class="dp-st dp-host"><span class="dp-link"></span><b class="dp-hn"></b><span class="dp-via"></span></div>` +
    `<span class="dp-spacer"></span><div class="dp-quotas"></div>` +
    `<button type="button" class="dp-chip dp-wait" hidden><span class="dp-ping"></span><span class="dp-wn"></span></button>` +
    `<div class="dp-st dp-batt" hidden><svg class="dp-bat" viewBox="0 0 24 16" aria-hidden="true"><rect class="sh" x="1.5" y="2.5" width="18" height="11" rx="3"/><path class="sh" d="M22 6.5v3"/><rect class="lv" x="3.5" y="4.5" width="14" height="7" rx="1.6"/></svg><span class="dp-bolt">${SVG(I.bolt)}</span><b class="dp-bn"></b></div>`;
  const q = (s) => el.querySelector(s);
  q('.dp-wait').addEventListener('click', () => goTo('work'));
  el.update = () => {
    const via = transport();
    q('.dp-link').innerHTML = online === false ? '<i class="dp-off"></i>' : SVG(via === 'wifi' ? I.wifi : I.usb);
    set(q('.dp-hn'), online === false ? tp('PC not connected') : online ? (D.state?.host || 'PC') : tp('Connecting…'));
    set(q('.dp-via'), online ? (via === 'wifi' ? 'Wi-Fi' : via === 'usb' ? 'USB' : '') : '');
    const rings = quotaProviders().filter((p) => p.limits?.length).slice(0, 2).map((p) => {
      const l = p.limits[0], pct = Math.max(0, Math.min(100, l.percent || 0));
      const sev = pct >= 95 ? ' crit' : pct >= 80 ? ' hot' : '';
      return `<button type="button" class="dp-st dp-q${sev}" style="--rc:${esc(qcol(p.id))}"><svg class="dp-ring" viewBox="0 0 16 16" aria-hidden="true"><circle class="tr" cx="8" cy="8" r="5.6"/><circle class="ar" cx="8" cy="8" r="5.6" stroke-dasharray="${(pct / 100) * 35.19} 100"/></svg><span>${esc(p.name)} <b>${Math.round(pct)}%</b></span></button>`;
    }).join('');
    const qs = q('.dp-quotas');
    if (qs.dataset.h !== rings) { qs.dataset.h = rings; qs.innerHTML = rings; qs.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => goTo('work'))); }
    const waiting = (D.work?.sessions || []).filter((s) => s.status === 'waiting').length;
    q('.dp-wait').hidden = !waiting;
    set(q('.dp-wn'), waiting === 1 ? tp('1 waiting') : `${waiting} ${tp('waiting')}`);
    let b = null;
    try { b = bridge?.battery ? JSON.parse(bridge.battery()) : null; } catch (_) { b = null; }
    q('.dp-batt').hidden = !b;
    if (b) {
      set(q('.dp-bn'), Math.round(b.level) + '%');
      q('.dp-bat .lv').setAttribute('width', (14 * clamp01(b.level / 100)).toFixed(2));
      q('.dp-batt').classList.toggle('charging', !!b.plugged);
      q('.dp-batt').classList.toggle('low', b.level <= 20 && !b.plugged);
    }
  };
  return el;
}

function page(box, cls) {
  box.classList.add('dp-box');
  const root = h('div', 'dp ' + cls);
  const status = statusBar();
  const main = h('div', 'dp-main');
  root.append(status, main);
  box.append(root);
  return { root, status, main };
}

// ================================================================= Home
W['depth-home'] = {
  bare: true,
  needs: ['tick', 'state', 'fast', 'media', 'weather', 'quotas', 'work'],
  create(box, ctx) {
    const { status, main } = page(box, 'dp-home');
    const vit = (k, label, unit) => `<button type="button" class="dp-card dp-vital" data-m="${k}" style="--c:var(--${k === 'net' ? 'net' : k})">` +
      `<span class="dp-vl">${esc(label)}</span><span class="dp-vv"><b class="num"></b><small>${unit}</small></span><span class="dp-vs num"></span><canvas></canvas></button>`;
    main.innerHTML =
      `<section class="dp-card near dp-clock"><div class="dp-time num"></div><div class="dp-date"></div><div class="dp-hr"></div>` +
      `<div class="dp-wx"><span class="dp-wxi"></span><span class="dp-wxt num"></span><span class="dp-wxc"><span class="dp-wxd"></span><span class="dp-wxr"></span></span></div></section>` +
      `<section class="dp-card near dp-media"></section>` +
      `<div class="dp-vitals">${vit('cpu', tp('CPU'), '%')}${vit('gpu', tp('GPU'), '%')}${vit('ram', tp('Memory'), tp('GB'))}${vit('net', tp('Network'), '')}</div>`;
    const q = (s) => main.querySelector(s);
    // the panel's own Now playing widget, inside Depth's media card: PC and phone music, seeking and volume stay as they are
    const mbox = h('div', 'w w-media dp-mw');
    q('.dp-media').append(mbox);
    let media = {};
    try { media = W.media.create(mbox, { ...ctx, o: {}, box: mbox }) || {}; } catch (e) { mbox.textContent = e.message; }
    main.querySelectorAll('.dp-vital').forEach((b) => b.addEventListener('click', () => goTo('system')));
    const V = {};
    for (const k of ['cpu', 'gpu', 'ram', 'net']) {
      const card = q(`.dp-vital[data-m="${k}"]`);
      V[k] = { val: card.querySelector('b'), unit: card.querySelector('small'), sub: card.querySelector('.dp-vs'),
        draw: chart(card.querySelector('canvas'), [{ data: () => hist[k === 'net' ? 'down' : k], color: '--' + k, floor: k === 'net' ? 1e6 : k === 'ram' ? 0 : 40, band: k === 'ram' }], { count: 30, fade: 0.45 }) };
      V[k].val.textContent = '—';
      if (k === 'net') liveRate(V[k].val, V[k].unit, 'down');
      else liveNum(V[k].val, k, (v) => (k === 'ram' ? v.toFixed(1) : String(Math.round(v))));
    }
    const time = q('.dp-time'), date = q('.dp-date');
    const tick = () => {
      const now = new Date();
      set(time, fmtClock(now.getHours(), now.getMinutes()));
      set(date, now.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }));
    };
    const weather = () => {
      const l = wxLines();
      q('.dp-wx').classList.toggle('dp-nowx', !l);
      q('.dp-wxi').replaceChildren(l ? emo(l.icon) : '');
      set(q('.dp-wxt'), l ? l.temp : '');
      set(q('.dp-wxd'), l ? l.desc : D.weather === null ? tp('Loading…') : tp('Weather unavailable'));
      set(q('.dp-wxr'), l ? l.range : '');
    };
    const state = () => {
      const s = D.state;
      if (!s) return;
      const pc = s.pc || {}, g = gpuOf(s) || {};
      noteSample();
      set(V.cpu.sub, [pc.cpuTemp != null ? Math.round(pc.cpuTemp) + '°C' : null, pc.cpuPower != null ? Math.round(pc.cpuPower) + ' W' : null].filter(Boolean).join(' · ') || ' ');
      set(V.gpu.sub, [g.temp != null ? Math.round(g.temp) + '°C' : null, g.power != null ? Math.round(g.power) + ' W' : null].filter(Boolean).join(' · ') || ' ');
      set(V.ram.sub, pc.ramTotalGb ? `${tp('of')} ${Math.round(pc.ramTotalGb)} ${tp('GB')} · ${Math.round((pc.ramUsedGb / pc.ramTotalGb) * 100)}% ${tp('used')}` : ' ');
      set(V.net.sub, [pc.netUpBps != null ? `${tp('Up')} ${fmtRate(pc.netUpBps).join(' ')}` : null, s.ping?.ms != null ? Math.round(s.ping.ms) + ' ms' : null].filter(Boolean).join(' · ') || ' ');
      for (const k in V) V[k].draw();
    };
    tick();
    return {
      update(kind) {
        if (kind === 'tick') { tick(); wake(); if (new Date().getSeconds() % 30 === 0) status.update(); }
        else if (kind === 'weather') weather();
        else if (kind === 'state') { state(); status.update(); }
        else if (kind === 'quotas' || kind === 'work') status.update();
        if (['state', 'fast', 'media'].includes(kind)) media.update?.(kind);
      },
      destroy() { media.destroy?.(); },
    };
  },
};

// ================================================================= AI & Work
const TOOL = { claude: 'Claude', codex: 'Codex', cursor: 'Cursor', opencode: 'OpenCode', antigravity: 'Antigravity', grok: 'Grok', pi: 'Pi', workbuddy: 'WorkBuddy', gentle: 'Gentle Shell' };
const ORDER = { waiting: 0, busy: 1, shell: 2, idle: 3 };
const STAT = { busy: 'Working', shell: 'In shell', idle: 'Idle', waiting: 'Needs you', completed: 'Done', failed: 'Failed', unknown: 'No signal' };
const LBL = { '5-hour session': '5-hour', 'Weekly': 'Weekly' };
const cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);

W['depth-work'] = {
  bare: true,
  needs: ['tick', 'quotas', 'work'],
  create(box) {
    const { status, main } = page(box, 'dp-work');
    main.innerHTML = `<section class="dp-card dp-quota"></section><section class="dp-card near dp-sess"></section><section class="dp-card dp-gh"></section>`;
    const q = (s) => main.querySelector(s);
    const quotas = () => {
      const list = quotaProviders();
      q('.dp-quota').innerHTML = '<div class="dp-scroll">' + (list.length ? list.map((p) => {
        return `<div class="dp-qp" style="--c:${esc(qcol(p.id))}"><div class="dp-ph"><span class="dp-nm">${esc(p.name)}</span><span class="dp-sm">${esc(p.plan || '')}</span></div>` +
          (p.error ? `<div class="dp-err">${esc(p.error)}</div>` : '') +
          (p.limits || []).map((l) => {
            const pct = Math.max(0, Math.min(100, l.percent || 0)), at = toMs(l.resetsAt);
            const sev = pct >= 95 ? ' crit' : pct >= 80 ? ' hot' : '';
            return `<div class="dp-ql"><div class="dp-qt"><span class="dp-ell">${esc(LBL[l.label] || l.label || '')}</span>${isFinite(at) ? `<span class="dp-rs">${tp('resets in')} ${esc(fmtDur(at - Date.now()))}</span>` : ''}<b class="num">${Math.round(pct)}%</b></div>` +
              `<div class="dp-bar"><i class="${sev}" style="--p:${(pct / 100).toFixed(3)}"></i></div></div>`;
          }).join('') + '</div>';
      }).join('') : `<div class="dp-empty">${tp('No AI accounts yet')}</div>`) + '</div>';
      more(q('.dp-quota .dp-scroll'));
    };
    const sessions = () => {
      const all = (D.work?.sessions || []).slice().sort((a, b) => (ORDER[a.status] ?? 4) - (ORDER[b.status] ?? 4) || (toMs(b.since) || 0) - (toMs(a.since) || 0));
      const working = all.filter((s) => s.status === 'busy' || s.status === 'shell').length;
      const first = all.find((s) => s.status === 'waiting');
      const since = (s) => { const t0 = toMs(s.since); return isFinite(t0) ? shortDur(Date.now() - t0) : ''; };
      let html = `<div class="dp-ph"><span class="dp-nm">${tp('Sessions')}</span><span class="dp-sm num">${all.length ? `${working} ${tp('of')} ${all.length} ${tp('working')}` : ''}</span></div>`;
      if (first) {
        html += `<div class="dp-need"><div class="dp-nt"><span class="dp-sg waiting"></span><b class="dp-ell">${esc(first.name || first.project || '')}</b><span class="dp-tool">${esc(TOOL[first.tool] || cap(first.tool))}</span>` +
          `<span class="dp-nw">${tp('Needs you')} · ${esc(since(first))}</span></div>` +
          `<div class="dp-nb"><span class="dp-ell">${esc(cap(first.waitingFor || tp('waiting for you')))}</span><button type="button" class="dp-btn">${tp('Review')}</button></div></div>`;
      }
      const rest = all.filter((s) => s !== first);
      html += '<div class="dp-list dp-scroll">' + (rest.length || first ? rest.map((s) =>
        `<div class="dp-row"><span class="dp-sg ${esc(s.status)}"></span><span class="dp-sname dp-ell">${esc(s.name || s.project || '')}</span><span class="dp-tool">${esc(TOOL[s.tool] || cap(s.tool))}</span>` +
        `<span class="dp-sstat">${tp(STAT[s.status] || cap(s.status))} · ${esc(since(s))}</span></div>`).join('') : `<div class="dp-empty">${tp('No AI sessions running')}</div>`) + '</div>';
      q('.dp-sess').innerHTML = html;
      more(q('.dp-sess .dp-scroll'));
      q('.dp-sess .dp-btn')?.addEventListener('click', () => loadApprovals());
    };
    const github = () => {
      const g = D.work?.github;
      if (!g) { q('.dp-gh').innerHTML = `<div class="dp-ph"><span class="dp-nm">GitHub</span></div><div class="dp-empty">${tp('GitHub is not set up')}</div>`; return; }
      const short = (r) => String(r || '').split('/').pop();
      const row = (ic, cls, title, sub) => `<div class="dp-pr">${SVG(I[ic], 'dp-ico ' + cls)}<div class="dp-prt dp-ell">${esc(title)}</div><div class="dp-prs dp-ell">${esc(sub)}</div></div>`;
      const rr = (g.reviewRequests || []).slice(0, 3).map((p) => row('pr', 'dim', p.title, `${short(p.repo)} #${p.number}${p.author ? ' · ' + p.author : ''}`)).join('');
      const mine = (g.myPrs || []).slice(0, 4).map((p) => {
        let ic = 'check', cls = 'good', st = p.review === 'APPROVED' ? tp('Approved') : tp('Checks passed');
        if (p.draft) { ic = 'draft'; cls = 'dim'; st = tp('Draft'); }
        else if (p.ci === 'FAILURE' || p.review === 'CHANGES_REQUESTED') { ic = 'x'; cls = 'bad'; st = p.review === 'CHANGES_REQUESTED' ? tp('Changes requested') : tp('Checks failed'); }
        else if (p.ci === 'PENDING') { ic = 'clock'; cls = 'warn'; st = tp('Checks running'); }
        else if (!p.ci) { ic = 'pr'; cls = 'dim'; st = tp('Open'); }
        return row(ic, cls, p.title, `${short(p.repo)} #${p.number} · ${st}`);
      }).join('');
      q('.dp-gh').innerHTML = '<div class="dp-scroll">' +
        `<div class="dp-ghs"><div class="dp-ghh">${tp('Review requested')}<span class="num">${(g.reviewRequests || []).length}</span></div>${rr || `<div class="dp-empty sm">${tp('Nothing waiting')}</div>`}</div>` +
        `<div class="dp-ghs"><div class="dp-ghh">${tp('Your pull requests')}<span class="num">${(g.myPrs || []).length}</span></div>${mine || `<div class="dp-empty sm">${tp('None open')}</div>`}</div>` + '</div>';
      more(q('.dp-gh .dp-scroll'));
    };
    let lastMin = -1;
    return {
      update(kind) {
        if (kind === 'quotas') { quotas(); status.update(); }
        else if (kind === 'work') { sessions(); github(); status.update(); }
        else if (kind === 'tick') {
          const m = new Date().getMinutes();
          if (m !== lastMin) { lastMin = m; if (D.quotas) quotas(); if (D.work) sessions(); status.update(); }
        }
      },
    };
  },
};

// ================================================================= System
W['depth-system'] = {
  bare: true,
  needs: ['tick', 'state', 'procs', 'quotas', 'work'],
  create(box) {
    const { status, main } = page(box, 'dp-sys');
    main.innerHTML =
      `<section class="dp-card near dp-cpu" style="--c:var(--cpu)"><div class="dp-hd"><div class="dp-ell"><div class="dp-hn dp-ell"></div><div class="dp-mt dp-ell num"></div></div>` +
      `<div class="dp-rt"><div class="dp-big num"><span></span><small>%</small></div><div class="dp-kv num"></div></div></div><canvas></canvas></section>` +
      `<section class="dp-card near dp-gpu" style="--c:var(--gpu)"><div class="dp-hd"><div class="dp-ell"><div class="dp-hn dp-ell"></div><div class="dp-mt dp-ell num"></div></div>` +
      `<div class="dp-rt"><div class="dp-big num"><span></span><small>%</small></div><div class="dp-kv num"></div></div></div><canvas></canvas></section>` +
      `<section class="dp-card dp-mem" style="--c:var(--ram)"><div class="dp-r"><span class="dp-lb">${tp('Memory')}</span><span class="dp-v num"></span></div><div class="dp-bar lg"><i class="ram"></i></div><div class="dp-disks"></div></section>` +
      `<section class="dp-card dp-net" style="--c:var(--net)"><div class="dp-r"><span class="dp-lb">${tp('Network')}</span><span class="dp-t3 num dp-pingv"></span></div>` +
      `<div class="dp-netv"><span class="dn">${SVG(I.down)}<b class="num"></b><small></small></span><span class="upv">${SVG(I.up)}<span class="num"></span></span></div><canvas></canvas></section>` +
      `<section class="dp-card dp-procs"><div class="dp-r"><span class="dp-lb plain">${tp('Top apps')}</span><span class="dp-t3 num dp-pt"></span></div><div class="dp-pl"></div></section>`;
    const q = (s) => main.querySelector(s);
    liveNum(q('.dp-cpu .dp-big span'), 'cpu', (v) => String(Math.round(v)));
    liveNum(q('.dp-gpu .dp-big span'), 'gpu', (v) => String(Math.round(v)));
    liveRate(q('.dp-netv .dn b'), q('.dp-netv .dn small'), 'down');
    liveRate(q('.dp-netv .upv span'), null, 'up', true);
    const charts = [
      chart(q('.dp-cpu canvas'), [{ data: () => hist.cpu, color: '--cpu', fixed: [0, 100] }], { count: 88, grid: [25, 50, 75], label: '50%', lw: 1.5, fade: 0.1 }),
      chart(q('.dp-gpu canvas'), [{ data: () => hist.gpu, color: '--gpu', fixed: [0, 100] }], { count: 88, grid: [25, 50, 75], label: '50%', lw: 1.5, fade: 0.1 }),
      chart(q('.dp-net canvas'), [{ data: () => hist.down, color: '--net', floor: 1e6 }, { data: () => hist.up, color: '--up', floor: 2e5 }], { count: 70, split: 0.62, lw: 1.4, fade: 0.1 }),
    ];
    const state = () => {
      const s = D.state;
      if (!s) return;
      const pc = s.pc || {}, g = gpuOf(s) || {};
      set(q('.dp-cpu .dp-hn'), shortCpu(pc.cpuName) || tp('Processor'));
      set(q('.dp-cpu .dp-mt'), pc.uptimeSec != null ? `${tp('Up')} ${fmtDur(pc.uptimeSec * 1000)}` : ' ');
      noteSample();
      set(q('.dp-cpu .dp-kv'), [pc.cpuTemp != null ? Math.round(pc.cpuTemp) + '°C' : null, pc.cpuPower != null ? Math.round(pc.cpuPower) + ' W' : null].filter(Boolean).join(' · ') || ' ');
      set(q('.dp-gpu .dp-hn'), shortGpu(g.name) || tp('Graphics'));
      // the panel's own reading of GPU memory (shared memory on integrated GPUs); a used figure above the total is left out
      const gm = gpuMem(g), memOk = gm && gm.total > 0 && gm.used <= gm.total * 1.05;
      set(q('.dp-gpu .dp-mt'), [memOk ? `${tp(gm.label)} ${(+gm.used).toFixed(1)} ${tp('of')} ${Math.round(gm.total)} GB` : null, g.clock ? g.clock + ' MHz' : null].filter(Boolean).join(' · ') || ' ');
      set(q('.dp-gpu .dp-kv'), [g.temp != null ? Math.round(g.temp) + '°C' : null, g.power != null ? (g.powerLimit ? `${Math.round(g.power)} ${tp('of')} ${Math.round(g.powerLimit)} W` : Math.round(g.power) + ' W') : null].filter(Boolean).join(' · ') || ' ');
      if (pc.ramTotalGb) {
        set(q('.dp-mem .dp-v'), `${(+pc.ramUsedGb).toFixed(1)} ${tp('of')} ${Math.round(pc.ramTotalGb)} GB`);
        q('.dp-mem .dp-bar i').style.setProperty('--p', clamp01(pc.ramUsedGb / pc.ramTotalGb).toFixed(4));
      }
      const disks = (pc.disks || []).slice(0, 3).map((d) => {
        const p = d.totalGb ? clamp01(d.usedGb / d.totalGb) : 0, sev = p >= 0.95 ? 'crit' : p >= 0.85 ? 'hot' : '';
        return `<div class="dp-dr"><b>${esc(d.name === '/' ? tp('Disk') : d.name)}</b><span class="dp-dn dp-ell">${esc(d.label || '')}</span><div class="dp-bar"><i class="${sev}" style="--p:${p.toFixed(3)}"></i></div><span class="dp-dp num">${Math.round(p * 100)}%</span></div>`;
      }).join('');
      const dk = q('.dp-disks');
      if (dk.dataset.h !== disks) { dk.dataset.h = disks; dk.innerHTML = disks; }
      set(q('.dp-pingv'), s.ping?.ms != null ? `${tp('Ping')} ${Math.round(s.ping.ms)} ms` : '');
      charts.forEach((c) => c());
    };
    const procs = () => {
      const p = D.procs;
      if (!p) return;
      const groups = (p.groups || []).slice().sort((a, b) => (b.cpu || 0) - (a.cpu || 0)).slice(0, 5);
      set(q('.dp-pt'), p.total != null ? `${p.total} ${tp('processes')}` : '');
      q('.dp-pl').innerHTML = groups.map((g) => `<div class="dp-prow"><span class="dp-ell">${esc(g.title || g.name)}</span><span class="r num c">${(+g.cpu || 0).toFixed(1)}%</span><span class="r num dim">${esc(fmtMem(g.memMb || 0))}</span></div>`).join('');
    };
    return {
      update(kind) {
        if (kind === 'state') { state(); status.update(); }
        else if (kind === 'procs') procs();
        else if (kind === 'quotas' || kind === 'work') status.update();
        else if (kind === 'tick') { wake(); if (new Date().getSeconds() % 30 === 0) status.update(); }
      },
    };
  },
};

// ================================================================= the pages
// Depth's three pages lead; the default Home, AI, Work and System pages they replace are left out, every other page
// follows in its own order. Old references keep working: "ai" opens AI & Work.
// previews and screenshots: ?depth-fill starts the charts with a minute and a half of made-up history
let filled = !/[?&]depth-fill\b/.test(location.search);
function previewFill() {
  if (filled) return;
  filled = true;
  const wave = (i, a, b, s) => a + (b - a) * (0.5 + 0.5 * Math.sin(i / 7 + s) * Math.cos(i / 17 + s * 2));
  for (let i = 0; i < 88; i++) {
    hist.cpu.push(wave(i, 8, 40, 1)); hist.gpu.push(wave(i, 2, 30, 2)); hist.ram.push(wave(i, 21.4, 22.8, 3));
    hist.down.push(Math.pow(wave(i, 0, 1, 4), 4) * 8e6 + 2e5); hist.up.push(Math.pow(wave(i, 0, 1, 5), 3) * 5e5 + 3e4);
  }
}
const REPLACED = new Set(['home', 'ai', 'work', 'system']);
const PREVIEW_ONLY = /[?&]depth-only\b/.test(location.search); // previews: Depth's pages and two more
HOOKS.pages = (list) => {
  if (!document.documentElement.classList.contains('depth')) return list;
  previewFill();
  const one = (id, title, icon, type) => ({ id, title, icon, widgets: [{ id: 'depth-' + id, type, x: 0, y: 0, w: COLS, h: ROWS, options: {} }] });
  const rest = list.filter((p) => !REPLACED.has(String(p.id || '').toLowerCase()));
  const own = [one('home', 'Home', '🏠', 'depth-home'), one('work', 'AI & Work', '🤖', 'depth-work'), one('system', 'System', '🖥', 'depth-system')];
  // previews and screenshots: ?depth-page=N puts that Depth page first, so it is the one on screen
  const first = +((/[?&]depth-page=([0-2])/.exec(location.search) || [])[1] || 0);
  if (first) own.unshift(own.splice(first, 1)[0]);
  return [...own, ...(PREVIEW_ONLY ? rest.slice(0, 2) : rest)];
};
HOOKS.alias = { ai: 'work' };

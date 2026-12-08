// The Depth theme's motion (theme-depth.css): moving between pages, the page you leave steps back and the next one
// comes forward, following the finger. Scale only: opacity on a page would fade the glass cards inside it as well.
// main.js turns it on and off with the theme.

let pager = null;
let raf = 0, idle = 0, moving = false;
const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

function grids() {
  const out = [];
  for (const page of pager.children) {
    if (!page.classList.contains('page')) continue;
    const grid = page.querySelector(':scope > .grid');
    if (grid) out.push([page, grid]);
  }
  return out;
}

function frame() {
  raf = 0;
  if (!pager) return;
  const w = pager.clientWidth || 1, x = pager.scrollLeft;
  const still = (reduce && reduce.matches) || document.body.classList.contains('e-ink');
  for (const [page, grid] of grids()) {
    // 0 for the page on screen, 1 for a page a whole screen away; eased, so the step back is quick at first. Once the
    // pages are still, the ones out of sight are not scaled either: widgets that measure themselves (charts, fitted
    // text) on a page that is not on screen must read its real size.
    const a = Math.min(1, Math.abs((page.offsetLeft - x) / w));
    const t = still || a < 0.002 || (!moving && a > 0.998) ? '' : `scale(${(1 - 0.065 * a * (2 - a)).toFixed(4)})`;
    if (grid.style.transform !== t) grid.style.transform = t;
    const hint = moving && a < 1 ? 'transform' : '';
    if (grid.style.willChange !== hint) grid.style.willChange = hint;
  }
}

function onScroll() {
  moving = true;
  clearTimeout(idle);
  // the will-change hints go once the pages are still, so the cards are not kept on layers of their own
  idle = setTimeout(() => { moving = false; if (!raf) raf = requestAnimationFrame(frame); }, 180);
  if (!raf) raf = requestAnimationFrame(frame);
}

const observer = window.MutationObserver ? new MutationObserver(onScroll) : null;

export function depthMotion(on) {
  if (on === (pager !== null)) return;
  if (on) {
    pager = document.getElementById('pager');
    if (!pager) return;
    pager.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    if (observer) observer.observe(pager, { childList: true }); // pages rebuilt with a new layout
    onScroll();
    return;
  }
  pager.removeEventListener('scroll', onScroll);
  window.removeEventListener('resize', onScroll);
  if (observer) observer.disconnect();
  clearTimeout(idle);
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  moving = false;
  for (const [, grid] of grids()) { grid.style.transform = ''; grid.style.willChange = ''; }
  pager = null;
}

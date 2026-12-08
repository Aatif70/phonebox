// The Depth theme draws cards as translucent glass over a lit room, puts the cards you look at most a layer nearer, and
// steps the page you leave back while you swipe. These checks look at the computed surfaces, at the Appearance choices
// that must still win over the theme, and at the page motion turning on and off with the theme.
const { test, expect } = require('@playwright/test');

const RIM_TOP = 'rgba(255, 255, 255, 0.22) 0px 1px 0px 0px inset';
const NEAR = '0px 30px 60px -30px'; // only the nearer layer's shadow reaches this far

async function show(page, display = {}, cpuAppearance) {
  await page.goto('/panel/style.css');
  await page.evaluate(({ display, cpuAppearance }) => {
    localStorage.clear();
    const cpu = { id: 'cpu', type: 'stat', x: 0, y: 0, w: 4, h: 3, options: { metric: 'cpu' } };
    if (cpuAppearance) cpu.appearance = cpuAppearance;
    localStorage.setItem('pb-demo-config', JSON.stringify({ night: { enabled: false }, shortcuts: [],
      display: { idleReturnSec: 0, theme: 'depth', ...display },
      pages: [
        { id: 'one', title: 'One', widgets: [
          cpu,
          { id: 'gauge', type: 'gauge', x: 4, y: 0, w: 4, h: 3, options: { metric: 'gpu' } },
          { id: 'media', type: 'media', x: 8, y: 0, w: 4, h: 6 },
        ] },
        { id: 'two', title: 'Two', widgets: [{ id: 'clock', type: 'clock', x: 0, y: 0, w: 6, h: 3 }] },
      ] }));
  }, { display, cpuAppearance });
  await page.goto('/panel/');
  await expect(page.locator('.w-stat').first()).toBeVisible();
}

const style = (locator, prop) => locator.evaluate((n, p) => getComputedStyle(n)[p], prop);
const gridTransforms = (page) => page.locator('#pager > .page > .grid').evaluateAll((gs) => gs.map((g) => g.style.transform));

test('the depth theme draws glass cards over a room lit by the accent, media a layer nearer', async ({ page }) => {
  await show(page);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'depth');
  const card = page.locator('.w-stat').first();
  // translucent glass with a sheen from the top, and a light rim instead of a border
  expect(await style(card, 'backgroundColor')).toBe('rgba(46, 50, 58, 0.46)');
  expect(await style(card, 'backgroundImage')).toContain('linear-gradient');
  expect(await style(card, 'borderTopColor')).toBe('rgba(0, 0, 0, 0)');
  const far = await style(card, 'boxShadow');
  expect(far).toContain(RIM_TOP);
  expect(far).not.toContain(NEAR);
  // the media card sits nearer: brighter, with the deeper shadow
  const media = page.locator('.w-media').first();
  expect(await style(media, 'backgroundColor')).toBe('rgba(58, 62, 71, 0.52)');
  expect(await style(media, 'boxShadow')).toContain(NEAR);
  // the room: the light of the accent, or of the album playing (the demo plays one), over the theme's near-black base
  const room = await page.evaluate(() => getComputedStyle(document.body, '::before').backgroundImage);
  expect(room).toMatch(/^radial-gradient\(55% 70% at 82% 16%, rgba\(\d+, \d+, \d+, 0\.34\)/);
  // (the room fades in: style.css gives body::before a background transition)
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body, '::before').backgroundColor)).toBe('rgb(12, 14, 17)');
});

test('Appearance choices still win over the depth defaults', async ({ page }) => {
  await show(page, { appearance: { gap: 6 } }, { shadow: false, radius: 4, border: true });
  const card = page.locator('.w-stat').first();
  expect(await style(card, 'borderTopLeftRadius')).toBe('4px');
  expect(await style(card, 'borderTopWidth')).toBe('1px');
  // shadow off: the card keeps its rim, and only its rim
  const shadow = await style(card, 'boxShadow');
  expect(shadow).toContain(RIM_TOP);
  expect(shadow).not.toContain('-10px');
  expect(await page.locator('.grid').first().evaluate((n) => getComputedStyle(n).rowGap)).toBe('6px');
  // a surface chosen in Appearance keeps its own look
  await show(page, {}, { style: 'flat' });
  expect(await style(page.locator('.w-stat').first(), 'backgroundImage')).toBe('none');
});

test('with Disable shadows on, a depth card keeps a hairline, and e-ink drops the glass', async ({ page }) => {
  await show(page, { noShadows: true });
  const card = page.locator('.w-stat').first();
  expect(await style(card, 'boxShadow')).toBe('none');
  expect(await card.evaluate((n) => { const s = getComputedStyle(n); return [s.borderTopWidth, s.borderTopColor]; }))
    .toEqual(['1px', 'rgba(255, 255, 255, 0.12)']);

  await show(page, { eInk: true });
  const inked = page.locator('.w-stat').first();
  expect(await style(inked, 'boxShadow')).toBe('none');
  expect(await style(inked, 'backgroundImage')).toBe('none');
});

test('swiping steps the page you leave back, and only in the depth theme', async ({ page }) => {
  await show(page);
  // at rest nothing is scaled, on screen or off, so taps and widgets that measure themselves read the real sizes
  await expect.poll(() => gridTransforms(page)).toEqual(['', '']);
  // halfway to the next page both pages are stepped back
  await page.locator('#pager').evaluate((p) => { p.style.scrollSnapType = 'none'; p.scrollLeft = p.clientWidth / 2; });
  await expect.poll(() => gridTransforms(page)).toEqual([expect.stringMatching(/^scale\(0\.9[0-9]+\)$/), expect.stringMatching(/^scale\(0\.9[0-9]+\)$/)]);
  // switching to another theme mid-swipe (a save on the computer) takes the motion and its scaling away with it
  await page.evaluate(() => {
    const cfg = JSON.parse(localStorage.getItem('pb-demo-config'));
    cfg.display.theme = 'graphite';
    localStorage.setItem('pb-demo-config', JSON.stringify(cfg));
    localStorage.setItem('pb-demo-version', JSON.stringify(JSON.parse(localStorage.getItem('pb-demo-version') || '1') + 1));
  });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'graphite', { timeout: 15_000 });
  expect(await gridTransforms(page)).toEqual(['', '']);
  await page.locator('#pager').evaluate((p) => { p.scrollLeft = p.clientWidth / 3; });
  await page.waitForTimeout(150);
  expect(await gridTransforms(page)).toEqual(['', '']);
});

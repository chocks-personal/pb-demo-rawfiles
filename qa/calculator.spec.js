// @ts-check
const { test, expect } = require('@playwright/test');

const value = (page) => page.locator('#value');
const expression = (page) => page.locator('#expression');
const key = (page, name) => page.locator('#keypad').getByRole('button', { name, exact: true });

// Attached screenshots appear as named steps in the HTML report. Attaching by
// path keeps them out of results.json, which would otherwise embed them as base64.
async function snap(page, testInfo, name) {
  const file = testInfo.outputPath(`${name.replace(/[^a-z0-9]+/gi, '-')}.png`);
  await page.screenshot({ path: file, fullPage: true, animations: 'disabled' });
  await testInfo.attach(name, { path: file, contentType: 'image/png' });
}

const orientationToggle = (page) => page.getByRole('switch', { name: 'Landscape layout', exact: true });

async function calculatorShape(page) {
  const { width, height } = await page.locator('.calculator').boundingBox();
  return width > height ? 'landscape' : 'portrait';
}

// offsetLeft ignores the scale animation of a key that was just pressed.
const keypadColumns = (page) =>
  page.evaluate(() => new Set([...document.querySelectorAll('#keypad .key')].map((k) => k.offsetLeft)).size);

// Lists everything that overlaps, is cut off or sticks out of the calculator.
const layoutProblems = (page) =>
  page.evaluate(() => {
    const problems = [];
    const card = document.querySelector('.calculator').getBoundingClientRect();
    const inside = (r) => r.left >= card.left && r.right <= card.right && r.top >= card.top && r.bottom <= card.bottom;
    const keys = [...document.querySelectorAll('#keypad .key')].map((el) => ({
      el,
      name: el.getAttribute('aria-label') ?? el.textContent,
      rect: el.getBoundingClientRect(),
    }));
    for (const { el, name, rect } of keys) {
      if (!inside(rect)) problems.push(`key "${name}" sticks out of the calculator`);
      if (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight) problems.push(`key "${name}" label is cut off`);
      if (rect.width < 24 || rect.height < 24) problems.push(`key "${name}" is too small to tap`);
    }
    keys.forEach((a, i) => {
      for (const b of keys.slice(i + 1)) {
        const apart = a.rect.right <= b.rect.left || b.rect.right <= a.rect.left
          || a.rect.bottom <= b.rect.top || b.rect.bottom <= a.rect.top;
        if (!apart) problems.push(`keys "${a.name}" and "${b.name}" overlap`);
      }
    });
    for (const selector of ['#orientation-toggle', '#theme-switch', '#history-toggle', '.display']) {
      if (!inside(document.querySelector(selector).getBoundingClientRect())) problems.push(`${selector} sticks out of the calculator`);
    }
    const value = document.querySelector('#value');
    if (value.scrollWidth > value.clientWidth) problems.push('display value is cut off');
    if (document.documentElement.scrollWidth > window.innerWidth) problems.push('page scrolls horizontally');
    return problems;
  });

async function clickKeys(page, names) {
  for (const name of names) await key(page, name).click();
}

async function pressKeys(page, keys) {
  for (const k of keys) await page.keyboard.press(k);
}

async function openHistory(page) {
  const toggle = page.locator('#history-toggle');
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  await expect(page.locator('#history-panel')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(value(page)).toHaveText('0');
});

test('evaluates with operator precedence using the keypad', async ({ page }, testInfo) => {
  await clickKeys(page, ['2', 'Add', '3', 'Multiply']);
  await expect(key(page, 'Multiply')).toHaveClass(/is-active/);
  await expect(expression(page)).toHaveText('2 + 3 ×');
  await snap(page, testInfo, 'pending operator');

  await clickKeys(page, ['4', 'Equals']);
  await expect(value(page)).toHaveText('14');
  await expect(expression(page)).toHaveText('2 + 3 × 4 =');
  await snap(page, testInfo, '2 + 3 × 4 = 14');
});

test('supports keyboard input with clean decimals', async ({ page }, testInfo) => {
  await pressKeys(page, ['0', '.', '1', '+', '0', '.', '2', 'Enter']);
  await expect(value(page)).toHaveText('0.3');
  await snap(page, testInfo, '0.1 + 0.2 = 0.3');

  await pressKeys(page, ['7', '*', '6', 'Backspace', '8', '-', '1', '0', '0', 'Enter']);
  await expect(value(page)).toHaveText('−44');
  await expect(expression(page)).toHaveText('7 × 8 − 100 =');

  await page.keyboard.press('Escape');
  await expect(value(page)).toHaveText('0');
  await expect(expression(page)).toHaveText('');
});

test('shows Error for division by zero and recovers on the next key', async ({ page }, testInfo) => {
  await pressKeys(page, ['5', '/', '0', 'Enter']);
  await expect(value(page)).toHaveText('Error');
  await expect(value(page)).toHaveClass(/is-error/);
  await expect(expression(page)).toHaveText('Cannot divide by zero');
  await snap(page, testInfo, 'division by zero');

  await page.keyboard.press('7');
  await expect(value(page)).toHaveText('7');
  await expect(value(page)).not.toHaveClass(/is-error/);
});

test('records history and reuses a past result', async ({ page }, testInfo) => {
  await openHistory(page);
  await expect(page.locator('#history-empty')).toBeVisible();

  await pressKeys(page, ['1', '2', '*', '1', '2', 'Enter', '1', '0', '0', '/', '8', 'Enter']);
  const items = page.locator('.history-item');
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText('100 ÷ 8 =');
  await expect(items.first()).toContainText('12.5');
  await expect(page.locator('#history-count')).toHaveText('2');
  await snap(page, testInfo, 'history with two calculations');

  await pressKeys(page, ['5', '0', '0', '-']);
  await page.locator('.history-item[data-result="144"]').click();
  await expect(expression(page)).toHaveText('500 − 144');
  await page.keyboard.press('Enter');
  await expect(value(page)).toHaveText('356');
  await snap(page, testInfo, 'reused 144 from history');
});

test('rings the bell for every result above 1000', async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    window.__bellRings = 0;
    const connect = AudioNode.prototype.connect;
    // Each ring routes one master gain node into the speakers.
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target instanceof AudioDestinationNode) window.__bellRings += 1;
      return connect.call(this, target, ...rest);
    };
  });
  await page.reload();
  const rings = () => page.evaluate(() => window.__bellRings);

  await pressKeys(page, ['9', '9', '9', '+', '2', 'Enter']);
  await expect(value(page)).toHaveText('1,001');
  expect(await rings()).toBe(1);
  await snap(page, testInfo, '1,001 rings the bell');

  await page.keyboard.press('Enter');
  expect(await rings(), 'a repeated = does not ring again').toBe(1);

  await pressKeys(page, ['5', '0', '0', '+', '5', '0', '0', 'Enter']);
  await expect(value(page)).toHaveText('1,000');
  expect(await rings(), 'exactly 1000 does not ring').toBe(1);

  await pressKeys(page, ['1', '5', '0', '0', 'Enter']);
  expect(await rings()).toBe(2);

  await pressKeys(page, ['5', '/', '0', 'Enter']);
  expect(await rings(), 'errors do not ring').toBe(2);
});

test('switches between dark and light themes and remembers the choice', async ({ page }, testInfo) => {
  const html = page.locator('html');
  const dark = page.getByRole('button', { name: 'Dark', exact: true });
  const light = page.getByRole('button', { name: 'Light', exact: true });
  const bodyColor = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(dark).toHaveAttribute('aria-pressed', 'true');
  expect(await bodyColor()).toBe('rgb(14, 16, 20)');
  await pressKeys(page, ['1', '2', '3', '4', '+', '5', '6', 'Enter']);
  await snap(page, testInfo, 'dark theme');

  await light.click();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(light).toHaveAttribute('aria-pressed', 'true');
  await expect(dark).toHaveAttribute('aria-pressed', 'false');
  expect(await bodyColor()).toBe('rgb(233, 237, 243)');
  await snap(page, testInfo, 'light theme');

  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'light');
  await expect(light).toHaveAttribute('aria-pressed', 'true');
  await snap(page, testInfo, 'light theme after reload');
});

test('fits the screen and toggles the history panel', async ({ page }, testInfo) => {
  const overflows = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflows, 'no horizontal scrolling').toBe(false);

  const panel = page.locator('#history-panel');
  const toggle = page.locator('#history-toggle');
  const startsOpen = testInfo.project.name !== 'mobile';

  await expect(toggle).toHaveAttribute('aria-expanded', String(startsOpen));
  await expect(panel).toBeVisible({ visible: startsOpen });
  await snap(page, testInfo, startsOpen ? 'history open by default' : 'history collapsed by default');

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', String(!startsOpen));
  await expect(panel).toBeVisible({ visible: !startsOpen });
  await snap(page, testInfo, startsOpen ? 'history collapsed' : 'history opened');
});

test('shows an accessible layout toggle in the header', async ({ page }, testInfo) => {
  const toggle = orientationToggle(page);
  await expect(page.locator('.calc-header').getByRole('switch')).toHaveCount(1);
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-label', 'Landscape layout');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle.locator('[data-orientation-option="portrait"]')).toHaveCSS('background-color', 'rgb(79, 124, 255)');
  await snap(page, testInfo, 'layout toggle in the header');

  await page.keyboard.press('Tab');
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('html')).toHaveAttribute('data-orientation', 'landscape');
  await expect(toggle.locator('[data-orientation-option="landscape"]')).toHaveCSS('background-color', 'rgb(79, 124, 255)');

  await page.keyboard.press('Space');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('html')).toHaveAttribute('data-orientation', 'portrait');
});

test('switches between portrait and landscape layouts', async ({ page }, testInfo) => {
  const html = page.locator('html');
  const toggle = orientationToggle(page);
  await pressKeys(page, ['1', '2', '3', '4', '5', '6', '*', '7', '8', '9']);

  await expect(html).toHaveAttribute('data-orientation', 'portrait');
  expect(await calculatorShape(page)).toBe('portrait');
  expect(await keypadColumns(page)).toBe(4);
  expect(await layoutProblems(page)).toEqual([]);

  await toggle.click();
  await expect(html).toHaveAttribute('data-orientation', 'landscape');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect(await calculatorShape(page)).toBe('landscape');
  expect(await keypadColumns(page)).toBe(5);
  expect(await layoutProblems(page)).toEqual([]);
  await snap(page, testInfo, 'landscape layout');

  await toggle.click();
  await expect(html).toHaveAttribute('data-orientation', 'portrait');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(await calculatorShape(page)).toBe('portrait');
  expect(await keypadColumns(page)).toBe(4);
  expect(await layoutProblems(page)).toEqual([]);
  await snap(page, testInfo, 'back to portrait layout');
});

test('animates the layout switch unless reduced motion is requested', async ({ page }) => {
  await page.addInitScript(() => {
    window.__layoutTransitions = 0;
    const start = document.startViewTransition;
    if (!start) return;
    document.startViewTransition = function (...args) {
      window.__layoutTransitions += 1;
      window.__lastLayoutTransition = start.apply(this, args);
      return window.__lastLayoutTransition;
    };
  });
  await page.reload();
  test.skip(!(await page.evaluate(() => 'startViewTransition' in document)), 'This browser has no View Transitions');
  const html = page.locator('html');
  const transitions = () => page.evaluate(() => window.__layoutTransitions);

  await orientationToggle(page).click();
  await expect(html).toHaveAttribute('data-orientation', 'landscape');
  expect(await transitions()).toBe(1);

  // A key pressed while the animation is still running must not be lost.
  await orientationToggle(page).click();
  await key(page, '7').click();
  await expect(html).toHaveAttribute('data-orientation', 'portrait');
  await expect(value(page)).toHaveText('7');
  expect(await transitions()).toBe(2);

  // Two clicks before the first animation has started cancel each other out.
  await orientationToggle(page).evaluate(async (toggle) => {
    toggle.click();
    toggle.click();
    await window.__lastLayoutTransition.updateCallbackDone;
  });
  await expect(html).toHaveAttribute('data-orientation', 'portrait');
  await expect(orientationToggle(page)).toHaveAttribute('aria-checked', 'false');
  expect(await transitions()).toBe(4);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await orientationToggle(page).click();
  await expect(html).toHaveAttribute('data-orientation', 'landscape');
  expect(await transitions(), 'reduced motion switches at once').toBe(4);
});

test('keeps the calculation and history when the layout changes', async ({ page }, testInfo) => {
  await pressKeys(page, ['1', '2', '*', '1', '2', 'Enter', '5', '0', '0', '-', '4']);
  const expectMidCalculation = async () => {
    await expect(expression(page)).toHaveText('500 − 4');
    await expect(value(page)).toHaveText('4');
    await expect(page.locator('#history-count')).toHaveText('1');
    await expect(page.locator('.history-item')).toHaveCount(1);
  };
  await expectMidCalculation();

  await orientationToggle(page).click();
  await expect(page.locator('html')).toHaveAttribute('data-orientation', 'landscape');
  await expectMidCalculation();
  await snap(page, testInfo, 'mid-calculation in landscape');

  await orientationToggle(page).click();
  await expect(page.locator('html')).toHaveAttribute('data-orientation', 'portrait');
  await expectMidCalculation();

  await orientationToggle(page).click();
  await clickKeys(page, ['4', 'Equals']);
  await expect(expression(page)).toHaveText('500 − 44 =');
  await expect(value(page)).toHaveText('456');
  await expect(page.locator('#history-count')).toHaveText('2');
  await snap(page, testInfo, 'calculation finished in landscape');
});

test('remembers the layout after a reload', async ({ page }, testInfo) => {
  await orientationToggle(page).click();
  await expect(page.locator('html')).toHaveAttribute('data-orientation', 'landscape');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-orientation', 'landscape');
  await expect(orientationToggle(page)).toHaveAttribute('aria-checked', 'true');
  expect(await calculatorShape(page)).toBe('landscape');
  expect(await keypadColumns(page)).toBe(5);
  await snap(page, testInfo, 'landscape layout after reload');

  await orientationToggle(page).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-orientation', 'portrait');
  await expect(orientationToggle(page)).toHaveAttribute('aria-checked', 'false');
});

test('landscape layout shrinks to fit narrow screens', async ({ page }, testInfo) => {
  await orientationToggle(page).click();
  await expect(page.locator('html')).toHaveAttribute('data-orientation', 'landscape');
  await pressKeys(page, ['9', '8', '7', '6', '5', '4', '3', '2', '1', '*', '1', '2', '3', '4', '5', '6', '7', '8', '9']);

  // 320px is too narrow to stay wider than tall with tappable keys; it only has to fit.
  for (const [width, shape] of [[412, 'landscape'], [360, 'landscape'], [320, null]]) {
    await page.setViewportSize({ width, height: 740 });
    expect(await layoutProblems(page), `${width}px wide`).toEqual([]);
    expect(await keypadColumns(page), `${width}px wide`).toBe(5);
    if (shape) expect(await calculatorShape(page), `${width}px wide`).toBe(shape);
    await snap(page, testInfo, `landscape layout at ${width}px wide`);
  }
});

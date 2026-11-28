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

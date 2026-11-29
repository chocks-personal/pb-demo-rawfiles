'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const {
  CalcError,
  evaluateExpression,
  formatNumber,
  groupDigits,
  createCalculator,
  mapKey,
  shouldDing,
  normalizeTheme,
  normalizeOrientation,
  DING_THRESHOLD,
} = require(path.join(__dirname, '..', 'script.js'));

const KEY_ACTIONS = {
  '.': ['decimal'],
  '+': ['operator', '+'],
  '-': ['operator', '-'],
  '*': ['operator', '*'],
  '/': ['operator', '/'],
  '=': ['evaluate'],
  '%': ['percent'],
  n: ['toggleSign'],
  '<': ['backspace'],
  C: ['clear'],
};

// Presses keypad buttons in order: digits, . + - * / = %, n (+/-), < (DEL), C (AC).
function press(calc, sequence) {
  for (const ch of sequence) {
    if (/\d/.test(ch)) calc.dispatch('digit', ch);
    else if (KEY_ACTIONS[ch]) calc.dispatch(...KEY_ACTIONS[ch]);
    else throw new Error(`Unknown key "${ch}" in test sequence`);
  }
  return calc.getView();
}

const run = (sequence) => press(createCalculator(), sequence);

function assertCalcError(input, code) {
  assert.throws(
    () => evaluateExpression(input),
    (err) => err instanceof CalcError && err.code === code,
    `${JSON.stringify(input)} should throw ${code}`,
  );
}

test('operator precedence', async (t) => {
  const cases = [
    ['2 + 3 × 4', 14],
    ['2+3*4', 14],
    ['10 − 4 ÷ 2', 8],
    ['2 * 3 + 4 * 5', 26],
    ['100 / 10 / 2', 5],
    ['10 - 3 - 2', 5],
    ['2 * 3 * 4 - 6 / 3 + 1', 23],
    ['1 + 2 * 3 - 4 / 2', 5],
  ];
  for (const [input, expected] of cases) {
    await t.test(input, () => assert.equal(evaluateExpression(input), expected));
  }
});

test('floating-point results are clean', async (t) => {
  const cases = [
    ['0.1 + 0.2', '0.3'],
    ['0.7 + 0.1', '0.8'],
    ['1.1 * 1.1', '1.21'],
    ['3 * 1.1', '3.3'],
    ['0.3 - 0.1', '0.2'],
    ['1 / 3 * 3', '1'],
    ['1 / 3', '0.333333333333333'],
    ['9.95 * 100', '995'],
  ];
  for (const [input, expected] of cases) {
    await t.test(input, () => assert.equal(formatNumber(evaluateExpression(input)), expected));
  }
});

test('negative numbers', async (t) => {
  const cases = [
    ['-5 + 3', -2],
    ['2 * -3', -6],
    ['5 - -3', 8],
    ['-2 * -2', 4],
    ['-10 / 4', -2.5],
    ['3 - 5 * 2', -7],
  ];
  for (const [input, expected] of cases) {
    await t.test(input, () => assert.equal(evaluateExpression(input), expected));
  }
});

test('division by zero throws DIV_ZERO', () => {
  assertCalcError('5 / 0', 'DIV_ZERO');
  assertCalcError('0 / 0', 'DIV_ZERO');
  assertCalcError('5 / -0', 'DIV_ZERO');
  assertCalcError('1 + 2 / 0', 'DIV_ZERO');
  assertCalcError('10 / 5 / 0', 'DIV_ZERO');
});

test('invalid syntax throws SYNTAX', () => {
  for (const input of ['', '2 +', '* 2', '2 + * 3', '1.2.3', '2 & 3', '4 4']) {
    assertCalcError(input, 'SYNTAX');
  }
});

test('overflow throws OVERFLOW', () => {
  assertCalcError('1e308 * 10', 'OVERFLOW');
});

test('number formatting', () => {
  assert.equal(formatNumber(-0), '0');
  assert.equal(formatNumber(1e20), '1e+20');
  assert.equal(formatNumber(1.5e-9), '1.5e-9');
  assert.equal(formatNumber(123456.789), '123456.789');
  assert.equal(groupDigits('1234567.891'), '1,234,567.891');
  assert.equal(groupDigits('-1234'), '−1,234');
  assert.equal(groupDigits('12.'), '12.');
});

test('calculator: precedence through the keypad and dual-line display', () => {
  const view = run('2+3*4=');
  assert.equal(view.value, '14');
  assert.equal(view.expression, '2 + 3 × 4 =');
  assert.equal(run('0.1+0.2=').value, '0.3');
  assert.equal(run('12+7').expression, '12 + 7');
  assert.equal(run('12+').value, '12', 'shows the left operand while an operator is pending');
});

test('calculator: decimal validation', () => {
  assert.equal(run('1..2').value, '1.2');
  assert.equal(run('1.2.3').value, '1.23');
  assert.equal(run('.5').value, '0.5');
  assert.equal(run('3+.').value, '0.');
  assert.equal(run('5.+1=').value, '6');
  assert.equal(run('5.+').expression, '5 +');
});

test('calculator: leading zeros and digit limit', () => {
  assert.equal(run('0007').value, '7');
  assert.equal(run('1234567890123456789').value, '123,456,789,012,345');
});

test('calculator: sign toggle', () => {
  assert.equal(run('5n').value, '−5');
  assert.equal(run('5nn').value, '5');
  assert.equal(run('n7').value, '−7');
  assert.equal(run('5n+3=').value, '−2');
  const view = run('8*3n');
  assert.equal(view.expression, '8 × (−3)');
  assert.equal(run('8*3n=').value, '−24');
});

test('calculator: percentage', () => {
  assert.equal(run('50%').value, '0.5');
  assert.equal(run('200+5%=').value, '200.05');
  assert.equal(run('7%').value, '0.07');
  assert.equal(run('2+3=%').value, '0.05');
});

test('calculator: DEL removes the last digit or operator', () => {
  assert.equal(run('123<').value, '12');
  assert.equal(run('12+<').expression, '');
  assert.equal(run('12+<3').value, '123');
  assert.equal(run('5<<<').value, '0');
  assert.equal(run('5n<').value, '0');
  const view = run('2+3=<');
  assert.equal(view.expression, '', 'first DEL after = clears the expression line');
  assert.equal(view.value, '5');
});

test('calculator: AC resets expression and history', () => {
  const calc = createCalculator();
  press(calc, '2+2=');
  assert.equal(calc.getView().history.length, 1);
  const view = press(calc, '3+C');
  assert.equal(view.value, '0');
  assert.equal(view.expression, '');
  assert.equal(view.history.length, 0);
});

test('calculator: operators replace a pending operator', () => {
  const view = run('6+*');
  assert.equal(view.expression, '6 ×');
  assert.equal(view.pendingOperator, '*');
  assert.equal(run('6+*2=').value, '12');
  assert.equal(run('*5=').value, '0', 'starting with an operator uses 0 as the left operand');
});

test('calculator: continuing after a result', () => {
  assert.equal(run('2+3=*4=').value, '20', 'operator after = continues from the result');
  assert.equal(run('2+3=7').value, '7', 'digit after = starts a new number');
  assert.equal(run('2+3=7').expression, '');
  assert.equal(run('2+3==').value, '5', 'repeated = is ignored');
});

test('calculator: division by zero shows Error and resets on next key', () => {
  const calc = createCalculator();
  let view = press(calc, '5/0=');
  assert.equal(view.value, 'Error');
  assert.equal(view.isError, true);
  assert.equal(view.expression, 'Cannot divide by zero');

  view = press(calc, '7');
  assert.equal(view.isError, false);
  assert.equal(view.value, '7');
  assert.equal(press(calc, '+1=').value, '8');

  for (const key of ['+', '=', '<', '%']) {
    const after = run(`5/0=${key}`);
    assert.equal(after.isError, false, `"${key}" clears the error`);
    assert.equal(after.value, '0');
    assert.equal(after.expression, '');
  }
  assert.equal(run('5/0=.').value, '0.');
  assert.equal(run('5/0=n').value, '−0');
});

test('calculator: incomplete expression shows Error', () => {
  const view = run('5+=');
  assert.equal(view.value, 'Error');
  assert.equal(view.expression, 'Incomplete expression');
  assert.equal(run('5+=9').value, '9');
});

test('calculator: errors are not added to history', () => {
  const calc = createCalculator();
  press(calc, '5/0=');
  press(calc, '1+1=');
  assert.deepEqual(calc.getView().history, [{ expression: '1 + 1', result: '2' }]);
});

test('calculator: history records calculations newest first and results can be reused', () => {
  const calc = createCalculator();
  press(calc, '2+3*4=');
  press(calc, '10/4=');
  const { history } = calc.getView();
  assert.deepEqual(history, [
    { expression: '10 ÷ 4', result: '2.5' },
    { expression: '2 + 3 × 4', result: '14' },
  ]);

  calc.dispatch('use', '14');
  assert.equal(calc.getView().value, '14');
  assert.equal(press(calc, '+1=').value, '15');

  press(calc, '100-');
  calc.dispatch('use', '2.5');
  assert.equal(calc.getView().expression, '100 − 2.5');
  assert.equal(press(calc, '=').value, '97.5');

  press(calc, '9*');
  calc.dispatch('use', '14');
  assert.equal(press(calc, '1').value, '1', 'typing after reuse replaces the reused value');
});

test('calculator: very large results use exponent form', () => {
  const view = run('999999999999999*999999999999999=');
  assert.equal(view.value, '9.99999999999998e+29');
  assert.equal(press(createCalculator(), '999999999999999*999999999999999=5').value, '5');
});

test('keyboard mapping', () => {
  assert.deepEqual(mapKey('7'), { action: 'digit', value: '7' });
  assert.deepEqual(mapKey('*'), { action: 'operator', value: '*' });
  assert.deepEqual(mapKey('/'), { action: 'operator', value: '/' });
  assert.deepEqual(mapKey('-'), { action: 'operator', value: '-' });
  assert.deepEqual(mapKey('+'), { action: 'operator', value: '+' });
  assert.deepEqual(mapKey('Enter'), { action: 'evaluate' });
  assert.deepEqual(mapKey('='), { action: 'evaluate' });
  assert.deepEqual(mapKey('Backspace'), { action: 'backspace' });
  assert.deepEqual(mapKey('Escape'), { action: 'clear' });
  assert.deepEqual(mapKey('.'), { action: 'decimal' });
  assert.deepEqual(mapKey('%'), { action: 'percent' });
  assert.equal(mapKey('a'), null);
});

// Same keys as press(), but returns how many dispatches asked for the bell.
function countDings(sequence) {
  const calc = createCalculator();
  let dings = 0;
  for (const ch of sequence) {
    const outcome = /\d/.test(ch) ? calc.dispatch('digit', ch) : calc.dispatch(...KEY_ACTIONS[ch]);
    if (outcome.ding) dings += 1;
  }
  return dings;
}

test('bell: threshold is 1000', () => {
  assert.equal(DING_THRESHOLD, 1000);
  assert.equal(shouldDing('1000.0001'), true);
  assert.equal(shouldDing('1000'), false);
  assert.equal(shouldDing('-5000'), false);
  assert.equal(shouldDing('1e+20'), true);
});

test('bell: rings for every result above 1000', async (t) => {
  const cases = [
    ['999+2=', 1, '1001'],
    ['500+500=', 0, 'exactly 1000'],
    ['2000/2=', 0, '1000 again'],
    ['1500=', 1, 'a single number above 1000'],
    ['600*2=+300=+1=', 3, 'each result above 1000 rings, even when already above'],
    ['600*2=-500=+400=', 2, '1200 rings, 700 does not, 1100 rings again'],
    ['5000-6000=', 0, 'negative results'],
    ['999999999999999*999999999999999=', 1, 'exponent-form results'],
    ['1500+1==', 1, 'repeated = does not ring again'],
    ['1500==', 1, 'repeated = on a single number does not ring again'],
    ['1500=n=', 1, '= after toggling to -1500 does not ring'],
    ['200000%=', 1, '= on a percent result above 1000 rings'],
    ['5/0=', 0, 'errors'],
    ['1500+=', 0, 'incomplete expression'],
    ['1500', 0, 'typing a number is not a result'],
    ['2000%', 0, 'percent is not a result'],
  ];
  for (const [sequence, expected, label] of cases) {
    await t.test(`${sequence} (${label})`, () => assert.equal(countDings(sequence), expected));
  }
});

test('bell: = on a reused history value above 1000 rings once', () => {
  const calc = createCalculator();
  calc.dispatch('use', '1500');
  assert.equal(calc.dispatch('evaluate').ding, true);
  assert.equal(calc.dispatch('evaluate').ding, false);
});

test('bell: dispatch reports unknown actions', () => {
  assert.deepEqual(createCalculator().dispatch('nope'), { handled: false, ding: false });
  assert.deepEqual(createCalculator().dispatch('digit', '5'), { handled: true, ding: false });
});

test('themes: only dark and light are accepted, dark is the default', () => {
  assert.equal(normalizeTheme('light'), 'light');
  assert.equal(normalizeTheme('dark'), 'dark');
  assert.equal(normalizeTheme(null), 'dark');
  assert.equal(normalizeTheme('purple'), 'dark');
  assert.equal(normalizeTheme(undefined), 'dark');
});

test('layout: only portrait and landscape are accepted, portrait is the default', () => {
  assert.equal(normalizeOrientation('landscape'), 'landscape');
  assert.equal(normalizeOrientation('portrait'), 'portrait');
  assert.equal(normalizeOrientation(null), 'portrait');
  assert.equal(normalizeOrientation('sideways'), 'portrait');
  assert.equal(normalizeOrientation(undefined), 'portrait');
});

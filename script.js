// Runs unchanged in the browser and under Node (for tests): the engine has no DOM
// dependencies, and the UI binding only starts when a document exists.
(() => {
  'use strict';

  const DISPLAY_OPERATORS = { '+': '+', '-': '−', '*': '×', '/': '÷' };
  const MAX_DIGITS = 15;
  // 15 significant digits is the most a double can round-trip, so rounding to it
  // removes binary artifacts (0.30000000000000004 -> 0.3) without losing real digits.
  const PRECISION = 15;
  const HISTORY_LIMIT = 50;
  const DING_THRESHOLD = 1000;
  const BELL_BASE_HZ = 880;
  // [frequency ratio, level]: inharmonic partials make it sound like a bell rather than a beep.
  const BELL_PARTIALS = [[1, 1], [2.76, 0.45], [5.4, 0.25], [8.93, 0.12]];
  const THEMES = ['dark', 'light'];
  const THEME_STORAGE_KEY = 'calculator-theme';
  const THEME_COLORS = { dark: '#0e1014', light: '#e9edf3' };
  const ORIENTATIONS = ['portrait', 'landscape'];
  const ORIENTATION_STORAGE_KEY = 'calculator-orientation';
  const NUMBER_RE = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
  const NUMBER_PREFIX_RE = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i;

  class CalcError extends Error {
    constructor(code, message) {
      super(message);
      this.name = 'CalcError';
      this.code = code;
    }
  }

  const isOperator = (token) => Object.hasOwn(DISPLAY_OPERATORS, token);
  const isNumberToken = (token) => typeof token === 'string' && NUMBER_RE.test(token);
  // Exponent-form results ("1.5e+20") are replaced, not appended to, when typing.
  const isEditable = (token) => !/e/i.test(token);
  const digitCount = (token) => token.replace(/\D/g, '').length;
  const shouldDing = (result) => Number(result) > DING_THRESHOLD;
  const normalizeTheme = (value) => (THEMES.includes(value) ? value : 'dark');
  const normalizeOrientation = (value) => (ORIENTATIONS.includes(value) ? value : 'portrait');

  function tokenize(input) {
    const src = String(input).replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) {
        i += 1;
      } else if ('+-*/'.includes(ch)) {
        tokens.push(ch);
        i += 1;
      } else {
        const match = NUMBER_PREFIX_RE.exec(src.slice(i));
        if (!match) throw new CalcError('SYNTAX', `Unexpected "${ch}"`);
        tokens.push(match[0]);
        i += match[0].length;
      }
    }
    return tokens;
  }

  function roundPrecise(n) {
    if (n === 0) return 0; // also normalizes -0
    return Number.parseFloat(n.toPrecision(PRECISION));
  }

  // Grammar (standard precedence, left-associative):
  //   expression := term (('+' | '-') term)*
  //   term       := factor (('*' | '/') factor)*
  //   factor     := ('+' | '-') factor | number
  function evaluateTokens(tokens) {
    if (!Array.isArray(tokens) || tokens.length === 0) {
      throw new CalcError('SYNTAX', 'Empty expression');
    }
    let pos = 0;
    const peek = () => tokens[pos];
    const next = () => tokens[pos++];

    function parseFactor() {
      const token = next();
      if (token === '-') return -parseFactor();
      if (token === '+') return parseFactor();
      if (isNumberToken(token)) return Number(token);
      if (token === undefined) throw new CalcError('SYNTAX', 'Incomplete expression');
      throw new CalcError('SYNTAX', `Unexpected "${DISPLAY_OPERATORS[token] ?? token}"`);
    }

    function parseTerm() {
      let value = parseFactor();
      while (peek() === '*' || peek() === '/') {
        const op = next();
        const rhs = parseFactor();
        if (op === '*') {
          value *= rhs;
        } else {
          if (rhs === 0) throw new CalcError('DIV_ZERO', 'Cannot divide by zero');
          value /= rhs;
        }
      }
      return value;
    }

    function parseExpression() {
      let value = parseTerm();
      while (peek() === '+' || peek() === '-') {
        const op = next();
        const rhs = parseTerm();
        value = op === '+' ? value + rhs : value - rhs;
      }
      return value;
    }

    const result = parseExpression();
    if (pos < tokens.length) {
      const token = tokens[pos];
      throw new CalcError('SYNTAX', `Unexpected "${DISPLAY_OPERATORS[token] ?? token}"`);
    }
    if (!Number.isFinite(result)) throw new CalcError('OVERFLOW', 'Result is too large');
    return roundPrecise(result);
  }

  const evaluateExpression = (input) => evaluateTokens(tokenize(input));

  function formatNumber(value) {
    const n = roundPrecise(value);
    if (!Number.isFinite(n)) throw new CalcError('OVERFLOW', 'Result is too large');
    if (n === 0) return '0';
    const abs = Math.abs(n);
    if (abs >= 1e15 || abs < 1e-6) {
      const [mantissa, exponent] = n.toExponential(PRECISION - 1).split('e');
      return `${mantissa.replace(/0+$/, '').replace(/\.$/, '')}e${exponent}`;
    }
    return String(n);
  }

  function groupDigits(token) {
    const negative = token.startsWith('-');
    const body = negative ? token.slice(1) : token;
    const sign = negative ? '−' : '';
    if (/e/i.test(body)) return sign + body;
    const [intPart, decPart] = body.split('.');
    const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return sign + grouped + (decPart === undefined ? '' : `.${decPart}`);
  }

  function formatExpression(tokens) {
    return tokens
      .map((token, i) => {
        if (isOperator(token)) return DISPLAY_OPERATORS[token];
        const shown = groupDigits(token);
        return i > 0 && token.startsWith('-') ? `(${shown})` : shown;
      })
      .join(' ');
  }

  function createCalculator() {
    const state = {
      tokens: [], // alternating number strings and operators: ['2', '+', '3.5']
      fresh: false, // last number is a result/reused value: typing replaces it
      summary: null, // "2 + 3 × 4 =" shown after evaluating
      error: null,
      history: [],
      justEvaluated: false,
    };

    const last = () => state.tokens[state.tokens.length - 1];
    const lastIsNumber = () => isNumberToken(last());
    const setLast = (value) => {
      state.tokens[state.tokens.length - 1] = value;
    };

    function reset() {
      state.tokens = [];
      state.fresh = false;
      state.summary = null;
      state.error = null;
    }

    function clearError() {
      if (!state.error) return false;
      reset();
      return true;
    }

    function inputDigit(digit) {
      if (!/^\d$/.test(String(digit))) return;
      clearError();
      state.summary = null;
      if (!lastIsNumber()) {
        state.tokens.push(String(digit));
      } else {
        const current = last();
        if (state.fresh || !isEditable(current)) setLast(String(digit));
        else if (current === '0') setLast(String(digit));
        else if (current === '-0') setLast(`-${digit}`);
        else if (digitCount(current) < MAX_DIGITS) setLast(current + digit);
      }
      state.fresh = false;
    }

    function inputDecimal() {
      clearError();
      state.summary = null;
      if (!lastIsNumber()) {
        state.tokens.push('0.');
      } else {
        const current = last();
        if (state.fresh || !isEditable(current)) setLast('0.');
        else if (!current.includes('.')) setLast(`${current}.`);
      }
      state.fresh = false;
    }

    function inputOperator(op) {
      if (!isOperator(op)) return;
      if (clearError()) return;
      state.summary = null;
      if (state.tokens.length === 0) state.tokens.push('0');
      if (isOperator(last())) {
        setLast(op);
        return;
      }
      if (last().endsWith('.')) setLast(last().slice(0, -1));
      state.tokens.push(op);
      state.fresh = false;
    }

    function backspace() {
      if (clearError()) return;
      if (state.summary !== null) {
        // First DEL after "=" keeps the result but makes it editable.
        state.summary = null;
        state.fresh = false;
        return;
      }
      if (state.tokens.length === 0) return;
      const current = last();
      const trimmed = isOperator(current) || !isEditable(current) ? '' : current.slice(0, -1);
      if (trimmed === '' || trimmed === '-') state.tokens.pop();
      else setLast(trimmed);
      state.fresh = false;
    }

    function toggleSign() {
      clearError();
      state.summary = null;
      if (!lastIsNumber()) {
        state.tokens.push('-0');
        state.fresh = false;
        return;
      }
      const current = last();
      setLast(current.startsWith('-') ? current.slice(1) : `-${current}`);
    }

    function percent() {
      if (clearError()) return;
      if (!lastIsNumber()) return;
      state.summary = null;
      setLast(formatNumber(Number(last()) / 100));
      state.fresh = true;
    }

    function evaluate() {
      if (clearError()) return;
      if (state.summary !== null || state.tokens.length === 0) return;
      if (state.tokens.length === 1) {
        if (state.justEvaluated) return undefined; // repeated "=" shows nothing new
        const result = formatNumber(Number(last()));
        setLast(result);
        state.fresh = true;
        return { ding: shouldDing(result) };
      }
      const expression = formatExpression(state.tokens);
      try {
        const result = formatNumber(evaluateTokens(state.tokens));
        state.history.unshift({ expression, result });
        state.history.length = Math.min(state.history.length, HISTORY_LIMIT);
        state.tokens = [result];
        state.summary = `${expression} =`;
        state.fresh = true;
        return { ding: shouldDing(result) };
      } catch (err) {
        if (!(err instanceof CalcError)) throw err;
        state.error = err;
      }
    }

    function clearAll() {
      reset();
      state.history = [];
    }

    function useValue(value) {
      if (!isNumberToken(value)) return;
      clearError();
      state.summary = null;
      if (lastIsNumber()) setLast(value);
      else state.tokens.push(value);
      state.fresh = true;
    }

    const actions = {
      digit: inputDigit,
      decimal: inputDecimal,
      operator: inputOperator,
      evaluate,
      backspace,
      clear: clearAll,
      toggleSign,
      percent,
      use: useValue,
    };

    function dispatch(action, value) {
      const handler = actions[action];
      if (!handler) return { handled: false, ding: false };
      const outcome = handler(value);
      state.justEvaluated = action === 'evaluate';
      return { handled: true, ding: Boolean(outcome?.ding) };
    }

    function getView() {
      if (state.error) {
        return {
          expression: state.error.message,
          value: 'Error',
          isError: true,
          pendingOperator: null,
          history: state.history.map((entry) => ({ ...entry })),
        };
      }
      const lastNumber = [...state.tokens].reverse().find(isNumberToken);
      let expression = '';
      if (state.summary !== null) expression = state.summary;
      else if (state.tokens.some(isOperator)) expression = formatExpression(state.tokens);
      return {
        expression,
        value: lastNumber === undefined ? '0' : groupDigits(lastNumber),
        isError: false,
        pendingOperator: isOperator(last()) ? last() : null,
        history: state.history.map((entry) => ({ ...entry })),
      };
    }

    return { dispatch, getView };
  }

  function mapKey(key) {
    if (/^\d$/.test(key)) return { action: 'digit', value: key };
    switch (key) {
      case '.':
      case ',':
        return { action: 'decimal' };
      case '+':
      case '-':
      case '*':
      case '/':
        return { action: 'operator', value: key };
      case 'Enter':
      case '=':
        return { action: 'evaluate' };
      case 'Backspace':
        return { action: 'backspace' };
      case 'Escape':
        return { action: 'clear' };
      case '%':
        return { action: 'percent' };
      default:
        return null;
    }
  }

  function loadSetting(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null; // Storage can be blocked by privacy settings.
    }
  }

  function saveSetting(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Without storage the choice lasts until the page is reloaded.
    }
  }

  function setDocumentTheme(theme) {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);
  }

  function createBell() {
    let context = null;
    return function ring() {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      // Created on first use: browsers only allow audio after a user gesture.
      context ??= new AudioContextClass();
      if (context.state === 'suspended') context.resume().catch(() => {});
      const start = context.currentTime;
      const end = start + 1.6;
      const master = context.createGain();
      master.gain.setValueAtTime(0.0001, start);
      master.gain.exponentialRampToValueAtTime(0.3, start + 0.01);
      master.gain.exponentialRampToValueAtTime(0.0001, end);
      master.connect(context.destination);
      for (const [ratio, level] of BELL_PARTIALS) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = BELL_BASE_HZ * ratio;
        gain.gain.value = level;
        oscillator.connect(gain).connect(master);
        oscillator.start(start);
        oscillator.stop(end);
      }
    };
  }

  function initUI() {
    const $ = (selector) => document.querySelector(selector);
    const els = {
      app: $('#app'),
      expression: $('#expression'),
      value: $('#value'),
      keypad: $('#keypad'),
      historyToggle: $('#history-toggle'),
      historyCount: $('#history-count'),
      historyList: $('#history-list'),
      historyEmpty: $('#history-empty'),
      themeSwitch: $('#theme-switch'),
      orientationToggle: $('#orientation-toggle'),
    };
    const calc = createCalculator();
    const ring = createBell();
    let orientation = normalizeOrientation(document.documentElement.dataset.orientation);

    function renderHistory(history) {
      const items = history.map((entry) => {
        const item = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'history-item';
        button.dataset.result = entry.result;
        button.title = 'Use this result';
        const expression = document.createElement('span');
        expression.className = 'history-expression';
        expression.textContent = `${entry.expression} =`;
        const result = document.createElement('span');
        result.className = 'history-result';
        result.textContent = groupDigits(entry.result);
        button.append(expression, result);
        item.append(button);
        return item;
      });
      els.historyList.replaceChildren(...items);
      els.historyEmpty.hidden = history.length > 0;
      els.historyCount.textContent = String(history.length);
    }

    function render() {
      const view = calc.getView();
      els.expression.textContent = view.expression;
      els.expression.scrollLeft = els.expression.scrollWidth;
      els.value.textContent = view.value;
      els.value.classList.toggle('is-error', view.isError);
      const length = view.value.length;
      els.value.dataset.size = length > 18 ? 'xs' : length > 13 ? 'sm' : length > 9 ? 'md' : 'lg';
      for (const key of els.keypad.querySelectorAll('[data-action="operator"]')) {
        key.classList.toggle('is-active', key.dataset.value === view.pendingOperator);
      }
      renderHistory(view.history);
    }

    function run(action, value) {
      const { ding } = calc.dispatch(action, value);
      render();
      if (ding) ring();
    }

    function showTheme(theme) {
      setDocumentTheme(theme);
      for (const option of els.themeSwitch.querySelectorAll('[data-theme-option]')) {
        option.setAttribute('aria-pressed', String(option.dataset.themeOption === theme));
      }
    }

    function showOrientation() {
      const landscape = orientation === 'landscape';
      document.documentElement.dataset.orientation = orientation;
      els.orientationToggle.setAttribute('aria-checked', String(landscape));
      els.orientationToggle.title = `Switch to ${landscape ? 'portrait' : 'landscape'} layout`;
      // A long expression stays scrolled to its end when the display changes width.
      els.expression.scrollLeft = els.expression.scrollWidth;
    }

    function flashKey({ action, value }) {
      const selector = value === undefined
        ? `[data-action="${action}"]`
        : `[data-action="${action}"][data-value="${CSS.escape(value)}"]`;
      const key = els.keypad.querySelector(selector);
      if (!key) return;
      key.classList.add('is-pressed');
      setTimeout(() => key.classList.remove('is-pressed'), 120);
    }

    els.keypad.addEventListener('click', (event) => {
      const key = event.target.closest('button[data-action]');
      if (!key) return;
      run(key.dataset.action, key.dataset.value);
      // Mouse clicks shouldn't leave focus on the key, or Enter would re-press it.
      if (event.detail > 0) key.blur();
    });

    els.historyList.addEventListener('click', (event) => {
      const item = event.target.closest('button[data-result]');
      if (!item) return;
      run('use', item.dataset.result);
    });

    els.themeSwitch.addEventListener('click', (event) => {
      const option = event.target.closest('button[data-theme-option]');
      if (!option) return;
      const theme = normalizeTheme(option.dataset.themeOption);
      showTheme(theme);
      saveSetting(THEME_STORAGE_KEY, theme);
      if (event.detail > 0) option.blur();
    });

    els.orientationToggle.addEventListener('click', (event) => {
      orientation = orientation === 'landscape' ? 'portrait' : 'landscape';
      saveSetting(ORIENTATION_STORAGE_KEY, orientation);
      if (event.detail > 0) els.orientationToggle.blur();
      const animate = typeof document.startViewTransition === 'function'
        && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // showOrientation reads `orientation` when it runs, so a second click that lands
      // before the first transition has started still ends on the layout last chosen.
      if (animate) document.startViewTransition(showOrientation);
      else showOrientation();
    });

    els.historyToggle.addEventListener('click', (event) => {
      const collapsed = els.app.classList.toggle('history-collapsed');
      els.historyToggle.setAttribute('aria-expanded', String(!collapsed));
      if (event.detail > 0) els.historyToggle.blur();
    });

    document.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // Let Enter activate whichever button has keyboard focus.
      if (event.key === 'Enter' && document.activeElement instanceof HTMLButtonElement) return;
      const mapped = mapKey(event.key);
      if (!mapped) return;
      event.preventDefault();
      run(mapped.action, mapped.value);
      flashKey(mapped);
    });

    const wide = window.matchMedia('(min-width: 760px)').matches;
    els.app.classList.toggle('history-collapsed', !wide);
    els.historyToggle.setAttribute('aria-expanded', String(wide));
    showTheme(normalizeTheme(document.documentElement.dataset.theme));
    showOrientation();
    render();
  }

  const api = {
    CalcError,
    tokenize,
    evaluateTokens,
    evaluateExpression,
    roundPrecise,
    formatNumber,
    groupDigits,
    formatExpression,
    createCalculator,
    mapKey,
    shouldDing,
    normalizeTheme,
    normalizeOrientation,
    DING_THRESHOLD,
  };

  if (typeof module === 'object' && module.exports) module.exports = api;

  if (typeof document !== 'undefined') {
    // script.js is loaded without `defer`, so this runs while <head> is parsed and the
    // saved theme and layout are in place before the first paint (no flash of the wrong one).
    setDocumentTheme(normalizeTheme(loadSetting(THEME_STORAGE_KEY)));
    document.documentElement.dataset.orientation = normalizeOrientation(
      loadSetting(ORIENTATION_STORAGE_KEY),
    );
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initUI);
    else initUI();
  }
})();

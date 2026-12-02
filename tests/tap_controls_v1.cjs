// TAP_CONTROLS_V1 test suite: generic one-finger tap controls for the terminal.
// Covers pure prompt/line parsers, live-vs-inert option scoping, hold CONTINUE,
// amount quick-pick chips, and no-keyboard-focus on touch choice taps.
//
// RUN: node tests/tap_controls_v1.cjs
'use strict';

const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const INDEX = path.resolve(__dirname, '..', 'index.html');
const HTML = fs.readFileSync(INDEX, 'utf8');

function terminalScript() {
  const scripts = [...HTML.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(m => m[1]);
  const found = scripts.find(s => s.includes('var PASSWORD = "START AGAIN"'));
  if (!found) throw new Error('Terminal IIFE not found');
  return found.replace(/\}\)\(\);\s*$/, 'window.__audit = { ev: function(s){ return eval(s); } };})();');
}

function makeHarness() {
  const els = new Map();
  let focusCalls = 0;

  class El {
    constructor(tag = 'div', id = '') {
      this.tagName = tag.toUpperCase();
      this.id = id;
      this.type = '';
      this.style = {};
      this.attrs = {};
      this.children = [];
      this._text = '';
      this._html = '';
      this.value = '';
      this.className = '';
      this.disabled = false;
      this.parentNode = null;
      this.listeners = {};
      const s = new Set();
      this.classList = {
        add: (...x) => x.forEach(y => s.add(y)),
        remove: (...x) => x.forEach(y => s.delete(y)),
        contains: x => s.has(x),
        toggle: (x, f) => {
          const on = (f === undefined) ? !s.has(x) : !!f;
          if (on) s.add(x); else s.delete(x);
          return on;
        },
      };
    }
    set innerHTML(v) { this._html = String(v); if (v === '') this.children = []; }
    get innerHTML() { return this._html; }
    set textContent(v) { this._text = String(v); }
    get textContent() { return this._text; }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    insertBefore(c) { c.parentNode = this; this.children.push(c); return c; }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k]; }
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
    click() {
      if (this.disabled) return;
      (this.listeners.click || []).forEach(fn => fn({ preventDefault() {}, stopPropagation() {}, target: this }));
    }
    focus() { focusCalls++; }
    blur() {}
    get lastChild() { return this.children[this.children.length - 1] || null; }
  }

  const getEl = (id) => {
    if (!els.has(id)) els.set(id, new El('div', id));
    return els.get(id);
  };

  const sandbox = {
    console, Math, Date, JSON, Array, Object, String, Number, Boolean, RegExp, Error, Promise,
    parseInt, parseFloat, isNaN, isFinite,
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: {
      readyState: 'complete',
      getElementById: getEl,
      createElement: (tag) => new El(tag),
      createTextNode: (t) => { const n = new El('#text'); n.textContent = t; return n; },
      addEventListener: () => {},
      removeEventListener: () => {},
      visibilityState: 'visible',
    },
    window: null,
  };
  sandbox.window = sandbox;
  sandbox.location = { hostname: 'localhost', protocol: 'http:' };

  vm.createContext(sandbox);
  vm.runInContext(terminalScript(), sandbox);
  return {
    ev: (code) => sandbox.__audit.ev(code),
    getEl,
    focusCount: () => focusCalls,
    resetFocus: () => { focusCalls = 0; },
  };
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`[PASS] ${name}`);
  } catch (err) {
    console.error(`[FAIL] ${name}\n  ${err && err.stack ? err.stack : err}`);
    process.exit(1);
  }
}
function eq(a, b, msg) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  if (ja !== jb) throw new Error(`${msg || 'mismatch'}: got ${ja}, expected ${jb}`);
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg || 'assertion failed');
}

const h = makeHarness();

test('parsePromptSpec handles ranges, slashes, and single keys across all game prompts', () => {
  const keys = (p) => h.ev(`parsePromptSpec(${JSON.stringify(p)}).map(x => x.key)`);
  eq(keys('SELECT [1-6 / S] >'), ['1', '2', '3', '4', '5', '6', 'S']);
  eq(keys('NETWORK [1-4 / M / S / B] >'), ['1', '2', '3', '4', 'M', 'S', 'B']);
  eq(keys('BUNKER [D / F / B] >'), ['D', 'F', 'B']);
  eq(keys('FUSE PANEL [M / I / C / B] >'), ['M', 'I', 'C', 'B']);
  eq(keys('MARKETS [1-5 / C / V / B] >'), ['1', '2', '3', '4', '5', 'C', 'V', 'B']);
  eq(keys('MARKET [R / P / C / Y / I / B] >'), ['R', 'P', 'C', 'Y', 'I', 'B']);
  eq(keys('BANK [V / M / B] >'), ['V', 'M', 'B']);
  eq(keys('OPEN VAULT [1-6 / B] >'), ['1', '2', '3', '4', '5', '6', 'B']);
  eq(keys('REROUTE FROM [1-3 / A / B] >'), ['1', '2', '3', 'A', 'B']);
  eq(keys('ACTIVATE ALL LAYERS? [Y/N / 1-3] >'), ['Y', 'N', '1', '2', '3']);
  eq(keys('OPEN MAIL [P1-P3 / 1-5 / B] >'), ['P1', 'P2', 'P3', '1', '2', '3', '4', '5', 'B']);
  eq(keys('AUTHORISE? [Y/N] >'), ['Y', 'N']);
  eq(keys('HOME [W / B] >'), ['W', 'B']);
  eq(keys('AIM [1-4 / B] >'), ['1', '2', '3', '4', 'B']);
  eq(keys('ORDERS [1-4 / R / B] >'), ['1', '2', '3', '4', 'R', 'B']);
});

test('parsePromptSpec extracts parenthesized and inline key=label helpers', () => {
  const spec = (p) => h.ev(`parsePromptSpec(${JSON.stringify(p)})`);
  eq(spec('MOVE FROM [1-6] (X=cancel) >').slice(-1), [{ key: 'X', label: 'CANCEL' }]);
  eq(spec('INSTALL TO [1-6] (X=cancel) >').slice(-1), [{ key: 'X', label: 'CANCEL' }]);
  eq(spec('PASSWORD ([B] = back) >'), [{ key: 'B', label: 'BACK' }]);
  eq(spec('BUNKER PASSWORD ([K] = recall key / [B] = back) >'), [
    { key: 'K', label: 'RECALL KEY' },
    { key: 'B', label: 'BACK' },
  ]);
  eq(spec('AMOUNT USD [B=back] > '), [{ key: 'B', label: 'BACK' }]);
  eq(spec('AMOUNT (USD) ([B] = back) >'), [{ key: 'B', label: 'BACK' }]);
  eq(spec('[D] DELETE   [B] BACK >'), [
    { key: 'D', label: 'DELETE' },
    { key: 'B', label: 'BACK' },
  ]);
  eq(spec('[B] BACK >'), [{ key: 'B', label: 'BACK' }]);
});

test('parseLineOptions parses single and multi-option lines and ignores non-options', () => {
  const opts = (l) => h.ev(`parseLineOptions(${JSON.stringify(l)}).map(x => ({ key: x.key, label: x.label }))`);
  eq(opts('  [1] HIERARCHY — the order of things'), [{ key: '1', label: 'HIERARCHY' }]);
  eq(opts('  [M] MOVE A FUSE   [I] INSTALL   [C] AIM SENSORS   [B] BACK'), [
    { key: 'M', label: 'MOVE A FUSE' },
    { key: 'I', label: 'INSTALL' },
    { key: 'C', label: 'AIM SENSORS' },
    { key: 'B', label: 'BACK' },
  ]);
  eq(opts('  [1] DEFENSE   ████ 4/4   —'), [{ key: '1', label: 'DEFENSE' }]);
  eq(opts('  [M] MARKETS .. buy fuses · daily dividend   ✚ READY'), [{ key: 'M', label: 'MARKETS' }]);
  eq(opts('  [P1] ★ PRIORITY · from: THE MATRIARCH'), [{ key: 'P1', label: 'PRIORITY' }]);
  eq(opts('  [1] BTC   [2] USD   [3] GEARS   [A] ABOUT   [B] BACK'), [
    { key: '1', label: 'BTC' },
    { key: '2', label: 'USD' },
    { key: '3', label: 'GEARS' },
    { key: 'A', label: 'ABOUT' },
    { key: 'B', label: 'BACK' },
  ]);
  eq(opts('POWER............ [OK]'), []);
  eq(opts('We [[START AGAIN]].'), []);
  eq(opts('  [1] DEFENSE   [● WATCHING]'), [{ key: '1', label: 'DEFENSE' }]);
  eq(opts('  Channels used: 4/4.  Toggle [1-4].  [B] BACK'), [{ key: 'B', label: 'BACK' }]);
});

test('retiring a prompt makes older inline options inert and builds labeled choice bar', () => {
  h.ev(`
    clearScreen();
    var l1 = addLine('saTerm-menukey'); l1._saRawText = '  [1] HIERARCHY — the order of things'; l1.textContent = l1._saRawText;
    var l2 = addLine('saTerm-menukey'); l2._saRawText = '  [2] BANK — private holdings & ledger'; l2.textContent = l2._saRawText;
    lastPointerType = 'touch'; // touch screens get the full bar of big buttons
    askInput('SELECT [1-2] >', { mode: 'hub', maxlength: 2 });
  `);
  const bar = h.getEl('saTermBar');
  eq(bar.children.map(c => c.textContent), ['1 \u00b7 HIERARCHY', '2 \u00b7 BANK']);
  const oldBtnCount = h.ev('liveOptButtons.length');
  eq(oldBtnCount, 2, 'two live inline buttons');
  const firstOldBtn = h.ev('liveOptButtons[0]');
  assert(!firstOldBtn.disabled, 'live before answering');

  h.ev(`
    hideInput();
    var l3 = addLine('saTerm-menukey'); l3._saRawText = '  [V] NATIONAL VAULTS'; l3.textContent = l3._saRawText;
    var l4 = addLine('saTerm-menukey'); l4._saRawText = '  [B] BACK'; l4.textContent = l4._saRawText;
    askInput('BANK [V / B] >', { mode: 'bank', maxlength: 2 });
  `);
  assert(firstOldBtn.disabled, 'old hub button is now inert');
  eq(bar.children.map(c => c.textContent), ['V \u00b7 NATIONAL VAULTS', 'B \u00b7 BACK']);

  // Desktop: the menu line itself is the button, so the bar does not repeat it.
  h.ev(`
    hideInput(); lastPointerType = 'mouse';
    var l5 = addLine('saTerm-menukey'); l5._saRawText = '  [V] NATIONAL VAULTS'; l5.textContent = l5._saRawText;
    askInput('BANK [V / B] >', { mode: 'bank', maxlength: 2 });
  `);
  eq(bar.children.map(c => c.textContent), ['B \u00b7 BACK'], 'desktop bar only offers keys with no line to click');
  h.ev('hideInput(); lastPointerType = "";');
});

test('hold mode renders CONTINUE button and amount prompts render 25%, 50%, ALL, and BACK', () => {
  h.ev('clearScreen(); askInput("— PRESS ENTER TO CONTINUE —", { mode: "hold", maxlength: 2 });');
  const bar = h.getEl('saTermBar');
  eq(bar.children.map(c => c.textContent), ['CONTINUE']);

  h.ev(`
    clearScreen();
    ECON.wallet.USD = 200;
    mSel = ECON.markets.find(function(m){ return m.currency === 'USD'; }).id;
    askInput('AMOUNT USD [B=back] > ', { mode: 'marketReinvest', maxlength: 12 });
  `);
  eq(bar.children.map(c => c.textContent), ['25%', '50%', 'ALL', 'B \u00b7 BACK']);
});

test('touch interaction suppresses auto-focus on askInput so mobile keyboard stays closed', () => {
  h.resetFocus();
  h.ev('lastPointerType = "touch"; askInput("BANK [V / M / B] >", { mode: "bank", maxlength: 2 });');
  eq(h.focusCount(), 0, 'no auto-focus on touch');

  h.ev('lastPointerType = "mouse"; askInput("BANK [V / M / B] >", { mode: "bank", maxlength: 2 });');
  eq(h.focusCount(), 1, 'desktop still auto-focuses for typing');
});

console.log(`\n${passed}/${passed} passing`);

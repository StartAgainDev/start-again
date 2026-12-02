// Friction fixes (FRICTION_FIX_V1) for the single-player opening terminal.
//
// Drives the real terminal IIFE from index.html in a Node VM (same mocked
// DOM/clock/storage harness as bunker_integrity.cjs). RUN: node tests/friction_core.cjs

'use strict';

const fs   = require('fs');
const vm   = require('vm');
const path = require('path');

const INDEX = path.resolve(__dirname, '..', 'index.html');
const HTML  = fs.readFileSync(INDEX, 'utf8');

// Locate the terminal IIFE by a unique in-source marker.
function terminalScript() {
  const scripts = [...HTML.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)]
    .map(m => m[1]);
  const found = scripts.find(s => s.includes('var PASSWORD = "START AGAIN"'));
  if (!found) throw new Error('Terminal IIFE not found in index.html');
  // Expose internals for the harness. Replace only the final closer.
  return found.replace(/\}\)\(\);\s*$/, 'window.__audit = { ev: function(s){ return eval(s); } };})();');
}

// Minimal DOM/window/clock harness. Deterministic Math.random for baseline decay.
function makeHarness(storage = {}) {
  let now  = 1_800_000_000_000;
  let seq  = 0;
  const tasks   = new Map();          // id -> {f, at, ms, interval}
  const els     = new Map();
  const winEv   = {};
  const docEv   = {};

  class El {
    constructor(id = '') {
      this.id = id; this.style = {}; this.attrs = {}; this.children = [];
      this._html = ''; this.value = ''; this.className = ''; this.parentNode = null;
      const set = new Set();
      this.classList = {
        add:      (...x) => x.forEach(y => set.add(y)),
        remove:   (...x) => x.forEach(y => set.delete(y)),
        contains: x => set.has(x),
        toggle:   x => (set.has(x) ? set.delete(x) : set.add(x)),
      };
    }
    set innerHTML(s) { this._html = s; this.children = []; }
    get innerHTML() { return this._html; }
    get lastChild()  { return this.children.at(-1) || null; }
    get firstChild() { return this.children[0] || null; }
    appendChild(e)   { this.children.push(e); e.parentNode = this; return e; }
    removeChild(e)   { this.children = this.children.filter(x => x !== e); e.parentNode = null; }
    setAttribute(k, v) { this.attrs[k] = v; }
    getAttribute(k)    { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener() {} removeEventListener() {}
    focus() {} select() {}
    querySelector() { return null; } querySelectorAll() { return []; }
  }
  function get(id) { if (!els.has(id)) els.set(id, new El(id)); return els.get(id); }

  const document = {
    readyState: 'loading',
    visibilityState: 'visible',
    getElementById: get,
    createElement: () => new El(),
    querySelector: () => null,
    body: new El(),
    addEventListener: (e, f) => (docEv[e] ??= []).push(f),
    removeEventListener: () => {},
  };

  class Clock extends Date {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  }

  const context = {
    console,
    document,
    Date: Clock,
    Promise,
    Math: Object.create(Math),
    location: { protocol: 'https:', hostname: 'example.test' },
    localStorage: {
      getItem: k => (k in storage ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: k => { delete storage[k]; },
    },
    setTimeout:  (f, ms = 0) => { const id = ++seq; tasks.set(id, { f, at: now + ms, ms, interval: false }); return id; },
    setInterval: (f, ms)     => { const id = ++seq; tasks.set(id, { f, at: now + ms, ms, interval: true  }); return id; },
    clearTimeout:  id => tasks.delete(id),
    clearInterval: id => tasks.delete(id),
    addEventListener:    (e, f) => (winEv[e] ??= []).push(f),
    removeEventListener: () => {},
  };
  context.window = context;
  context.Math.random = () => 0; // deterministic baseline decay target = AIR

  vm.createContext(context);
  vm.runInContext(terminalScript(), context);
  context.__audit.ev('boot()');   // wire up boot() so DOM elements exist

  return {
    context, storage, tasks, winEv, docEv,
    ev:      s => context.__audit.ev(s),
    now:     () => now,
    setNow:  x => { now = x; },
    advance: ms => { now += ms; },
    fire:    e => (winEv[e]  || []).forEach(f => { try { f(); } catch (_) {} }),
    fireDoc: e => (docEv[e]  || []).forEach(f => { try { f(); } catch (_) {} }),
    get,
  };
}

// ---------- test runner --------------------------------------------------

const results = [];
const _pending = [];
function test(name, fn) {
  const p = Promise.resolve().then(fn).then(
    () => { results.push({ name, ok: true }); console.log(`[PASS] ${name}`); },
    e => { results.push({ name, ok: false, err: e && e.message || String(e) });
           console.log(`[FAIL] ${name}\n       ${e && e.stack || e}`); }
  );
  _pending.push(p);
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) { if (a !== b) throw new Error(`${msg}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }

// ---------- helpers ------------------------------------------------------

async function flushMicro() { for (let i = 0; i < 60; i++) await Promise.resolve(); }
// Run scheduled callbacks in time order until `ms` of fake time has passed.
async function runFor(h, ms) {
  const end = h.now() + ms;
  await flushMicro();
  for (let guard = 0; guard < 20000; guard++) {
    const items = [...h.tasks.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at);
    if (!items.length) break;
    const [id, t] = items[0];
    h.setNow(t.at);
    if (t.interval) t.at += t.ms; else h.tasks.delete(id);
    try { t.f(); } catch (_) {}
    await flushMicro();
  }
  h.setNow(end);
  await flushMicro();
}
function screenText(h) {
  return h.get('saTermScreen').children.map(c => c.textContent || c._html || '').join('\n');
}
function key(k) { return { key: k, preventDefault() {}, stopPropagation() {} }; }
function hidden(h) { return h.get('saTerm').classList.contains('sa-term-hidden'); }

// ---------- tests --------------------------------------------------------

test('password is compared on letters only', () => {
  const h = makeHarness();
  for (const v of ['START AGAIN', 'startagain', 'START AGAIN.', 'start-again', '  Start   Again!  ']) {
    eq(h.ev(`pwLetters(${JSON.stringify(v)}) === pwLetters(PASSWORD)`), true, `"${v}" should match`);
  }
  eq(h.ev('pwLetters("START OVER") === pwLetters(PASSWORD)'), false, 'wrong answer must not match');
});

test('PASSWORD: empty Enter and B/BACK never cost a strike', async () => {
  const h = makeHarness();
  h.ev('termActive=true; fails=0; askPassword();');
  h.ev('onPassword("")');
  eq(h.ev('fails'), 0, 'empty input is ignored');
  eq(h.ev('mode'), 'password', 'still at the password prompt');
  h.ev('onPassword("back")');
  await runFor(h, 5000);
  eq(h.ev('fails'), 0, 'BACK is not a strike');
  eq(h.ev('mode'), 'hub', 'BACK returns to the hub');
  h.ev('askPassword(); onPassword("nope")');
  await runFor(h, 5000);
  eq(h.ev('fails'), 1, 'a real wrong answer is still a strike');
  assert(/\[BRACKETS\]/.test(screenText(h)), 'first miss prints the bracket hint');
  eq(h.ev('promptEl.textContent'), 'PASSWORD ([B] = back) >', 'prompt shows the way back');
});

test('Esc during GOD cold open never starts a stale boot (no doubled log)', async () => {
  const h = makeHarness();
  h.ev('open()');
  await runFor(h, 500);
  h.ev('requestClose(); requestClose();'); // confirmed disconnect
  eq(hidden(h), true, 'terminal closed');
  await runFor(h, 12000);
  assert(!/IDENTIFY OPERATOR/.test(screenText(h)), 'no boot after close');
  // reopen quickly after a close: exactly one boot log
  h.ev('open()'); await runFor(h, 300);
  h.ev('requestClose(); requestClose(); open();');
  await runFor(h, 15000);
  const n = (screenText(h).match(/IDENTIFY OPERATOR/g) || []).length;
  eq(n, 1, 'exactly one boot sequence');
});

test('GOD cold open: keys are swallowed for ~1s, then any key skips it', async () => {
  const h = makeHarness();
  h.ev('open()');
  h.ev('onKey')(key('a'));
  eq(h.ev('godActive'), true, 'a key in the first second does not skip');
  eq(h.ev('skipTyping'), false, 'and does not pre-skip the boot text');
  h.advance(1100);
  h.ev('onKey')(key('a'));
  eq(h.ev('godActive'), false, 'a key after ~1s skips the cold open');
  await runFor(h, 3000);
  assert(/SECRETARIAT MAINFRAME/.test(screenText(h)), 'boot starts after the skip');
});

test('death letter: input ignored for 2s, then only Y acknowledges (Enter never)', () => {
  const h = makeHarness();
  h.ev('termActive=true; input.value="5"; showDeathOverlay();');
  eq(h.ev('input.value'), '', 'pending input is cleared');
  h.ev('deathKey')(key('y'));
  eq(h.ev('deathShowing'), true, 'Y inside the guard window is ignored');
  h.get('saTermDeathAck').onclick({ preventDefault() {} });
  eq(h.ev('deathShowing'), true, 'click inside the guard window is ignored');
  h.advance(2100);
  h.ev('deathKey')(key('Enter'));
  eq(h.ev('deathShowing'), true, 'Enter never acknowledges');
  h.ev('onKey')(key('Escape'));
  eq(h.ev('deathShowing'), true, 'Esc does not close the letter');
  h.ev('deathKey')(key('y'));
  eq(h.ev('deathShowing'), false, 'Y after the guard acknowledges');
});

test('DISCONNECT asks for confirmation only when the run would be lost', async () => {
  const h = makeHarness();
  h.ev('termActive=true; term.classList.remove("sa-term-hidden"); bunkerLive=false; openingApplied=false; clocksArmed=false;');
  h.ev('requestClose()');
  eq(hidden(h), false, 'first press only arms the confirm');
  eq(h.get('saTermDisconnect').textContent, 'CONFIRM DISCONNECT?', 'button asks to confirm');
  await runFor(h, 3500);
  eq(h.get('saTermDisconnect').textContent, '\u25c0 DISCONNECT', 'confirm window expires');
  h.ev('requestClose()'); h.advance(500); h.ev('requestClose()');
  eq(hidden(h), true, 'second press inside the window closes');
  // A persistable run closes at once.
  const h2 = makeHarness();
  h2.ev('termActive=true; term.classList.remove("sa-term-hidden"); openingApplied=true; requestClose();');
  eq(hidden(h2), true, 'a run that is saved on close needs no confirm');
});

test('hunt is paused on the doors screen and resumes on re-entry', async () => {
  const h = makeHarness();
  h.ev('termActive=true; huntResolved=false; huntArmed=false; armHunt();');
  h.advance(10000);
  h.ev('bunkerLive=true; termActive=false; pauseHunt();');
  await runFor(h, 600000);
  eq(h.ev('huntResolved'), false, 'no assassination while paused');
  const before = h.ev('huntRemain()');
  assert(before >= 79 && before <= 80, `budget kept while paused (got ${before})`);
  h.ev('termActive=true; resumeHunt();');
  await runFor(h, 85000);
  eq(h.ev('huntResolved'), true, 'the hunt runs again after re-entry');
});

test('hub shows the threat cue while hunted, and drops it once resolved', async () => {
  const h = makeHarness();
  h.ev('termActive=true; armHunt(); printMenu();');
  await runFor(h, 3000);
  let t = screenText(h);
  assert(/PERIMETER SENSORS TRIPPED/.test(t), 'red cue above the menu');
  assert(/\[6\] BUNKER NETWORK.*INTRUDER ALERT/.test(t), '[6] is flagged');
  assert(h.ev('networkLines().some(function(l){ return /INTRUDERS DETECTED/.test(l.t); })'), 'mesh LOCAL line flagged');
  h.ev('endHuntResolved(); clearScreen(); printMenu();');
  await runFor(h, 3000);
  t = screenText(h);
  assert(!/PERIMETER SENSORS TRIPPED|INTRUDER ALERT/.test(t), 'cue removed after resolution');
});

test('half-way escalation line is appended only at a prompt', async () => {
  const h = makeHarness();
  h.ev('termActive=true; armHunt(); askInput(hubPrompt(), {mode:"hub", maxlength:2});');
  await runFor(h, 46000);
  eq(h.ev('huntWarned'), true, 'escalation fired at ~45s');
  assert(/MOVEMENT ON YOUR LEVEL/.test(screenText(h)), 'escalation line printed');
  eq(h.ev('mode'), 'hub', 'prompt state untouched');
});

test('a fresh run resets saDoorChosen so [5] PROCEED is offered again', () => {
  const h = makeHarness();
  h.ev('window.saDoorChosen="idle"; open();');
  eq(h.ev('!!window.saDoorChosen'), false, 'fresh open clears the door choice');
  h.ev('window.saDoorChosen="single"; deathShowing=true; deathArmAt=0; confirmDeath();');
  eq(h.ev('!!window.saDoorChosen'), false, 'death clears the door choice');
});

// ---------- summary -----------------------------------------------------

(async () => {
  await Promise.all(_pending);
  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passing`);
  if (failed.length) process.exit(1);
})();

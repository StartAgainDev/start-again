// ORDERS_V1 test suite: standing orders, READINESS and automation unlocks.
//
// Rules locked in here (docs/orders-readiness.md):
//   - there is always exactly one current order with a stated reward, and orders never run out
//   - the scripted opening completes through the real actions, each reward paid once
//   - READINESS = 1 + floor(completed / 3); AUTO-COLLECT at 2, AUTO-WIRE at 3, AUTO-INSTALL at 4
//   - no money without real time: repeatable orders complete at most once per bunker day (fuzz)
//   - fuse rewards respect the 48-fuse ledger (salvage bin, then stock, else USD)
//   - never punish: missed days cost nothing, nothing expires
//   - hidden outside a live idle run and under the Single Player freeze
//   - persistence follows the ECON save lifecycle; old saves migrate cleanly
//
// RUN: node tests/orders_v1.cjs
'use strict';

const fs   = require('fs');
const vm   = require('vm');
const path = require('path');

const INDEX = path.resolve(__dirname, '..', 'index.html');
const HTML  = fs.readFileSync(INDEX, 'utf8');

function terminalScript() {
  const scripts = [...HTML.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(m => m[1]);
  const found = scripts.find(s => s.includes('var PASSWORD = "START AGAIN"'));
  if (!found) throw new Error('Terminal IIFE not found');
  return found.replace(/\}\)\(\);\s*$/, 'window.__audit = { ev: function(s){ return eval(s); } };})();');
}

function makeHarness(storage = {}) {
  let now = 1_800_000_000_000;
  let seq = 0;
  const tasks = new Map();
  const els   = new Map();
  const winEv = {}, docEv = {};

  class El {
    constructor(id = '') {
      this.id = id; this.style = {}; this.attrs = {}; this.children = [];
      this._html = ''; this.value = ''; this.className = ''; this.parentNode = null;
      const s = new Set();
      this.classList = {
        add: (...x) => x.forEach(y => s.add(y)),
        remove: (...x) => x.forEach(y => s.delete(y)),
        contains: x => s.has(x),
        toggle: x => (s.has(x) ? s.delete(x) : s.add(x)),
      };
    }
    set innerHTML(s) { this._html = s; this.children = []; }
    get innerHTML() { return this._html; }
    get lastChild()  { return this.children.at(-1) || null; }
    get firstChild() { return this.children[0] || null; }
    appendChild(e) { this.children.push(e); e.parentNode = this; return e; }
    removeChild(e) { this.children = this.children.filter(x => x !== e); e.parentNode = null; }
    setAttribute(k, v) { this.attrs[k] = v; }
    getAttribute(k) { return this.attrs[k] ?? null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener() {} removeEventListener() {}
    focus() {} select() {}
    querySelector() { return null; } querySelectorAll() { return []; }
  }
  function get(id) { if (!els.has(id)) els.set(id, new El(id)); return els.get(id); }

  const document = {
    readyState: 'loading', visibilityState: 'visible',
    getElementById: get, createElement: () => new El(),
    querySelector: () => null, body: new El(),
    addEventListener: (e, f) => (docEv[e] ??= []).push(f),
    removeEventListener: () => {},
  };
  class Clock extends Date {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  }
  const context = {
    console, document, Date: Clock, Promise,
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
  context.Math.random = () => 0;
  vm.createContext(context);
  vm.runInContext(terminalScript(), context);
  context.__audit.ev('boot()');
  return {
    ev: s => context.__audit.ev(s),
    storage, tasks, get,
    now: () => now, advance: ms => { now += ms; },
    fire: e => (winEv[e] || []).forEach(f => { try { f(); } catch(_){} }),
    fireDoc: e => (docEv[e] || []).forEach(f => { try { f(); } catch(_){} }),
  };
}

// ---------- runner -----------------------------------------------------

const results = [];
const _pending = [];
function test(name, fn) {
  _pending.push(
    Promise.resolve().then(fn).then(
      () => { results.push({ name, ok: true }); console.log(`[PASS] ${name}`); },
      e  => { results.push({ name, ok: false, err: e && e.message || String(e) });
              console.log(`[FAIL] ${name}\n       ${e && e.stack || e}`); }
    )
  );
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function eq(a, b, msg) { if (a !== b) throw new Error(`${msg}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }

const near = (a, b, msg, tol = 1e-6) => { if (!(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)))) throw new Error(`${msg}: expected ~${b}, got ${a}`); };
const H = 3600;
const LEDGER_OK = '(function(){var i=ECON.inventory;return i.availableStock+i.heldByPlayer+i.installed+i.destroyed===i.totalSupply && i.availableStock<=ECON_TOTAL_SUPPLY && i.availableStock>=0 && i.destroyed>=0;})()';
const WEALTH = '(function(){var w=0;ECON.markets.forEach(function(m){w+=((ECON.wallet[m.currency]||0)+m.position+(m.pending||0))/ECON.quote(m.id).price;});return w;})()';
function liveRun(h, extra = '') {
  h.ev(`openingApplied = true; termActive = true; bunkerLive = true; ${extra}`);
}

// ---------- API surface --------------------------------------------------

const FUSES = '(function(){var n=0;for(var k in FUSE)n+=FUSE[k].lit;return n+ECON.inventory.heldByPlayer;})()';
const WALLET = 'JSON.stringify(ECON.wallet)';
function fresh(h) { liveRun(h, 'FUSE.defense.lit=3; ECON.syncGrid();'); }

test('API: current, readiness, hubLines, check, autos', () => {
  const h = makeHarness();
  for (const f of ['current', 'readiness', 'hubLines', 'check', 'autos'])
    eq(h.ev(`typeof ORDERS.${f}`), 'function', `ORDERS.${f}`);
  eq(h.ev('ORDERS.readiness()'), 1, 'readiness starts at 1');
  eq(h.ev('JSON.stringify(ORDERS.autos())'), '{"collect":false,"wire":false,"install":false}', 'no autos at start');
});

test('hidden before the run is live and under the Single Player freeze', () => {
  const h = makeHarness();
  eq(h.ev('ORDERS.hubLines().length'), 0, 'no hub lines before the opening');
  eq(h.ev('ORDERS.check().length'), 0, 'check is a no-op before the opening');
  fresh(h);
  assert(h.ev('ORDERS.hubLines().length') >= 2, 'hub lines once live');
  h.ev('bunkerFrozen=true');
  eq(h.ev('ORDERS.hubLines().length'), 0, 'hidden while frozen');
  eq(h.ev('ORDERS.check().length'), 0, 'frozen: nothing completes');
});

test('scripted opening: 8 orders through the real actions, each paid once', () => {
  const h = makeHarness();
  fresh(h);
  eq(h.ev('ORDERS.current().text'), 'Get AIR back to 4/4.', 'order 1');
  eq(h.ev('ORDERS.hubLines()[0].t'), 'ORDER COMPLETE: Get AIR back to 4/4. Reward: 1 fuse (held).', 'celebration line');
  eq(h.ev('ECON.inventory.heldByPlayer'), 1, 'fuse reward is held');
  assert(h.ev(LEDGER_OK), 'ledger after fuse reward');
  eq(h.ev('ORDERS.current().id'), 'invest', 'order 2');
  const usd0 = h.ev('ECON.wallet.USD');
  h.ev('ORDERS.check(); ORDERS.check();');
  eq(h.ev('ECON.wallet.USD'), usd0, 'nothing pays without the action');
  h.ev('ECON.reinvest("USA", 100); ORDERS.check();');
  eq(h.ev('ECON.wallet.USD'), usd0 - 100 + 10, 'invest reward 10 USD');
  const g0 = h.ev('ECON.wallet.GEARS');
  h.ev('ECON.claimWire("USD"); ORDERS.check();');
  eq(h.ev('ECON.wallet.GEARS'), g0 + 2, 'wire reward 2 GEARS');
  eq(h.ev('ORDERS.readiness()'), 2, 'readiness 2 after 3 orders');
  h.ev('ECON.buyFuse("GEARS"); ORDERS.check();');
  eq(h.ev('ORDERS.current().id'), 'install', 'buy completed');
  h.ev('ECON.installFuse("defense"); ORDERS.check();');
  eq(h.ev('ORDERS.current().id'), 'newday', 'install completed');
  h.ev('ECON.collectAll(); ORDERS.check();');
  eq(h.ev('ORDERS.current().id'), 'newday', 'same-day collect does not count');
  assert(h.ev('ORDERS.current().opensOnDay') === 2, 'opens on day 2');
  h.ev(`ECON.accrue(${25 * H}); ECON.collectAll(); ORDERS.check();`);
  eq(h.ev('ORDERS.current().id'), 'day3', 'new-day collect done; DEFENSE 4/4 already, chained');
  eq(h.ev('ORDERS.readiness()'), 3, 'readiness 3 after 7');
  h.ev(`ECON.accrue(${24 * H}); ORDERS.check();`);
  eq(h.ev('ORDERS.state.done'), 8, 'all 8 scripted done');
  eq(h.ev('ORDERS.current().daily'), true, 'then the daily rotation');
  eq(h.ev('ORDERS.current().opensOnDay'), 4, 'first daily order opens the next bunker day');
  eq(h.ev('JSON.stringify(ORDERS.state.earned)'), '{"fuse":1,"USD":50,"GEARS":4}', 'scripted rewards total');
  assert(h.ev(LEDGER_OK), 'ledger coherent');
  const lines = h.ev('ORDERS.hubLines().map(function(l){return l.t;})');
  assert(lines.some(t => t.startsWith('READINESS 3 \u00b7 2/3 to next   NEXT UNLOCK at READINESS 4: AUTO-INSTALL')), 'readiness line: ' + lines.join(' | '));
});

function scriptedDone(h) {
  fresh(h);
  h.ev(`ORDERS.check(); ECON.reinvest("USA",100); ORDERS.check(); ECON.claimWire("USD"); ORDERS.check();
        ECON.buyFuse("GEARS"); ORDERS.check(); ECON.installFuse("defense"); ORDERS.check();
        ECON.accrue(${25 * H}); ECON.collectAll(); ORDERS.check(); ECON.accrue(${24 * H}); ORDERS.check();`);
  eq(h.ev('ORDERS.state.done'), 8, 'scripted done');
}
const FUZZ = n => `(function(){
  var s=777; function rnd(){ s=(s*1103515245+12345)%2147483648; return s/2147483648; }
  var ids=ECON.markets.map(function(m){return m.id;}), sys=["air","water","thermal","defense","power","comms"];
  for(var i=0;i<${n};i++){
    var id=ids[Math.floor(rnd()*ids.length)], m=ECON.marketById(id), k=rnd();
    if(k<0.2) ECON.reinvest(id, (ECON.wallet[m.currency]||0)*rnd());
    else if(k<0.35) ECON.payout(id);
    else if(k<0.5) ECON.collectAll();
    else if(k<0.6) ECON.claimWire(["USD","BTC","GEARS"][Math.floor(rnd()*3)]);
    else if(k<0.7) ECON.buyFuse(id);
    else if(k<0.8) ECON.installFuse(sys[Math.floor(rnd()*6)]);
    else if(k<0.9) saveBunkerState();
    ORDERS.check();
  }
})()`;

test('no money without real time: no order pays without a bunker day passing (fuzz)', () => {
  const h = makeHarness();
  scriptedDone(h);
  h.ev('ECON.claimWire("USD"); ORDERS.check();'); // the wire is its own real-time rule; spend it first
  const done0 = h.ev('ORDERS.state.done');
  const w0 = h.ev(WEALTH), f0 = h.ev(FUSES);
  h.ev(FUZZ(2000));
  eq(h.ev('ORDERS.state.done'), done0, 'no order completed without time');
  const w1 = h.ev(WEALTH), f1 = h.ev(FUSES);
  // Buying converts money into fuses; count both at the price paid. Neither may grow.
  assert(f1 + w1 <= f0 + w0 + 1e-6, `wealth+fuses grew without time: ${f0 + w0} -> ${f1 + w1}`);
});

test('repeatable orders complete at most once per bunker day; orders never run out', () => {
  const h = makeHarness();
  scriptedDone(h);
  let prev = h.ev('ORDERS.state.done');
  for (let day = 0; day < 15; day++) {
    h.ev('ECON.wallet.USD+=50; ECON.reinvest("USA", 50);'); // something invested so a dividend can exist
    h.advance(24 * H * 1000); h.ev(`ECON.accrue(${24 * H});`); // a real day: bunker clock and wall clock
    h.ev(FUZZ(150));
    const d = h.ev('ORDERS.state.done');
    assert(d - prev <= 1, `day ${day}: ${d - prev} orders in one day`);
    assert(h.ev('typeof ORDERS.current().text') === 'string' && h.ev('ORDERS.current().reward').length > 0, 'always a current order');
    prev = d;
  }
  assert(prev >= 8 + 10, `daily orders keep completing (done ${prev})`);
  h.ev('ORDERS.state.step=5000; ORDERS.state.cur=null;');
  assert(h.ev('ORDERS.current().text').length > 0, 'order 5001 still exists');
});

test('fuse reward: salvage bin first, then stock, else USD; ledger holds', () => {
  const h = makeHarness();
  fresh(h);
  // grid shows 23 lit (defense 3/4) -> syncGrid booked 1 destroyed
  const d0 = h.ev('ECON.inventory.destroyed');
  assert(d0 >= 1, 'a blown fuse is in the bin');
  h.ev('ORDERS._grant({fuse:1})');
  eq(h.ev('ECON.inventory.destroyed'), d0 - 1, 'taken from the salvage bin');
  h.ev('ECON.inventory.availableStock=24; ECON.inventory.destroyed=0; ECON.inventory.totalSupply=ECON.inventory.availableStock+ECON.inventory.heldByPlayer+ECON.inventory.installed;');
  h.ev('ORDERS._grant({fuse:1})');
  eq(h.ev('ECON.inventory.availableStock'), 23, 'then from vendor stock');
  assert(h.ev(LEDGER_OK), 'ledger');
  h.ev('ECON.inventory.heldByPlayer+=ECON.inventory.availableStock; ECON.inventory.availableStock=0;');
  const usd = h.ev('ECON.wallet.USD'), held = h.ev('ECON.inventory.heldByPlayer');
  const txt = h.ev('ORDERS._grant({fuse:1})');
  eq(h.ev('ECON.inventory.heldByPlayer'), held, 'no fuse created');
  eq(h.ev('ECON.wallet.USD'), usd + h.ev('ORDERS_FUSE_CASH'), 'paid in USD instead');
  assert(/USD/.test(txt), 'reward text says USD');
  assert(h.ev(LEDGER_OK), 'ledger');
});

function savedAt(level, extra) {
  const store = {};
  const h = makeHarness(store);
  fresh(h);
  h.ev(`FUSE.defense.lit=4; ECON.syncGrid(); ECON.reinvest("USA", 400);
        ORDERS.state.done=${(level - 1) * 3}; ORDERS.state.step=8; ORDERS.state.lastDailyDay=99; ORDERS.state.cur=null;
        ECON.daily.wireTs=Date.now(); ${extra || ''} saveBunkerState();`);
  // Each harness boots at the same instant: age the save by one day instead.
  const b = JSON.parse(store.SA_BUNKER_STATE_V1); b.ts -= 24 * H * 1000; store.SA_BUNKER_STATE_V1 = JSON.stringify(b);
  const e = JSON.parse(store.SA_ECON_STATE_V1); e.daily.wireTs -= 24 * H * 1000; store.SA_ECON_STATE_V1 = JSON.stringify(e);
  return store;
}

test('readiness 1: nothing automated on return', () => {
  const store = savedAt(1);
  const h = makeHarness(store);
  h.ev('restoreBunkerRun()');
  assert(h.ev('ECON.pendingDividend("USA")') > 0, 'dividend still waiting');
  eq(h.ev('ORDERS._auto.length'), 0, 'no auto lines');
});

test('readiness 2: AUTO-COLLECT banks waiting dividends on return', () => {
  const store = savedAt(2);
  const h = makeHarness(store);
  const usd = JSON.parse(store.SA_ECON_STATE_V1).wallet.USD;
  h.ev('restoreBunkerRun()');
  eq(h.ev('ECON.pendingDividend("USA")'), 0, 'collected');
  near(h.ev('ECON.wallet.USD'), usd + 400 * h.ev('ECON_DAILY_RATE'), 'one day of dividend, capped');
  const lines = h.ev('ORDERS.reportLines().map(function(l){return l.t;})');
  eq(lines[0], 'AUTO-COLLECT: +48 USD', 'report line');
  assert(lines.at(-1).startsWith('ORDER: '), 'current order follows');
  eq(h.ev('ECON.wireReady()'), true, 'wire left alone at readiness 2');
});

test('readiness 3: AUTO-WIRE claims the wire in the last currency used', () => {
  const store = savedAt(3, 'ORDERS.state.wireCur="GEARS";');
  const h = makeHarness(store);
  const g = JSON.parse(store.SA_ECON_STATE_V1).wallet.GEARS;
  h.ev('restoreBunkerRun()');
  eq(h.ev('ECON.wireReady()'), false, 'wire claimed');
  eq(h.ev('ECON.wallet.GEARS'), g + 20, 'GEARS stipend');
  assert(h.ev('ORDERS._auto').includes('AUTO-WIRE: +20 GEARS'), 'auto line');
});

test('readiness 4: AUTO-INSTALL seats held fuses into the weakest system', () => {
  const store = savedAt(4, 'FUSE.water.lit=2; FUSE.air.lit=3; ECON.syncGrid(); ECON.inventory.heldByPlayer+=1; ECON.inventory.destroyed-=1; reconcileAll();');
  const h = makeHarness(store);
  h.ev('BASELINE_SECS=0;'); // keep the absence from blowing anything
  h.ev('restoreBunkerRun()');
  eq(h.ev('FUSE.water.lit'), 3, 'weakest (WATER 2/4) got the fuse');
  eq(h.ev('ECON.inventory.heldByPlayer'), 0, 'held fuse used');
  assert(h.ev(LEDGER_OK), 'ledger');
  assert(h.ev('ORDERS._auto').some(t => t.startsWith('AUTO-INSTALL: 1 fuse seated')), 'auto line');
});

test('never punish: missed days cost nothing and nothing expires', () => {
  const h = makeHarness();
  scriptedDone(h);
  const cur = h.ev('ORDERS.current().id'), done = h.ev('ORDERS.state.done'), w = h.ev(WALLET);
  h.ev(`ECON.accrue(${10 * 24 * H});`);
  eq(h.ev('ORDERS.state.done'), done, 'no penalty');
  eq(h.ev('ORDERS.current().id'), cur, 'same order still waiting');
  eq(h.ev(WALLET), w, 'wallet untouched');
  assert(!/streak/i.test(h.ev('JSON.stringify(ORDERS.state)')), 'no streak state');
});

test('persistence: own key, saved with the run, cleared with it, round-trips', () => {
  const store = {};
  const h = makeHarness(store);
  scriptedDone(h);
  h.ev('saveBunkerState()');
  const saved = JSON.parse(store.SA_ORDERS_STATE_V1);
  eq(saved.done, 8, 'saved under SA_ORDERS_STATE_V1');
  const h2 = makeHarness(store);
  h2.ev('restoreBunkerRun()');
  eq(h2.ev('ORDERS.state.done'), 8, 'restored');
  eq(h2.ev('ORDERS.current().id'), h.ev('ORDERS.current().id'), 'same current order');
  h2.ev('clearBunkerSave()');
  assert(!('SA_ORDERS_STATE_V1' in store), 'cleared with the run');
  eq(h2.ev('ORDERS.state.done'), 0, 'reset');
});

test('old save without orders: skips what it already did, pays nothing for it', () => {
  const store = {};
  const h = makeHarness(store);
  fresh(h);
  h.ev('ECON.reinvest("USA",100); ECON.claimWire("USD"); ORDERS.enabled=false; saveBunkerState();');
  delete store.SA_ORDERS_STATE_V1;
  const wallet = JSON.parse(store.SA_ECON_STATE_V1).wallet;
  const h2 = makeHarness(store);
  h2.ev('restoreBunkerRun()');
  eq(h2.ev('ORDERS.state.done'), 3, 'AIR, invest, wire skipped');
  eq(h2.ev('ORDERS.current().id'), 'buy', 'carries on at buy');
  eq(h2.ev('ECON.wallet.USD'), wallet.USD, 'no reward for skipped orders');
  eq(h2.ev('ORDERS.readiness()'), 2, 'skips count toward readiness');
  const h3 = makeHarness({ SA_ORDERS_STATE_V1: '{"v":7}' });
  eq(h3.ev('ORDERS._restore({v:7}); ORDERS.state.done'), 0, 'unknown version -> order 1');
});

test('hub: order + readiness directly under the header, and [O] only when live', () => {
  const h = makeHarness();
  eq(h.ev('hubMenuLines().some(function(l){return /^ORDER: /.test(l.t);})'), false, 'no order line before live');
  fresh(h);
  h.ev('ORDERS.check(); ORDERS.takeFlash();');
  const lines = h.ev('hubMenuLines().map(function(l){return l.t;})');
  assert(lines[4].startsWith('ORDER: Invest money in any market'), 'order line at index 4: ' + lines[4]);
  eq(lines[5], 'READINESS 1 \u00b7 1/3 to next   NEXT UNLOCK at READINESS 2: AUTO-COLLECT', 'readiness line');
  eq(h.ev('hubPrompt()').includes('O'), true, 'prompt lists O');
});

test('ORDERS block has no nation-game identifiers', () => {
  const src = HTML.match(/ORDERS_V1_START[\s\S]*?ORDERS_V1_END/)[0];
  for (const bad of ['RING_ECON', 'TERRITORIES', 'biome', 'chip', 'district', '__reportBattleResult', 'World Ring'])
    assert(!src.includes(bad), 'forbidden identifier ' + bad);
});

// ---------- summary -----------------------------------------------------

(async () => {
  await Promise.all(_pending);
  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passing`);
  if (failed.length) process.exit(1);
})();

// IDLE_DAILY_V1 test suite: the daily loop in the bunker economy.
//
// Rules locked in here (docs/idle-daily-loop.md):
//   - no instant profit: REINVEST then PAYOUT is zero-sum at any speed
//   - each market accrues position x ECON_DAILY_RATE per 24h of wall-clock time into a
//     pending bucket, capped at one day; live and offline accrual are identical; a frozen
//     bunker (Single Player) accrues nothing
//   - salvage: one blown fuse back to vendor stock per day, never from nothing, never
//     above ECON_TOTAL_SUPPLY; ledger v2 books every grid fuse
//   - daily wire: once per rolling 20h, fixed BTC / USD / GEARS stipend
//   - per-currency fuse base price with shared +8% growth
//   - every new field persists, and an old v:1 save loads with sane defaults
// Numbers asserted are read from the constants, so retuning the knobs does not break
// the suite; only the rules are locked.
//
// RUN: node tests/idle_daily_v1.cjs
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

test('every contract name exists on ECON', () => {
  const h = makeHarness();
  for (const f of ['accrue', 'pendingDividend', 'pendingTotals', 'hasDividend', 'dividendFill', 'dailyYield',
    'collect', 'collectAll', 'reinvest', 'payout', 'quote', 'buyFuse', 'installFuse',
    'wireReady', 'wireEtaSecs', 'wireAmount', 'claimWire', 'daysSurvived', 'restockEtaSecs']) {
    eq(h.ev(`typeof ECON.${f}`), 'function', `ECON.${f}`);
  }
});

// ---------- (c) no money without real time ---------------------------------

test('REINVEST then PAYOUT is zero-sum at any speed (no instant profit)', () => {
  const h = makeHarness();
  const r = h.ev(`(function(){
    var start = ECON.wallet.USD, i;
    for(i=0;i<50;i++){ ECON.reinvest("USA", ECON.wallet.USD); ECON.payout("USA"); }
    for(i=0;i<50;i++){ ECON.reinvest("USA", 7); ECON.reinvest("USA", 3); }
    ECON.payout("USA");
    return [start, ECON.wallet.USD];
  })()`);
  eq(r[1], r[0], 'USD after 50 R/P cycles and split reinvests');
});

test('no sequence of market inputs creates wealth without time passing (fuzz)', () => {
  const h = makeHarness();
  const out = h.ev(`(function(){
    var s=12345; function rnd(){ s=(s*1103515245+12345)%2147483648; return s/2147483648; }
    var before=${WEALTH}, ids=ECON.markets.map(function(m){return m.id;});
    for(var i=0;i<2000;i++){
      var id=ids[Math.floor(rnd()*ids.length)], m=ECON.marketById(id), k=rnd();
      if(k<0.35) ECON.reinvest(id, (ECON.wallet[m.currency]||0)*rnd());
      else if(k<0.6) ECON.payout(id);
      else if(k<0.8) ECON.collect(id);
      else ECON.collectAll();
    }
    return [before, ${WEALTH}];
  })()`);
  near(out[1], out[0], 'wealth (in fuses) unchanged without time');
});

// ---------- daily dividend ----------------------------------------------

test('dividend accrues with time and caps at one day', () => {
  const h = makeHarness();
  h.ev('ECON.wallet.USD = 1000; ECON.reinvest("USA", 1000);');
  const day = h.ev('ECON.dailyYield("USA")');
  near(day, h.ev('1000*ECON_DAILY_RATE'), 'dailyYield = position x rate');
  eq(h.ev('ECON.hasDividend()'), false, 'nothing pending at t=0');
  h.ev(`ECON.accrue(${12 * H})`);
  near(h.ev('ECON.pendingDividend("USA")'), day / 2, 'half a day pays half');
  near(h.ev('ECON.dividendFill("USA")'), 0.5, 'bucket half full');
  eq(h.ev('ECON.hasDividend()'), true, 'hasDividend once something is pending');
  h.ev(`ECON.accrue(${60 * H})`);
  near(h.ev('ECON.pendingDividend("USA")'), day, 'capped at one day');
  near(h.ev('ECON.dividendFill("USA")'), 1, 'bucket full');
  eq(h.ev('ECON.marketById("USA").position'), 1000, 'principal untouched by accrual');
});

test('accrual runs through advanceBy (the bunker wall clock)', () => {
  const h = makeHarness();
  liveRun(h, 'ECON.wallet.USD = 500; ECON.reinvest("USA", 500);');
  h.ev(`advanceBy(${6 * H}, true)`);
  near(h.ev('ECON.pendingDividend("USA")'), h.ev(`500*ECON_DAILY_RATE*6/24`), '6h via advanceBy');
});

test('offline accrual equals live accrual', () => {
  const store = {};
  const a = makeHarness(store);
  liveRun(a, 'ECON.wallet.USD = 400; ECON.reinvest("USA", 400); ECON.wallet.BTC = 50; ECON.reinvest("ELSALVADOR", 50); saveBunkerState();');
  // live: 600 ticks of 36s = 6h
  for (let i = 0; i < 600; i++) { a.advance(36000); a.ev('advanceBy(36, true)'); }
  const live = a.ev('JSON.stringify([ECON.pendingDividend("USA"), ECON.pendingDividend("ELSALVADOR")])');
  // offline: same save, reload 6h later
  const b = makeHarness(store);
  b.advance(6 * H * 1000);
  const res = b.ev('JSON.stringify(restoreBunkerRun())');
  assert(res && !JSON.parse(res).died, 'offline resume must survive');
  const off = JSON.parse(b.ev('JSON.stringify([ECON.pendingDividend("USA"), ECON.pendingDividend("ELSALVADOR")])'));
  const lv = JSON.parse(live);
  near(off[0], lv[0], 'USD pending offline vs live');
  near(off[1], lv[1], 'BTC pending offline vs live');
});

test('a frozen bunker (Single Player) accrues nothing and survives no days', () => {
  const store = {};
  const a = makeHarness(store);
  liveRun(a, 'armClocks(); ECON.wallet.USD = 500; ECON.reinvest("USA", 500);');
  eq(a.ev('freezeBunker()'), true, 'freeze succeeds');
  a.advance(48 * H * 1000); a.ev('clockStep()');
  eq(a.ev('ECON.pendingDividend("USA")'), 0, 'no live accrual while frozen');
  const b = makeHarness(store);
  b.advance(72 * H * 1000);
  const res = JSON.parse(b.ev('JSON.stringify(restoreBunkerRun())'));
  eq(res.frozen, true, 'resume reports frozen');
  eq(b.ev('ECON.pendingDividend("USA")'), 0, 'no offline accrual for frozen time');
  eq(b.ev('ECON.daysSurvived()'), 0, 'frozen time does not count as survived');
});

test('collect and collectAll pay pending into the wallet in the market currency', () => {
  const h = makeHarness();
  h.ev('ECON.reinvest("USA", 500); ECON.reinvest("SAUDI", 200); ECON.reinvest("ELSALVADOR", 50);');
  h.ev(`ECON.accrue(${24 * H})`);
  const totals = JSON.parse(h.ev('JSON.stringify(ECON.pendingTotals())'));
  eq(Object.keys(totals).sort().join(','), 'BTC,USD,XRP', 'pendingTotals lists only currencies with pending');
  const usd0 = h.ev('ECON.wallet.USD');
  const paid = h.ev('ECON.collect("USA")');
  near(paid, h.ev('500*ECON_DAILY_RATE'), 'collect pays one day');
  near(h.ev('ECON.wallet.USD'), usd0 + paid, 'collect credits USD');
  eq(h.ev('ECON.collect("USA")'), 0, 'second collect pays 0');
  const all = JSON.parse(h.ev('JSON.stringify(ECON.collectAll())'));
  near(all.XRP, h.ev('200*ECON_DAILY_RATE'), 'collectAll XRP');
  near(all.BTC, h.ev('50*ECON_DAILY_RATE'), 'collectAll BTC');
  eq('USD' in all, false, 'already-collected currency absent');
  eq(h.ev('ECON.hasDividend()'), false, 'nothing pending afterwards');
});

test('PAYOUT returns principal plus pending dividend', () => {
  const h = makeHarness();
  h.ev(`ECON.wallet.USD = 0; ECON.wallet.USD = 1000; ECON.reinvest("USA", 1000); ECON.accrue(${24 * H});`);
  near(h.ev('ECON.payout("USA")'), h.ev('1000*(1+ECON_DAILY_RATE)'), 'principal + one day');
  eq(h.ev('ECON.pendingDividend("USA")'), 0, 'bucket emptied by payout');
});

// ---------- salvage restock + ledger v2 ----------------------------------

test('ledger v2 books every grid fuse, including the opening assault', () => {
  const h = makeHarness();
  eq(h.ev(LEDGER_OK), true, 'fresh ledger balances');
  eq(h.ev('ECON.inventory.installed'), 24, 'grid fuses booked as installed');
  h.ev('termActive=true; bunkerLive=true; huntResolved=true; fusePanel();'); // real opening assault (direct decrements)
  h.ev('ECON.syncGrid()');
  eq(h.ev('ECON.inventory.destroyed'), 5, 'assault: 4 AIR + 1 DEFENSE booked as destroyed');
  eq(h.ev('ECON.inventory.installed'), 19, 'grid 19 lit');
  eq(h.ev(LEDGER_OK), true, 'ledger balances after assault');
  h.ev('FUSE.comms.lit--; FUSE.air.lit++; reconcileAll(); ECON.syncGrid();');
  eq(h.ev('ECON.inventory.destroyed'), 5, 'a MOVE books nothing');
});

test('salvage returns one blown fuse per day, never from nothing, never above the cap', () => {
  const h = makeHarness();
  h.ev('BASELINE_SECS = 0;'); // isolate the salvage rule from baseline decay
  liveRun(h, 'ECON.wallet.USD = 10000;');
  eq(h.ev('ECON.restockEtaSecs()'), -1, 'nothing waiting at start');
  h.ev('ECON.buyFuse("USA"); ECON.buyFuse("USA"); ECON.buyFuse("USA");');
  eq(h.ev('ECON.inventory.availableStock'), 21, 'stock after 3 buys');
  h.ev(`advanceBy(${72 * H}, true)`);
  eq(h.ev('ECON.inventory.availableStock'), 21, 'no blown fuse -> no restock (nothing from nothing)');
  h.ev('FUSE.thermal.lit -= 2; reconcileAll(); ECON.onFuseBlown();');
  eq(h.ev('ECON.inventory.destroyed'), 2, 'two blown fuses wait for salvage');
  eq(h.ev('ECON.restockEtaSecs()'), 24 * H, 'eta is a full day');
  h.ev(`advanceBy(${10 * H}, true)`);
  eq(h.ev('ECON.restockEtaSecs()'), 14 * H, 'eta counts down');
  h.ev(`advanceBy(${14 * H}, true)`);
  eq(h.ev('ECON.inventory.availableStock'), 22, 'one fuse refurbished after a day');
  eq(h.ev(LEDGER_OK), true, 'ledger balances');
  h.ev(`ECON.accrue(${200 * H})`); // direct: a long advanceBy would kill the degraded test bunker
  eq(h.ev('ECON.inventory.availableStock'), 23, 'only blown fuses come back');
  eq(h.ev('ECON.inventory.destroyed'), 0, 'salvage bin empty');
  h.ev(`FUSE.water.lit -= 3; reconcileAll(); ECON.onFuseBlown(); ECON.accrue(${200 * H});`);
  eq(h.ev('ECON.inventory.availableStock'), 24, 'stock never exceeds ECON_TOTAL_SUPPLY');
  eq(h.ev('ECON.inventory.destroyed'), 2, 'surplus stays in the salvage bin');
  eq(h.ev('ECON.restockEtaSecs()'), -1, 'vendor full -> nothing waiting');
  eq(h.ev(LEDGER_OK), true, 'ledger balances at the cap');
});

test('install keeps the ledger coherent', () => {
  const h = makeHarness();
  h.ev('FUSE.air.lit = 2; reconcileAll(); ECON.syncGrid(); ECON.buyFuse("USA"); ECON.installFuse("air");');
  eq(h.ev('FUSE.air.lit'), 3, 'installed into AIR');
  eq(h.ev('ECON.inventory.installed'), 23, 'installed tracks the grid');
  eq(h.ev(LEDGER_OK), true, 'ledger balances');
});

// ---------- daily wire --------------------------------------------------

test('daily wire: ready, claim, 20h rolling timer, supported currencies only', () => {
  const h = makeHarness();
  eq(h.ev('ECON.wireReady()'), true, 'ready on a fresh run');
  eq(h.ev('ECON.wireEtaSecs()'), 0, 'eta 0 when ready');
  eq(h.ev('ECON.wireAmount("XRP")'), 0, 'XRP unsupported');
  eq(h.ev('ECON.claimWire("ETH")'), 0, 'unsupported claim pays 0');
  eq(h.ev('ECON.wireReady()'), true, 'unsupported claim does not start the timer');
  const usd0 = h.ev('ECON.wallet.USD');
  const amt = h.ev('ECON.claimWire("USD")');
  eq(amt, h.ev('ECON.wireAmount("USD")'), 'USD stipend paid');
  assert(amt > 0, 'stipend positive');
  eq(h.ev('ECON.wallet.USD'), usd0 + amt, 'wallet credited');
  eq(h.ev('ECON.wireReady()'), false, 'not ready after a claim');
  eq(h.ev('ECON.claimWire("BTC")'), 0, 'one wire per window, any currency');
  eq(h.ev('ECON.wireEtaSecs()'), 20 * H, 'eta 20h');
  h.advance(19 * H * 1000);
  eq(h.ev('ECON.wireReady()'), false, 'not ready at 19h');
  eq(h.ev('ECON.wireEtaSecs()'), 1 * H, 'eta 1h');
  h.advance(1 * H * 1000);
  eq(h.ev('ECON.wireReady()'), true, 'ready at 20h');
  assert(h.ev('ECON.claimWire("GEARS")') > 0, 'GEARS stipend after the window');
});

// ---------- per-currency price -------------------------------------------

test('fuse price is per currency with shared +8% growth', () => {
  const h = makeHarness();
  const base = { USA: 100, SAUDI: 100, ELSALVADOR: 10, INDIA: 1, GEARS: 20 };
  for (const [id, p] of Object.entries(base)) eq(h.ev(`ECON.quote("${id}").price`), p, `${id} base price`);
  eq(h.ev('ECON.buyFuse("ELSALVADOR")'), true, 'starter BTC can buy a fuse');
  eq(h.ev('ECON.buyFuse("INDIA")'), true, 'starter ETH can buy a fuse');
  eq(h.ev('ECON.buyFuse("GEARS")'), true, 'starter GEARS can buy a fuse');
  near(h.ev('ECON.quote("USA").price'), Math.round(100 * 1.08 ** 3 * 100) / 100, 'growth is shared across vendors');
});

// ---------- days survived ------------------------------------------------

test('daysSurvived counts whole wall-clock days billed to the bunker', () => {
  const h = makeHarness();
  liveRun(h);
  eq(h.ev('ECON.daysSurvived()'), 0, 'day 0');
  h.ev(`advanceBy(${23 * H}, true)`);
  eq(h.ev('ECON.daysSurvived()'), 0, 'still day 0 at 23h');
  h.ev(`advanceBy(${27 * H}, true)`);
  eq(h.ev('ECON.daysSurvived()'), 2, 'two whole days at 50h');
});

// ---------- persistence ---------------------------------------------------

test('every new field round-trips through save and restore', () => {
  const store = {};
  const a = makeHarness(store);
  liveRun(a, `ECON.wallet.USD = 1000; ECON.reinvest("USA", 600); FUSE.air.lit = 3; reconcileAll(); ECON.syncGrid();
    ECON.accrue(${30 * H}); ECON.claimWire("USD"); saveBunkerState();`);
  const snap = a.ev('JSON.stringify({p:ECON.pendingDividend("USA"), d:ECON.daily, inv:ECON.inventory})');
  const b = makeHarness(store);
  b.ev('restoreBunkerRun()');
  const got = JSON.parse(b.ev('JSON.stringify({p:ECON.pendingDividend("USA"), d:ECON.daily, inv:ECON.inventory})'));
  const want = JSON.parse(snap);
  near(got.p, want.p, 'pending');
  eq(JSON.stringify(got.d), JSON.stringify(want.d), 'daily clocks');
  eq(JSON.stringify(got.inv), JSON.stringify(want.inv), 'ledger');
  eq(b.ev('ECON.wireReady()'), false, 'wire timer survives reload');
});

test('an old v:1 save (ledger v1, no daily fields) loads with sane defaults', () => {
  const store = {};
  const a = makeHarness(store);
  liveRun(a, 'FUSE.air.lit = 2; FUSE.defense.lit = 3; reconcileAll(); saveBunkerState();');
  store.SA_ECON_STATE_V1 = JSON.stringify({
    v: 1,
    wallet: { BTC: 5, XRP: 40, USD: 70, ETH: 0, GEARS: 0, __starterGrant: true },
    markets: [{ id: 'USA', position: 300 }],
    vaults: [{ id: 'USA', claimed: true }],
    inv: { totalSupply: 24, availableStock: 20, installed: 3, heldByPlayer: 1, destroyed: 0, purchaseCount: 4 },
  });
  const b = makeHarness(store);
  b.ev('restoreBunkerRun()');
  const inv = JSON.parse(b.ev('JSON.stringify(ECON.inventory)'));
  eq(inv.ledger, 2, 'migrated to ledger v2');
  eq(inv.availableStock, 20, 'stock kept');
  eq(inv.heldByPlayer, 1, 'held kept');
  eq(inv.purchaseCount, 4, 'price curve kept');
  eq(inv.installed, 21, 'installed = saved grid');
  eq(b.ev(LEDGER_OK), true, 'migrated ledger balances');
  eq(b.ev('ECON.pendingDividend("USA")'), 0, 'pending defaults to 0');
  eq(b.ev('ECON.marketById("USA").position'), 300, 'position kept');
  eq(b.ev('ECON.wireReady()'), true, 'wire defaults to ready');
  eq(b.ev('ECON.daysSurvived()'), 0, 'days default to 0');
});

// ---------- summary -----------------------------------------------------

(async () => {
  await Promise.all(_pending);
  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passing`);
  if (failed.length) process.exit(1);
})();

// Start Again Outpost cloud saves. Cloudflare Worker + KV (binding: SAVES).
// No accounts, no personal data. A save is stored under a random recovery code the server generates.
//   POST /v1/new            {s}  -> {code}        create a save, return its recovery code
//   PUT  /v1/save/:code     {s}  -> {ok, t}       update an existing save (unknown codes are rejected)
//   GET  /v1/save/:code          -> {s, t}        fetch the latest save
// Daily snapshots are kept for 8 days under <code>:<YYYY-MM-DD> as a server-side safety net.
const ALPHA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
const MAX_BYTES = 256 * 1024;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function newCode() {
  const b = new Uint8Array(16); crypto.getRandomValues(b);
  let s = ""; for (let i = 0; i < 16; i++) s += ALPHA[b[i] % ALPHA.length];
  return s.match(/.{4}/g).join("-"); // ~79 bits
}
const norm = (c) => (c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/(.{4})(?=.)/g, "$1-");
const valid = (c) => /^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/.test(c);
const day = () => new Date().toISOString().slice(0, 10);

async function readBody(req) {
  const txt = await req.text();
  if (txt.length > MAX_BYTES) throw new Error("too big");
  const o = JSON.parse(txt);
  if (!o || typeof o.s !== "object" || !Array.isArray(o.s.people)) throw new Error("not a save");
  return o.s;
}
async function store(env, code, s) {
  const t = Date.now(), rec = JSON.stringify({ t, s });
  await env.SAVES.put(code, rec);
  await env.SAVES.put(code + ":" + day(), rec, { expirationTtl: 8 * 86400 });
  return t;
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const url = new URL(req.url), p = url.pathname.replace(/\/+$/, "");
    try {
      if (req.method === "POST" && p === "/v1/new") {
        const s = await readBody(req);
        let code = newCode(); while (await env.SAVES.get(code)) code = newCode();
        await store(env, code, s);
        return json({ code });
      }
      const m = p.match(/^\/v1\/save\/([^/]+)$/);
      if (m) {
        const code = norm(decodeURIComponent(m[1]));
        if (!valid(code)) return json({ error: "bad code" }, 400);
        if (req.method === "GET") {
          const rec = await env.SAVES.get(code);
          if (!rec) return json({ error: "not found" }, 404);
          return new Response(rec, { headers: { ...CORS, "Content-Type": "application/json" } });
        }
        if (req.method === "PUT") {
          if (!(await env.SAVES.get(code))) return json({ error: "not found" }, 404);
          const s = await readBody(req);
          return json({ ok: true, t: await store(env, code, s) });
        }
      }
      if (p === "" || p === "/v1") return json({ ok: true, service: "start-again-saves" });
      return json({ error: "not found" }, 404);
    } catch (e) {
      return json({ error: String(e.message || e) }, 400);
    }
  },
};

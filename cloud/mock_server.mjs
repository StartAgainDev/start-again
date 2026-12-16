// Local test server: runs worker.js with an in-memory KV, so the game can be tested without Cloudflare.
import http from "node:http";
import worker from "./worker.js";
const mem = new Map();
const env = { SAVES: { get: async (k) => mem.get(k) ?? null, put: async (k, v) => { mem.set(k, v); } } };
http.createServer(async (req, res) => {
  let body = ""; req.on("data", (c) => (body += c)); await new Promise((r) => req.on("end", r));
  const r = await worker.fetch(new Request("http://localhost" + req.url, { method: req.method, headers: req.headers, body: ["GET", "HEAD", "OPTIONS"].includes(req.method) ? undefined : body }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text());
}).listen(8788, () => console.log("mock save server on 8788"));

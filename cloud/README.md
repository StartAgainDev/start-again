# Outpost cloud saves

Recovery-code cloud saves for the Outpost. There are no accounts and no personal data: each save is stored under a random 16-character code the server generates.

## Deploy (Cloudflare, free plan)
1. `npm i -g wrangler`, then run `wrangler login`. You can also set `CLOUDFLARE_API_TOKEN` with Workers Scripts and Workers KV edit rights.
2. `wrangler kv namespace create SAVES`, then put the id it returns into `wrangler.toml`.
3. `wrangler deploy`. It prints the URL, e.g. `https://start-again-saves.<account>.workers.dev`.
4. Set `CLOUD_URL` in the Outpost module (`outpost_v2.html`) to that URL, re-inject, and rebuild the itch zip.

## Local test
Run `node mock_server.mjs` (port 8788), then open the game with `?cloud=http://localhost:8788`.

## API
- `POST /v1/new {s}` returns `{code}`
- `PUT /v1/save/:code {s}` returns `{ok,t}`. Unknown codes are rejected.
- `GET /v1/save/:code` returns `{s,t}`
- Each save keeps 8 days of daily server snapshots (`<code>:<date>`) as a safety net.

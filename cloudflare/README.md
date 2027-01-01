# Folonomy on Cloudflare

Live at https://folonomy.pages.dev. The website is on Pages (`pages/`); the rooms run in one Durable Object (`rooms/`), with the same code as the Node server (`server/core.js`).

Publish from the repo root, with Wrangler signed in:

    (cd client && npm run build)
    (cd cloudflare/rooms && npx wrangler deploy)
    (cd cloudflare/pages && npx wrangler pages deploy --branch main)
    node scripts/cloudflare-check.mjs https://folonomy.pages.dev

Publish `rooms` only when `server/` or `shared/` changed. Games are saved, so players reconnect to the same game.

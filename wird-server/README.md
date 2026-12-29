# The wird reminder server

A small Cloudflare Worker with a D1 database, on the free plan. Every minute it wakes the devices whose reminder is due. The push is
empty: `sw.js` in the app writes the words, on the device. The rest of the app works without this server.

Kept for each device: push address, time, time zone, next reminder, day of last use. Deleted when the reader turns the reminder off,
when the push service says the device is gone, or after 180 days without opening the app.

It also keeps the number of visits shown on the closed mushaf (`js/visits.js`): one total, nothing about who visited. The app adds at most
one a day for each device. `GET /visits` shows it. The total was started from the people who had already reacted to the announcements of the app.

On the free plan about 45 reminders go out each minute; more than that at the same time arrive in the following minutes, oldest first.

## Files

- `worker.js` the server, no packages
- `schema.sql` the tables
- `wrangler.jsonc` settings; the account and database ids are not secrets
- `key.mjs` makes the signing key in `~/.config/quran3d-wird/key.json`, outside this repository, and prints its public half for `js/reminder.js`
- `dev.mjs` the same server on this computer, started by `node dev-server.mjs` when the key exists

## Publish

    cd wird-server
    npx wrangler login
    npx wrangler d1 create wird                              # put its id in wrangler.jsonc
    npx wrangler d1 execute wird --remote --file schema.sql
    npx wrangler deploy
    npx wrangler secret put VAPID_KEY < ~/.config/quran3d-wird/key.json

For your own copy: make your own key, and change `account_id`, `SITE` and `ORIGIN` here, the address in `js/reminder.js` and `js/visits.js`, and `connect-src` in `index.html`.
Losing the key means every reader has to turn the reminder on again, so keep a copy of it somewhere safe.

# Upload link API

Keeps links, rules and results for the checked upload link. It never receives a file: the sender's
browser gets an address from Google and sends the file there.

The checks run in the sender's browser, so someone technical could skip them. Treat a file that arrives
as checked for mistakes, not as proven safe.

## Try it here, without any account

1. `pnpm --filter @unscuff/api dev`
2. `pnpm dev`, then open http://localhost:4321/tools/collect-files/

It uses a pretend Google. Files that senders send land in `workers/api/.dev/drive`.

## Try it with your own Google Drive

1. In Google Cloud Console, make a project and turn on the Google Drive API.
2. Set up the consent screen for external users, with the scopes `openid`, `email` and `drive.file`.
3. Create an OAuth client of the type "Web application" with the redirect address
   `http://localhost:8787/auth/callback`.
4. Put `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and a long random `KEY` in `workers/api/.env`
   (git ignores it), and start it as above.

While the consent screen is in "Testing", Google ends each connection after 7 days. Publish it before
real people use it.

## Put it online

1. `pnpm dlx wrangler d1 create unscuff`, and copy the id into `wrangler.jsonc`.
2. Set `SITE` in `wrangler.jsonc` to the address of the site. The API must sit on the same domain, for
   example `api.` in front of it, or browsers won't send the sign-in cookie.
3. `pnpm dlx wrangler secret put` for `KEY`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. `pnpm dlx wrangler d1 migrations apply unscuff --remote`, then `pnpm dlx wrangler deploy`.
5. Add `https://<api address>/auth/callback` to the OAuth client.
6. Build the site with `PUBLIC_API=https://<api address>`. Without it, the tool stays hidden.

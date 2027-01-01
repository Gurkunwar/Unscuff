# Upload link API

Keeps links, rules and results for the checked upload link. It never receives a file: the sender's
browser gets an address from Google and sends the file there.

The checks run in the sender's browser, so someone technical could skip them. Treat a file that arrives
as checked for mistakes, not as proven safe.

## Try it here, without any account

1. `pnpm dev` starts the site and this API
2. Open http://localhost:4321/tools/collect-files/

It uses a pretend Google. Files that senders send land in `workers/api/.dev/drive`.

## Try it with your own Google Drive

Free, and no card needed for this. Use a personal Google account: a work account may block new apps.

1. Open https://console.cloud.google.com, make a project called Unscuff and pick it at the top.
2. Turn on the Drive API: https://console.cloud.google.com/apis/library/drive.googleapis.com, then Enable.
3. Menu > Google Auth platform > Get started. App name Unscuff, your own email in both places, and External.
4. Audience > Test users > Add users: the Google account whose Drive you will use.
5. Clients > Create client > Web application. Under "Authorized redirect URIs", not "JavaScript origins", add
   exactly `http://localhost:8787/auth/callback`.
6. Copy the client ID and the client secret into `workers/api/.env`. Google shows the secret only once. Git
   ignores this file; never share it.

   ```
   KEY=<any long random text>
   GOOGLE_CLIENT_ID=
   GOOGLE_CLIENT_SECRET=
   ```

7. Stop `pnpm dev` and start it again. It prints "with the real Google".
8. Make a link on http://localhost:4321/tools/collect-files/. Google says the app isn't verified, which is
   expected for your own test: press Continue, and tick the Google Drive box.
9. Open the link, send a good file, and look for the folder "Unscuff - <title>" in your Drive.

| If you see                   | Then                                                                     |
| ---------------------------- | ------------------------------------------------------------------------ |
| `redirect_uri_mismatch`      | The address in step 5 differs, even by a slash                           |
| `access_denied`, or 403      | Add your account as a test user (step 4)                                 |
| "Google Drive didn't answer" | The Drive API isn't on yet (step 2)                                      |
| No Google page at all        | `.env` is empty or `pnpm dev` wasn't restarted, so it is the pretend one |

While the app is in "Testing", Google ends each connection after 7 days. Publish it before real people use
it. To go back to the pretend Google, empty the two Google lines in `.env`.

## Put it online

1. `pnpm dlx wrangler d1 create unscuff`, and copy the id into `wrangler.jsonc`.
2. Set `SITE` in `wrangler.jsonc` to the address of the site. The API must sit on the same domain, for
   example `api.` in front of it, or browsers won't send the sign-in cookie.
3. `pnpm dlx wrangler secret put` for `KEY`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. `pnpm dlx wrangler d1 migrations apply unscuff --remote`, then `pnpm dlx wrangler deploy`.
5. Add `https://<api address>/auth/callback` to the OAuth client.
6. Build the site with `PUBLIC_API=https://<api address>`. Without it, the tool stays hidden.

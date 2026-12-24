# Auren Music

A single-owner music player for iPhone and desktop. Upload MP3 or M4A files to **My Drive → My Music** on your PC. Open Auren to sync, or tap **Sync** while it is running. The app has no bundled music, public media URLs, tracking scripts or demo account.

A React, TypeScript, Vite and Tailwind PWA runs on the same origin as a Cloudflare Worker. The Worker handles Google authentication, checks the owner and folder boundary, and streams byte ranges from Drive API v3. A SQLite-backed Durable Object holds each session's credentials. IndexedDB holds the catalog, artwork and selected downloads on your device.

**[Start here for the zero-budget deployment](docs/free-deployment.md)**. The hosted app uses the Google Drive API Standard Tier and a free Cloudflare workers.dev address. Keep Google billing unlinked. Decline trials, upgrades, paid plans and card prompts. The automated setup runs locally on Ubuntu.

## 1. Run on Ubuntu

Use Node.js 22.19+ or 24 LTS with npm. If you use nvm, run `nvm install 24` and `nvm use 24`. On Ubuntu, install the command-line prerequisites and run the app from the extracted project directory.

```sh
sudo apt update
sudo apt install -y ca-certificates curl ffmpeg libsecret-tools zenity
node --version
npm ci
npm run dev
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787) on the PC. The dev command builds the production frontend and runs both the assets and API in local Wrangler. No Cloudflare login is needed for local development. Stop with Ctrl+C and restart after changing source or configuration.

**Open local files** lets you use your own music before Google setup. Files are copied into a separate library in this browser, with no upload. Use **Settings → Back to welcome** to keep those imports or **Clear local library** to delete them. Connecting Google switches to a separate Drive library. After signing out of Drive you can reopen your local library.

For frontend hot reload, leave Wrangler running and start `npm run ui` in another terminal. Visit `http://127.0.0.1:5173`. Use port 8787 to verify the production service worker. Do not expose either development server to the internet.

## 2. Set up Google Drive and OAuth

1. In [My Drive](https://drive.google.com/drive/my-drive), create exactly one folder named **My Music** at the top level. Keep General access set to **Restricted** and remove other people. You must own the folder. Put your own private audio files there or in nested folders. The application deliberately cannot create this folder or upload files.
2. Create a dedicated project in [Google Cloud Console](https://console.cloud.google.com/projectcreate). Leave billing disabled and keep the default [Standard Tier](https://developers.google.com/workspace/guides/quota-usage-tiers). [Enable Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com) for this project.
3. Under **Google Auth Platform → Branding**, configure the app name, support email and contact address. In **Audience**, choose External for personal Gmail. While in Testing add your exact account as a test user. Follow the [Google consent setup guide](https://developers.google.com/workspace/guides/configure-oauth-consent).
4. In **Data Access**, add only the three scopes in the table below. The console may show the email scope as `https://www.googleapis.com/auth/userinfo.email`.
5. Under **Clients**, [create an OAuth client](https://developers.google.com/workspace/guides/create-credentials) of type **Web application**. Add this exact authorized redirect URI for local development, with no trailing slash.

   ```text
   http://127.0.0.1:8787/api/callback
   ```

   For the optional hot-reload server add `http://127.0.0.1:5173/api/callback`. If you use localhost, register that exact hostname and always browse there. A JavaScript origin, API key and service account are unnecessary. Save the client ID and secret privately when Google shows them.
6. Stop the local server, then create your local configuration once.

   ```sh
   cp -n .dev.vars.example .dev.vars
   chmod 600 .dev.vars
   nano .dev.vars
   ```

   Fill in `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `OWNER_EMAIL` with your OAuth values and the primary email Google returns. Keep quotes. Never prefix these values with `VITE_`, place them in public files, commit them, or send them to anyone. The app does not read Google credentials in client code.
7. Start `npm run dev`. Select **Continue with Google**, choose your owner account and grant read-only Drive permission. Check that the consent screen matches your own project. Use a private test folder and compare the synced count with Drive. After a successful login you can optionally pin the stable Google subject by setting `OWNER_SUB` to the `account.id` value at [the local status endpoint](http://127.0.0.1:8787/api/status). Do not share the response.

Gmail and Google Workspace accounts require a verified matching primary email. For other Google accounts, `OWNER_SUB` is required from the start because [Google may not control the email domain](https://developers.google.com/identity/sign-in/web/backend-auth). Use your own trusted OpenID Connect client to read your Google subject with just openid and email. One option is Google's [OAuth Playground](https://developers.google.com/oauthplayground/) with those two identity scopes, followed by a GET to `https://openidconnect.googleapis.com/v1/userinfo` in step 3. Use the returned `sub`. Do not paste Drive credentials into the Playground. A Workspace administrator can restrict Drive or OAuth access.

| Scope | Reason |
| --- | --- |
| `openid` | Verify the Google identity and key this owner's catalog by stable account ID. |
| `email` | Restrict sign-in to the configured verified owner email. |
| `https://www.googleapis.com/auth/drive.readonly` | List folders and read audio, including files later uploaded from your PC. Grants read access to **all Drive files**. |

Google's [Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) do not offer automatic discovery of arbitrary new PC uploads with folder-only OAuth access. The narrower drive.file scope depends on files being selected or created through the app. The server limits what this application reads. It queries for My Music by exact name in My Drive, checks each ancestor and excludes shared items, shortcuts and non-audio files. A compromised server or stolen Google grant could read other files. For stronger separation, dedicate a Google account to music. Keep all third parties off the folder's sharing list.

**Token lifetime.** External projects in Testing normally receive refresh tokens that [expire in seven days](https://developers.google.com/identity/protocols/oauth2#expiration) for this scope. Reconnect from Settings. Review Google's [restricted-scope personal use exception](https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification) before deciding whether to change publishing status. Google may show an unverified-app warning or require further configuration. Do not offer this deployment to other users.

## 3. Host on HTTPS for your iPhone

Follow the [free setup guide](docs/free-deployment.md). On the Ubuntu desktop, this command checks the Worker configuration, starts scoped Cloudflare sign-in if needed and walks you through the free subdomain and Google settings.

```sh
npm run setup:free
```

Use `npm run check:free` for a build and Wrangler dry run without publishing. Use `npm run deploy` for updates. It keeps existing secret bindings when the server already has Google settings. To replace the credentials, use `npm run setup:free -- --import`. Local .dev.vars settings remain separate from the hosted project.

## 4. Install on iPhone

Use a current iOS release. The build targets Safari 17 or newer. An iPhone cannot use the PC's loopback address. A plain HTTP LAN IP also lacks the secure context needed for reliable PWA features.

1. In Safari on iPhone open the deployed HTTPS URL. Choose **Share → Add to Home Screen**. Enable **Open as Web App** if offered. Tap **Add**. See [Apple's Home Screen instructions](https://support.apple.com/guide/iphone/turn-a-website-into-an-app-iph42ab2f3a7/ios).
2. Launch Auren from its icon while online. Sign in **from the installed app**. Browser tabs and Home Screen apps can have separate cookies and downloads. If the OAuth round trip switches contexts, retry within a single window, allow first-party cookies, and use Safari directly if standalone sign-in cannot complete on that version.
3. Allow the first sync and app shell cache to finish. Tap a song to start playback. Tap the mini player for seeking, shuffle, repeat and queue controls. Use a song's **…** menu to download, enqueue or add to a playlist.
4. Verify with the [physical iPhone checklist](docs/ios-checklist.md) before relying on airplane-mode playback.

## Behavior and limits

- Sync runs at launch with a valid session, on reconnect, on foreground return after five minutes and on **Sync**. There is no background polling while the app is suspended. The scan follows pages recursively with a safety limit of 39 nested folders for media requests. A failed scan leaves the last successful catalog intact. Removing files or making them shared removes their downloads on the next successful scan. Replaced files need a fresh download.
- Streaming uses a single HTML audio element and authenticated [Drive byte ranges](https://developers.google.com/workspace/drive/api/guides/manage-downloads). MP3 and M4A are supported when the device can decode the contents. AAC-LC in M4A is a good choice for iPhone. No DRM support or transcoding. Playback needs a tap, sometimes again after an interruption. The [Media Session API](https://developer.mozilla.org/en-US/docs/Web/API/MediaSession) supplies metadata, seek and transport actions where supported. iOS can suspend a web app or stop it from advancing to the next song while locked.
- MP3 and M4A tags are read progressively. The player can use filenames immediately. Artwork is downscaled to a square of up to 512 px. Drive tag reading is limited to 12 windows and 8 MiB per file. Corrupt or very large tags may leave a filename or fallback cover. Reading tags uses network data.
- Downloads are opt-in. IndexedDB stores original file bytes and artwork locally. Import, download and offline playback may need memory for an entire file. Device quotas, private browsing, low storage, user clearing and [WebKit eviction](https://webkit.org/blog/14403/updates-to-storage-policy/) can erase local data. Allow downloads to finish in the foreground. Keep the originals. The queue, current position, playlists and favorites belong to this browser and origin. They do not sync to other devices.
- Auren is intended for an individually controlled, passcode-protected phone. Local data is accessible in an unlocked browser even when a Google session expires. See the [security and operations notes](docs/security.md).

## Tests and development

```sh
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:e2e
npx wrangler deploy --dry-run
```

The codec and browser tests need FFmpeg. The browser tests also need a built dist folder. Use `BROWSER_PATH=/path/to/chromium npm run test:e2e` to use a compatible installed browser instead. Tests generate temporary, tagged **silence** in the test report directory. No user music or Google credentials are needed. The suite validates request handling with isolated fixtures, device storage, real codec parsing, browser playback and an offline reload. It cannot prove real Google consent, phone-specific decoding, background audio or lock screen support.

Source directories include the React application in `src/`, OAuth and Drive handlers in `server/`, the static service worker builder in `scripts/`, and automated checks in `tests/`. See [artwork provenance](docs/artwork.md).

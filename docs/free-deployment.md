# Auren Music on a zero budget

Your free Worker address is [auren-music.auren-c4218af17d.workers.dev](https://auren-music.auren-c4218af17d.workers.dev). Use the full URL below for Google’s **Authorized redirect URIs** field.

```text
https://auren-music.auren-c4218af17d.workers.dev/api/callback
```

Only sign in after the address loads over HTTPS without warnings. A new workers.dev address may need time before HTTPS works. Do not ignore a certificate error.

## Keep costs at zero

- Google Drive API [Standard Tier](https://developers.google.com/workspace/guides/quota-usage-tiers) is the default and requires no payment method or billing account. Stay on Standard and leave Cloud Billing unlinked. Do not enroll in Scaled Tier or a trial. [Drive limits](https://developers.google.com/workspace/drive/api/guides/quotas) can throttle usage. If this happens, wait and retry. Keep uploads within the storage you already have.
- Use **Workers Free** in the Cloudflare account. The [free Worker allowance](https://developers.cloudflare.com/workers/platform/pricing/) includes 100,000 dynamic requests a day and 10 ms of CPU per invocation. The existing [SQLite session objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) have separate free quotas. Exhausting these can cause errors or interrupt service until quotas reset. Streaming, seeking and tag reads use requests.
- Use the provided [workers.dev subdomain](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/). No domain purchase, certificate purchase or extra cloud storage is needed. Stop on any payment, subscription, billing or trial prompt. The setup script contains no billing API calls. Verify the plan in the dashboard because the script does not request billing permissions.

## 1. Cloudflare

The initial Worker has been deployed. For repeat setup use the same Ubuntu desktop account, project directory and Cloudflare account. If you are restoring this project on another Ubuntu machine, first follow the [Ubuntu prerequisites](../README.md#1-run-on-ubuntu), including libsecret-tools for the desktop keyring. No credential files belong in the ZIP.

```sh
cd "$HOME/Documents/music app"
npm run setup:free
```

The guide checks the Worker config, builds it and performs a dry run. If needed, it opens scoped Wrangler sign-in. Match the code in the terminal to the Cloudflare page. Authorize your own request only. It requests user and account read access, Workers script management and offline access for Wrangler. It does not request payment permissions. With a signed-in account, check **Workers Free** in the dashboard and type FREE when prompted. The guide reuses the account subdomain or creates a free subdomain when none exists. On a different account use the exact redirect URI it prints. Avoid deploying from the wrong account.

## 2. Google configuration

If you have already created your project and enabled Drive API, resume at the consent screen with the following command. It opens one Google page at a time. After each step return to the terminal and press Enter.

```sh
npm run setup:free -- --oauth
```

Google requires [manual OAuth client creation](https://developers.google.com/identity/protocols/oauth2/resources/best-practices). The terminal guide opens each page. If you use the links here, first make sure the same project is selected in the top bar on every page.

1. [Create a project](https://console.cloud.google.com/projectcreate) named **Auren Music**. Choose No organization for a personal Gmail account if available. Skip trial banners. After creation select the project and copy its project ID, which differs from its display name and project number.
2. Open [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com). Select **Enable**. If the page shows Manage, it is already enabled. Keep Standard Tier.
3. In [Google Auth Platform](https://console.cloud.google.com/auth/branding), choose **Get started**. Use **Auren Music**, your support email, External for personal Gmail and your contact email. Review the terms yourself. Leave optional branding and domain fields blank.
4. In [Audience](https://console.cloud.google.com/auth/audience), keep **Testing**. Under **Test users**, add your exact primary Google email and save.
5. Open [Data Access](https://console.cloud.google.com/auth/scopes). Choose **Add or remove scopes**. Select **openid**, **email** (may appear as userinfo.email), and **https://www.googleapis.com/auth/drive.readonly**. Update and save. See [Google’s permission definitions](https://developers.google.com/workspace/drive/api/guides/api-specific-auth). This is read access to all Drive files. Auren checks ownership, sharing and membership of My Music on the server. Grant no write access. A dedicated music account can further isolate the collection.
6. In [Clients](https://console.cloud.google.com/auth/clients), create a **Web application** client. Name it Auren Music. Leave JavaScript origins empty. Add the exact redirect URI at the top of this guide, under Authorized redirect URIs. Click Create and immediately download the client JSON containing the secret. Store it privately outside this project. Never send the file, client secret, authorization code or Cloudflare token in chat. Do not select a desktop or service account JSON.
7. In Google Drive create **My Music** at the top level of **My Drive**. Keep access Restricted with no other people listed. Upload your MP3 and M4A files. Nested folders work. Auren has no permission to create a folder or change file sharing.

## 3. Import privately on Ubuntu

If the running setup guide is waiting for your JSON file, use its picker. If you completed Google setup separately or need to retry the import, run the following in a regular Ubuntu terminal.

```sh
cd "$HOME/Documents/music app"
npm run setup:free -- --import
```

Select the file in the picker. Enter your primary Google email in the terminal. For third-party email accounts, see the [subject ID instructions](../README.md#2-set-up-google-drive-and-oauth). The importer validates the redirect URI and copies only the client ID, client secret, owner email and optional subject pin to Worker secrets. It uses a temporary private file and removes it after the command. Keep the original client download secure. No secret is included in browser assets.

The checks confirm that the site and service worker load and anonymous requests for audio and the catalog are denied. A configured status confirms the settings exist. Actual consent and a successful sync still need your Google account. Check the deployment again without making changes by running this command.

```sh
node scripts/free-deploy.mjs --verify auren-c4218af17d
```

## 4. iPhone

![Scan the HTTPS address with the iPhone Camera app](iphone-qr.svg)

Open the Worker address in Safari and choose **Share → Add to Home Screen**. Turn on Open as Web App if shown. Launch the icon while online and tap **Continue with Google**. Use your test account and read the consent prompt. Only proceed with your own project. Confirm an uploaded song appears and plays. Test a download in airplane mode using the [iPhone checklist](ios-checklist.md).

Google normally [expires Testing refresh tokens after seven days](https://developers.google.com/identity/protocols/oauth2#expiration) for Drive access. Use Settings → Reconnect Google Drive when required. Reconnecting does not require billing. If permission is denied, check project selection, account spelling, the test-user list and exact redirect URI. If asked to purchase anything, stop.

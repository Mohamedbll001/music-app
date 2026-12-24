# Privacy and operations

Auren is a personal, single-owner deployment. Only install it on a trusted device. Use a dedicated origin and an Apple device passcode. Never mix the app with third-party scripts or other sites on the same origin.

## Data flow

1. Sign-in starts with a same-origin POST. The Worker generates a random handle, state, nonce and PKCE verifier. A short-lived HttpOnly cookie binds the redirect to that browser. The pending session expires after ten minutes. The Google client ID is a public identifier included in the consent URL.
2. The Worker exchanges a single-use authorization code at Google over HTTPS. It checks the ID token signature against Google's keys, issuer, audience, expiry, nonce, authorized party when present, verified owner email and optional subject. See [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) and [web server OAuth](https://developers.google.com/identity/protocols/oauth2/web-server).
3. The server stores Google access and refresh tokens in a SQLite-backed Durable Object. It checks the configured owner and renews expiring access tokens on demand. Auren gives the browser an opaque HttpOnly, SameSite=Lax cookie. Hosted cookies also have the Secure flag and a host-only prefix. A session lasts at most 30 days. Provider revocation can end it earlier. Administrative access to the Worker and session storage is sensitive. Trust the hosting provider, which processes tokens, metadata and audio in transit.
4. Catalog and media requests require an owner session. The server uses the Google Drive v3 files list and get endpoints, validates file IDs, checks privacy and follows the current parent chain back to My Music. Shared drives, shared files and shortcuts are excluded. It returns the original stream with range headers. Changing sharing or moving a file cannot recall already fetched bytes. Do not use sharing changes as an immediate revocation mechanism.
5. API responses are private and marked no-store. Only a generated list of public shell files goes into Cache Storage. The app does not send music or artwork to an analytics or cover service. Embedded artwork is decoded locally. The downloaded bytes, metadata, playlists and favorites live in IndexedDB. The local session choice, queue and playback offset live in localStorage. Local data is not separately encrypted. An unlocked device or script with this origin's privileges can read it.

## Sign-out and lost devices

- In the online Drive library choose **Settings → Sign out and clear this device**. The server removes the current session and expires its cookie. The application clears that Drive library on this origin. Signing out removes local playlists, favorites and downloads. Other devices and separate local imports remain unchanged.
- To disconnect all access, [remove the Google connection](https://myaccount.google.com/connections). Already issued access tokens may take time to stop working. Clear site data in Safari and remove the installed app if retiring the device. Use the platform's remote lock or erase controls for a lost phone. Revoking Google access cannot erase cached audio on a remote device.
- To rotate credentials, replace the secret on the Google client, then update the local .dev.vars and the Worker secret. Revoke the old grant if compromised. Do not use the same deployment for another owner without clearing old sessions and local data.
- Keep .dev.vars, .wrangler, cookies, redirect query strings, browser traces and OAuth downloads out of source control, screenshots and support messages. Wrangler local session state is stored under .wrangler. Worker logging is disabled in the supplied configuration. Check provider settings before enabling request or invocation logs because OAuth callbacks contain transient codes and audio requests contain file IDs.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Setup dialog instead of sign-in | Use Wrangler, configure all three required server values and restart. |
| redirect_uri_mismatch | Register the precise scheme, hostname, port and /api/callback path. Do not add a trailing slash. |
| Sign-in expired | Open Auren directly, allow cookies, stay in the same browser context, and retry once. |
| Owner refused | Use the primary Gmail or Workspace address that Google verifies. Check any configured subject pin and test-user list. |
| Drive denied access | Enable Drive API in the same project. Reconnect and grant read-only permission. Check Workspace restrictions and quotas. |
| Empty or incomplete catalog | Verify ownership, extension, download permission, My Drive root, unshared ancestors and exact folder name. Shortcuts are skipped. |
| Failed playback | Try the file on the phone, verify the codec, tap Play, reconnect and sync. Protected files cannot be decrypted by the player. |
| Offline startup fails | Open the installed app online again, wait for caching to finish, check device storage and try relaunching. Downloads are per installation. |

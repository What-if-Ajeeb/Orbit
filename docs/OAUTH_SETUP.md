# OAuth setup for Connect your apps

Google and Slack reject `orbit://` custom redirect URIs. Orbit therefore sends
both providers to a registered HTTPS callback hosted on GitHub Pages. That page
forwards the authorization response to the app's `orbit://oauthredirect` return
URL. The custom scheme is never registered with a provider.

The shared callback URL is:

```text
https://what-if-ajeeb.github.io/Orbit/oauth/callback.html
```

This is a build-time configuration, so changing client IDs or redirect URIs
requires a new Android build. An installed APK cannot be fixed by an OTA update
alone, and Expo Go cannot complete the flow because it does not own the `orbit`
scheme.

## 1. Configure provider apps

### Google

1. Open [Google Cloud Console → Clients](https://console.cloud.google.com/auth/clients).
2. Create or select an OAuth client of type **Web application**.
3. Add the exact callback URL above under **Authorized redirect URIs**.
4. Enable Gmail, Calendar and Drive APIs for the project.
5. Copy the **Client ID**. A client secret is not required or stored in the app.

### Slack

1. Open [Slack API apps](https://api.slack.com/apps) and select the Orbit app.
2. Under **OAuth & Permissions**, add the exact callback URL above as a Redirect URL.
3. Add `channels:read` as a **user scope** and enable PKCE/public-client support.
4. Copy the **Client ID**. Do not add a client secret to Orbit.

## 2. Add GitHub Actions secrets

In this repository, open **Settings → Secrets and variables → Actions → New
repository secret** and add:

| Secret | Value |
| --- | --- |
| `EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID` | Google Web application client ID |
| `EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID` | Slack app client ID |

Optional overrides, only when using a different hosted HTTPS callback page:

| Secret | Value |
| --- | --- |
| `EXPO_PUBLIC_GOOGLE_REDIRECT_URI` | Google-registered HTTPS callback URL |
| `EXPO_PUBLIC_SLACK_REDIRECT_URI` | Slack-registered HTTPS callback URL |

These values are public client identifiers, but repository secrets keep the
release build reproducible. The Android workflow fails a published release when
either client ID is missing.

## 3. Publish the callback page

GitHub Pages serves `docs/` at the callback URL above. Enable Pages with
**Source: Deploy from a branch**, branch `main`, folder `/docs`. The callback
page contains no external scripts and forwards only the provider's query string
to `orbit://oauthredirect`.

## Android deep link

The release build registers an intent filter for `orbit://oauthredirect` so the
GitHub Pages callback can return into the app after consent. Browser consent can
take longer than a network API call; the in-app auth wait is 120 seconds.

## 4. Rebuild and test

1. Merge this configuration and rebuild the Android release from `main`.
2. Install the new APK on the device. Uninstalling the old app is not required,
   but the new build must replace it.
3. Open **Settings → Integrations → Connect your apps**.
4. Tap **Connect** for Google and Slack, approve the provider screen, and confirm
   the app shows the connected account.

For local testing, set the same `EXPO_PUBLIC_*` variables before creating a
development build:

```bash
EXPO_PUBLIC_GOOGLE_OAUTH_CLIENT_ID=... \
EXPO_PUBLIC_SLACK_OAUTH_CLIENT_ID=... \
npx expo run:android
```

Do not test this flow in Expo Go.

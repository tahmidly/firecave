# Firecave

A desktop home for your AI coding CLIs. Firecave runs the official **Claude Code** CLI (and optionally **Gemini CLI** or your own API keys) on your machine, with a polished chat and code workspace, live remote control from your phone, and plugins that stay separate from Claude's own config.

- **Chat** and **Code** modes: plain conversation, or project work with file edits and commands
- Streams replies, tool calls, diffs and command output; Allow-once approvals for blocked actions
- Session tabs, resizable panels, context and cost readout, light and dark themes
- **Remote control** over your local network, or from anywhere through a Cloudflare Tunnel with Google sign-in, live-synced across devices
- **Providers**: Claude Code, Gemini CLI, or OpenAI-compatible / Anthropic / Gemini APIs with your own key (encrypted with the OS keychain)
- **Plugins** (MCP servers, skill folders) stored only in Firecave

Firecave never reads or copies the CLIs' sign-in credentials. Each CLI keeps its own login.

## Requirements

- Node.js 24+
- [Claude Code](https://docs.anthropic.com/claude-code) installed and signed in (`claude auth login`)
- Optional: Gemini CLI (`gemini`, signed in once)

## Develop

```bash
npm install
npm run dev
```

## Cloud sync setup

Optional. Signing in with Google or GitHub (Settings → Account) syncs your Firecave settings and plugins between computers through your own Firebase project. Without the values below the app works as before and the Account page says sync is not configured.

### What syncs, and what never leaves your computer

Synced to one Firestore document per user (`users/{your uid}`), readable and writable only by you: app settings and preferences, theme, the plugin list (names, commands, arguments, skill folders) and the "isolate plugins" switch.

Never uploaded:

- API keys for custom providers (they stay encrypted with the OS keychain on each computer)
- Plugin environment-variable **values** (enter them again on each computer)
- The remote-control access token
- Project folder paths, conversations and files
- Claude Code / Gemini CLI sign-ins (Firecave never reads them)

Firecave does not store the Google or GitHub tokens from sign-in; it hands them to Firebase, which keeps its own session.

### 1. Create the Firebase project

1. Open [console.firebase.google.com](https://console.firebase.google.com) → **Create a project** (Google Analytics is not needed).
2. On the project overview, click **Add app** → the **Web** icon (`</>`). Give it a nickname such as `Firecave`; leave Firebase Hosting unticked → **Register app**.
3. Copy the `firebaseConfig` values. In the project folder copy `.env.example` to `.env.local` and fill in:
   - `apiKey` → `NEXT_PUBLIC_FIREBASE_API_KEY`
   - `authDomain` → `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
   - `projectId` → `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
   - `appId` → `NEXT_PUBLIC_FIREBASE_APP_ID`

   (Find them again later under ⚙ **Project settings** → **General** → **Your apps**.)

### 2. Turn on the sign-in providers

1. **Build → Authentication** → **Get started** → **Sign-in method**.
2. **Google** → **Enable**, choose a support email → **Save**.
3. **GitHub** → **Enable**. Leave this dialog open: copy the **callback URL** it shows (`https://<project>.firebaseapp.com/__/auth/handler`). You fill in the Client ID and secret in step 4.

### 3. Google: create a Desktop OAuth client

Use the same project: Firebase projects are Google Cloud projects.

1. Open [console.cloud.google.com](https://console.cloud.google.com) and select your Firebase project in the project picker.
2. **APIs & Services → OAuth consent screen** (called **Google Auth Platform** in newer consoles). If it is not set up yet: **Get started**, app name `Firecave`, your support email, audience **External**, your contact email → **Create**. While the app is in **Testing**, add the Google accounts that may sign in under **Audience → Test users**, or click **Publish app** (the `openid email profile` scopes need no Google review).
3. **APIs & Services → Credentials** (or **Google Auth Platform → Clients**) → **Create credentials → OAuth client ID** → Application type **Desktop app** → name `Firecave desktop` → **Create**.
4. Put the **Client ID** into `NEXT_PUBLIC_GOOGLE_CLIENT_ID` and the **Client secret** into `NEXT_PUBLIC_GOOGLE_CLIENT_SECRET`. Google treats Desktop clients as public, so this secret ships inside the app by design; sign-in is protected by PKCE. Do not use the "Web client (auto created by Google Service)" here.
5. Back in Firebase → **Authentication → Sign-in method → Google** → expand **Safelist client IDs from external projects** → add the Desktop client ID → **Save**. Firebase usually accepts tokens from clients in the same project, but adding it rules out `audience mismatch` errors.

### 4. GitHub: create an OAuth App

1. On github.com: your avatar → **Settings → Developer settings → OAuth Apps → New OAuth App** (for an organization: the org's **Settings → Developer settings → OAuth Apps**).
2. **Application name** `Firecave`, **Homepage URL** anything (for example your repository), **Authorization callback URL** = the callback URL from Firebase's GitHub dialog (step 2.3).
3. Tick **Enable Device Flow** → **Register application**.
4. **Generate a new client secret**. Put the **Client ID** and the **Client secret** into Firebase's GitHub provider dialog → **Save**.
5. Put the **Client ID** (only) into `NEXT_PUBLIC_GITHUB_CLIENT_ID`. The GitHub secret never goes into `.env.local`; the device flow does not need it.

### 5. Create the database and publish the rules

1. Firebase → **Build → Firestore Database** → **Create database** → pick a location → **Start in production mode** → **Create**.
2. **Rules** tab → replace everything with the contents of [`firestore.rules`](firestore.rules) → **Publish**.
   Or with the Firebase CLI: `npx firebase-tools login`, then `npx firebase-tools deploy --only firestore:rules --project <project-id>` (uses `firebase.json`).

### 6. Run it

- `NEXT_PUBLIC_*` values are read when Next.js starts and are baked into the app, so **restart `npm run dev`** after editing `.env.local`.
- `npm run dist` / `dist:win` / `dist:mac` bake the values from `.env.local` into the installer. The GitHub Actions release workflow has no `.env.local`, so add the same variables to that workflow's build environment (for example from repository secrets) or its builds will ship with sync turned off.
- In the app: **Settings → Account → Sign in with Google / GitHub**. Google opens your browser; GitHub opens github.com/login/device and shows a code to type there.

Troubleshooting: `redirect_uri_mismatch` or `invalid_client` → the Google client is not of type **Desktop app**. `access_denied` / "app not verified" → add your account as a test user or publish the consent screen. `auth/operation-not-allowed` → the provider is not enabled in Firebase. `auth/account-exists-with-different-credential` → that email already signed in with the other provider; use that one. `Missing or insufficient permissions` → the rules were not published. If you restricted the Firebase API key in Google Cloud, do not use HTTP-referrer restrictions: the packaged app runs from `app://firecave` and sends no web referrer.

### Internet access & Google verification

Settings → Remote → **Internet** makes Firecave reachable from anywhere through a Cloudflare Tunnel (a random `https://….trycloudflare.com` address, or your own named tunnel). In that mode the remote server listens on `127.0.0.1` only, and `cloudflared` is the only way in. There is **no access token** in Internet mode: every remote device signs in with a Google account on your allowlist (Settings → Remote → allowed emails), and every API call except `/api/ping` and `/api/auth/google` needs the resulting session. On the LAN the access token stays, and Google sign-in is an optional second step.

With your own named tunnel, enter its public hostname (e.g. `firecave.example.com`) under Settings → Remote → Advanced so the app shows it as the address.

How the Google check works: when the page's own host is an authorized Firebase domain (e.g. your named tunnel's hostname, added under **Authentication → Settings → Authorized domains**), the device signs in with a normal Firebase Google popup. Otherwise (a random trycloudflare.com host or a LAN IP can't be authorized) sign-in happens in a small popup page hosted on your Firebase project, `https://<authDomain>/firecave-remote-login.html`. That page signs in with Google, sends the resulting Firebase ID token back to the exact Firecave page that opened it (`postMessage` to that origin only), and signs out again. The device posts the token to `/api/auth/google`; the desktop app checks its signature against Google's public certificates, the project, expiry, that the provider is Google and the email is verified, and that the email is on your allowlist. It then issues a device session (sent as the `X-Firecave-Session` header on every request).

Sessions last 30 days (at most 20 devices). Only SHA-256 digests of them are stored, in `remote-sessions.json` in Firecave's user-data folder, so devices stay signed in across app restarts and a copy of that file can't be used to connect. Removing an email from the allowlist ends that account's sessions right away; **Sign out every device** ends all of them.

Setup (needs the Firebase project from steps 1–2 above; Google sign-in is already enabled there for cloud sync):

1. Publish the sign-in page with Firebase Hosting: `npx firebase-tools login`, then `npx firebase-tools deploy --only hosting --project <project-id>`. This uploads the `hosting/` folder (see `firebase.json`). Check that `https://<authDomain>/firecave-remote-login.html` opens and says "This link is invalid" (that's expected without parameters).
2. Nothing else to authorize: `<project>.firebaseapp.com` (the `authDomain`) is an authorized domain by default. If you changed `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` to a custom domain, connect that domain to Hosting and make sure it is listed under **Authentication → Settings → Authorized domains**.
3. In the app: Settings → Remote → add the Google accounts that may connect, choose **Internet**, and open the shown address on your phone. Tap **Continue with Google** (on the LAN, enter the access token first).

The sign-in page shows which address it will hand the sign-in to and warns when it isn't a trycloudflare.com or local-network address; only continue for your own Firecave.

## Releases

Installers are built by GitHub Actions (`.github/workflows/release.yml`) for Windows (`.exe`) and macOS (`.dmg`, `.zip`; Apple Silicon and Intel).

- Push a tag such as `v0.1.0`, or run the **Release** workflow from the Actions tab.
- Builds are unsigned by default. On macOS, right-click the app → **Open** the first time; on Windows, choose **More info → Run anyway**. Add code-signing secrets to electron-builder to remove these prompts.

Build locally: `npm run dist:win` on Windows, `npm run dist:mac` on a Mac. App icons are generated from `shared/logo.ts` with `npm run make:icon`.

## Android app

`android/` holds a small Android app (`app.firecave.remote`) that opens Firecave's remote page full screen. It is a [Trusted Web Activity](https://developer.chrome.com/docs/android/trusted-web-activity): the page runs in the phone's Chrome, so Google sign-in popups work (Google blocks sign-in inside a plain WebView). Without Chrome or another TWA-capable browser it falls back to a Custom Tab.

- It needs the desktop app running in **Internet** mode with a named tunnel (Settings → Remote), and your Google account on the allowlist.
- The address is the Gradle property `firecaveUrl` (default `https://firecave.meer.men`, set in `android/gradle.properties`; override with `-PfirecaveUrl=https://your-host`).
- The **Release** workflow builds it on Ubuntu (Gradle 8.10.2, JDK 17, the runner's Android SDK) and attaches `Firecave-<version>.apk` to the release (also uploaded as the `firecave-android` artifact). The version comes from `package.json`. There is no Gradle wrapper in the repo; to build locally you need your own Android SDK and Gradle: `gradle assembleRelease` in `android/`.
- Signing: add the repository secrets `ANDROID_KEYSTORE_BASE64` (the `.jks` file, base64-encoded), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Create a key once with `keytool -genkeypair -keystore firecave.jks -alias firecave -keyalg RSA -keysize 2048 -validity 10000` and keep it safe. Without these secrets each build is signed with a new throwaway key, so installing an update means uninstalling the old app first.
- Chrome shows a thin address bar at the top unless the site proves it owns the app through Digital Asset Links (`https://<host>/.well-known/assetlinks.json` listing `app.firecave.remote` and the signing key's SHA-256 fingerprint). Firecave doesn't serve that file yet; the app works without it.

## Credits

Visual design, colour tokens and icon artwork adapted from [opencode](https://github.com/anomalyco/opencode) (MIT). Fonts: Inter and IBM Plex Mono (SIL OFL). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

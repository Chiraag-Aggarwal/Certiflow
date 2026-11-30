# Certiflow for Android

This Android client uses the **same Supabase project, accounts, server roles and records** as the desktop app. Its interface is bundled inside the APK. Your PC does not need to be running. An internet connection is required for account and data operations.

## Install and share

Download [Certiflow for Android](https://github.com/Chiraag-Aggarwal/Certiflow/releases/download/android-v1.0.0/Certiflow-Android-1.0.0.apk) from the [release page](https://github.com/Chiraag-Aggarwal/Certiflow/releases/tag/android-v1.0.0). Share either link with Android users. The same signed installer is generated locally in `../releases/Certiflow-Android-1.0.0.apk`.
You can also send the **APK file only**, for example as a document attachment. On an Android phone, open the downloaded file and allow installation from that particular browser or file-sharing app if Android asks. Android 8.0 or newer and a current Android System WebView/Chrome are required. This is direct APK distribution, not a Google Play listing.

Use an existing Certiflow account, or create a Student/Viewer account in the app. Email verification and password recovery use the code sent to the account's email. Teacher and administrator access is assigned by an authorized administrator on the server; selecting a different screen never grants a role.

Authentication tokens stay in memory. Closing the app process requires signing in again. Uploaded files use the Android document picker; downloads use Android's Save dialog. The app requests internet access, with no broad storage, contacts, microphone or camera permissions. Open conversations refresh every eight seconds; the inbox refreshes when opened or when you tap Refresh. There are no background push notifications in this release. Public links show the specific preview a student publishes, rather than an entire public profile.

## Source map

| File or folder | Purpose |
| --- | --- |
| `web/index.html`, `web/styles.css` | Mobile layout, themes and content security policy |
| `web/app.js` | Authentication screens and role-specific application workflows |
| `web/api.js` | Validated Auth, REST, Storage and RPC calls; memory-only sessions |
| `web/assets/` | Existing Certiflow branding |
| `web/boot-check.js` | Helpful fallback for outdated Android WebView |
| `android/app/src/main/` | Android manifest, icon, styles and native host |
| `android/.../MainActivity.java` | Bundled-content-only WebView, safe external links, file chooser/save, Android Back handling |
| `tests/` | API contract and browser workflow tests using isolated fixtures |
| `build-apk.ps1` | Compile, package, align, sign and verify the APK |
| `scripts/setup-android.ps1` | Download checksum-verified official Android tools |
| `build/` | Ignored temporary build files and test screenshots |
| `.signing/` | Ignored private release key and Windows-protected password |

The JavaFX desktop code remains in `../src/`. Android uses a separate phone interface because JavaFX desktop windows cannot run directly on Android. Both clients rely on the existing database migrations in `../database/`.

## Build on Windows

Requirements: JDK 17 at `../.tools/jdk-17`, Node.js 22+ on PATH, PowerShell, and Google's Android SDK tools. The prepared project already has the JDK and SDK in `.tools/`. For a fresh checkout, install the JDK there and run `./mobile/scripts/setup-android.ps1` from the project root. The [Android SDK license](https://developer.android.com/studio/terms) applies to Google's build tools.

From `mobile/`, install the browser test dependency with `npm install --save-dev --save-exact playwright@1.62.1` and `npx playwright install chromium`, then run:

```powershell
node --test tests/api.test.mjs tests/ui.test.mjs
./build-apk.ps1
```

For a prepared machine with a shared Playwright installation, set `PLAYWRIGHT_MODULE` to its `index.mjs` and `CHROME_PATH` to the browser executable before running tests. The tests never send fixture data to the real backend. `-SkipTests` is available only when the same source has already passed its tests.

The build uses the official `aapt2`, `javac`, `d8`, `zipalign` and `apksigner` tools directly. It does not require Android Studio, Gradle, a cloud build service or a paid account. The output includes a SHA-256 checksum. To change the app version, edit `versionCode` and `versionName` in `AndroidManifest.xml` before rebuilding.

## Signing and security

**Keep `.signing/` private and preserve it.** Android accepts updates only when they use the same signing key. The local password file uses Windows DPAPI and is tied to the Windows account/machine; arrange a secure, portable key/password backup before moving development to another computer. Never send this folder with the APK or commit it to GitHub.

Only the Supabase **publishable** key is bundled. It is intended for public clients. Row-level security and checked SQL functions enforce the real permissions; never replace it with a service-role/secret key. Profile editing excludes protected role/email fields. Private remarks remain separate from curated public sharing. External websites open in the phone's browser without the authenticated WebView or its native bridge.

Changes to the interface require a new APK; there is no silent remote code update. Public share links continue to use the existing GitHub Pages viewer.

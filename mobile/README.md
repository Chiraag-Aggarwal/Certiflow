# Certiflow for Android

This Android client uses the **same Supabase project, accounts, server roles and records** as the desktop app. Its interface is bundled inside the APK. Your PC does not need to be running. An internet connection is required for account and data operations.

## Install and share

Open the [latest release](https://github.com/Chiraag-Aggarwal/Certiflow/releases/latest) and download its `Certiflow-Android-<version>.apk` asset. Share that release link with Android users. The same signed installer is generated locally in `../releases/`.
You can also send the **APK file only**, for example as a document attachment. On an Android phone, open the downloaded file and allow installation from that particular browser or file-sharing app if Android asks. Android 8.0 or newer and a current Android System WebView/Chrome are required. This is direct APK distribution, not a Google Play listing.

Use an existing Certiflow account, or create a Student/Viewer account in the app. Email verification and password recovery use the code sent to the account's email. Teacher and administrator access is assigned by an authorized administrator on the server; selecting a different screen never grants a role.

**Keep me signed in on this device** is enabled by default. The Android Keystore protects an encrypted refresh credential in app-private storage; passwords and access tokens are never persisted. Reopening refreshes the session and checks the current server role. Sign out removes the saved credential. Uncheck the option on a shared phone; an expired or revoked session requires signing in again. Ordinary browser previews cannot save sign-in through this Android facility.

Uploaded files use the Android document picker; downloads use Android's Save dialog. The app requests internet access and permission to ask Android to install updates, with no broad storage, contacts, microphone or camera permissions. Open conversations refresh every eight seconds; the inbox refreshes when opened or when you tap Refresh. There are no background push notifications. Public links show only the specific preview a student publishes.

Discover opens student search for every role, with filters for CGPA, department, programme, skills, graduation year, verified identity and shared work. Students can enter academic details and enable discovery in My profile. Existing profiles are hidden by default; email, institution ID, private applications and remarks are excluded. **CGPA above 9** means strictly greater than 9.00, and missing grades are excluded only when a CGPA filter is active. Grades and skills are self-reported. The Shared work tab retains existing published previews.

## Updates on the phone

Starting with 1.1.0, the app checks this repository's public GitHub Releases on launch and when returning to the app. Users can also check under **Appearance & chat → App updates**. An available version offers Download update, then Install update. Android may ask the user to allow updates from Certiflow and always asks for installation confirmation. The installer verifies the download's SHA-256 checksum, package, version and signing certificate before handing it to Android.

Users on 1.0.0 need to install 1.1.0 or newer once to gain this feature. After that, publish a signed release to deliver changes through the app. Editing local files or pushing source alone does not publish an Android update. Devices must be online; app updates are not silently installed.

## Source map

| File or folder | Purpose |
| --- | --- |
| `web/index.html`, `web/styles.css` | Mobile layout, themes and content security policy |
| `web/app.js` | Authentication screens and role-specific application workflows |
| `web/api.js` | Validated Auth, REST, Storage and RPC calls; session refresh and native secure-store adapter |
| `web/student-discovery.js` | Search, combined filters and curated student profile previews |
| `web/updates.js` | Update banner and settings controls backed by the native updater |
| `web/assets/` | Existing Certiflow branding |
| `web/boot-check.js` | Helpful fallback for outdated Android WebView |
| `android/app/src/main/` | Android manifest, icon, styles and native host |
| `android/.../MainActivity.java` | Bundled-content-only WebView, safe external links, file chooser/save, Android Back handling |
| `android/.../SecureSessionStore.java` | Android Keystore encryption of the renewable sign-in credential |
| `android/.../AndroidUpdates.java`, `UpdateFileProvider.java` | Verified release downloads and Android installation handoff |
| `tests/` | API contract and browser workflow tests using isolated fixtures |
| `build-apk.ps1` | Compile, package, align, sign and verify the APK |
| `scripts/setup-android.ps1` | Download checksum-verified official Android tools |
| `scripts/publish-android.ps1` | Validate source, run tests, build and publish a signed GitHub release |
| `build/` | Ignored temporary build files and test screenshots |
| `.signing/` | Ignored private release key and Windows-protected password |

The JavaFX desktop code remains in `../src/`. Android uses a separate phone interface because JavaFX desktop windows cannot run directly on Android. Both clients rely on the existing database migrations in `../database/`.

## Build on Windows

Requirements: JDK 17 at `../.tools/jdk-17`, Node.js 22+ on PATH, PowerShell, and Google's Android SDK tools. The prepared project already has the JDK and SDK in `.tools/`. For a fresh checkout, install the JDK there and run `./mobile/scripts/setup-android.ps1` from the project root. The [Android SDK license](https://developer.android.com/studio/terms) applies to Google's build tools.

From `mobile/`, install the browser test dependency with `npm install --save-dev --save-exact playwright@1.62.1` and `npx playwright install chromium`, then run:

```powershell
node --test tests/api.test.mjs tests/session.test.mjs tests/ui.test.mjs
./tests/publish-release.test.ps1
./build-apk.ps1
```

For a prepared machine with a shared Playwright installation, set `PLAYWRIGHT_MODULE` to its `index.mjs` and `CHROME_PATH` to the browser executable before running tests. The tests never send fixture data to the real backend. `-SkipTests` is available only when the same source has already passed its tests.

The build uses the official `aapt2`, `javac`, `d8`, `zipalign` and `apksigner` tools directly. It does not require Android Studio, Gradle, a cloud build service or a paid account. The output includes a SHA-256 checksum. To change the app version, edit both `versionCode` and `versionName` in `android/app/src/main/AndroidManifest.xml` before rebuilding. All `tests/*.test.mjs` files and the isolated release-helper checks run automatically in the build.

## Publish a new Android update

Install the [official GitHub CLI](https://cli.github.com/) and run `gh auth login` as `Chiraag-Aggarwal`. Keep Node, Playwright/Chrome, the Android SDK and the existing private signing key available as described above. Apply required database migrations before releasing clients that depend on them; discovery requires `database/010_student_discovery.sql`.

Increase both manifest versions, review the changes, commit using the repository's human identity, and push that branch. From the repository root:

```powershell
# Validate the pushed source, run the full test suite and build without publishing:
./mobile/scripts/publish-android.ps1 -CheckOnly

# Build, validate and publish the APK plus its checksum:
./mobile/scripts/publish-android.ps1
# Optional release notes are appended with installation links and the exact source/hash:
./mobile/scripts/publish-android.ps1 -NotesFile C:\path\release-notes.md
```

The helper requires a clean worktree and a branch whose commit matches GitHub. It checks the APK version, established signing certificate and checksum, stages a draft, verifies uploaded asset hashes, then publishes `android-v<version>` as the latest stable release. It never creates commits or changes authorship. A matching unfinished draft can be retried using its locally recorded tested APK; unexpected or mismatched assets stop publication. Published releases and tags are never overwritten—use a new version for another change. The APK and checksum are the only uploaded files; signing credentials stay local.

## Signing and security

**Keep `.signing/` private and preserve it.** Android accepts updates only when they use the same signing key. The local password file uses Windows DPAPI and is tied to the Windows account/machine; arrange a secure, portable key/password backup before moving development to another computer. Never send this folder with the APK or commit it to GitHub.

Only the Supabase **publishable** key is bundled. It is intended for public clients. Row-level security and checked SQL functions enforce the real permissions; never replace it with a service-role/secret key. Profile editing excludes protected role/email fields. Private remarks remain separate from curated public sharing. External websites open in the phone's browser without the authenticated WebView or its native bridge.

Changes to the interface require a signed APK release, delivered by the in-app updater. Public share links continue to use the existing GitHub Pages viewer.

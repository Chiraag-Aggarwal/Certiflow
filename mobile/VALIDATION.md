# Android release validation

Validated on 30 November 2026 for `Certiflow-Android-1.0.0.apk`.

- **41 automated tests passed:** 22 API contract tests and 19 browser workflow/layout tests. Backend responses were mocked; no test accounts, messages, NOCs or remarks were written to the live database.
- Browser layouts checked at 320, 390 and 768 CSS pixels, including account verification, every role, projects with multiple attachments, assigned NOCs, private remarks, curated sharing, messaging, profile editing and founder-only admin controls.
- Signed APK installed and updated successfully on an Android 15 x86_64 emulator using Android System WebView 124.0.6367.219. Cold launch, text entry, keyboard resizing, account-creation navigation and native Back were checked. No fatal Android or uncaught JavaScript errors were observed.
- APK signature schemes v2/v3 and ZIP alignment verified. Final packaged web assets matched the tested source. Signing files and test fixtures were excluded from the APK.
- Existing Supabase Auth health endpoint returned HTTP 200. Real-user sign-in, email delivery, file picker/storage providers and all physical phone models were not independently tested in this release.

Evidence is kept locally in ignored `build/final-build.log`, `build/package.log` and `build/screenshots/`. The APK's current SHA-256 is in the adjacent `.apk.sha256` file under `../releases/`.

Android 8+ is the declared minimum. Phones need an updated Android System WebView/Chrome and internet access. This is a directly shareable APK, not a Play Store release.

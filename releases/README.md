# Android installer

[Download Certiflow-Android-1.1.0.apk](https://github.com/Chiraag-Aggarwal/Certiflow/releases/download/android-v1.1.0/Certiflow-Android-1.1.0.apk), or share the [Android release page](https://github.com/Chiraag-Aggarwal/Certiflow/releases/latest).

`mobile/build-apk.ps1` also saves the signed APK in this folder on the development PC.

Open it on the phone and follow Android's installation prompt. Users upgrading from 1.0.0 install this APK once over the existing app. From 1.1.0 onward, Certiflow offers published updates inside the app. Use **Appearance & chat → Check for updates** to check manually. Sign in with an existing Certiflow account. Internet is required; the desktop app does not need to be open.

The APK and checksum are attached to the GitHub Release rather than committed to source history. Source and build instructions are in `../mobile/README.md`. Do not share `mobile/.signing/`.

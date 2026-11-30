package com.certiflow.mobile;

import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Public release checks never use account tokens. Android always confirms installation. */
public final class AndroidUpdates {
    private static final String RELEASES =
            "https://api.github.com/repos/Chiraag-Aggarwal/Certiflow/releases?per_page=20";
    private static final String DOWNLOAD =
            "https://github.com/Chiraag-Aggarwal/Certiflow/releases/download/";
    private static final long MAX_APK = 100L * 1024 * 1024;
    private final Activity activity;
    private final WebView web;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final String version;
    private volatile JSONObject state;
    private volatile boolean busy, closed, pendingInstall;
    private volatile Release available;
    private volatile long checkedAt;
    private static final long CHECK_INTERVAL_MS = 6L * 60 * 60 * 1000;

    public AndroidUpdates(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
        String found = "1.1.0";
        try {
            found =
                    activity.getPackageManager()
                            .getPackageInfo(activity.getPackageName(), 0)
                            .versionName;
        } catch (Exception ignored) {
        }
        version = found;
        state = message("idle", "Check for the latest Android version.");
    }

    @JavascriptInterface
    public String state() {
        return state.toString();
    }

    @JavascriptInterface
    public synchronized void check(boolean manual) {
        if (closed || busy) return;
        if (!manual
                && ("ready".equals(state.optString("status"))
                        || "permission".equals(state.optString("status"))
                        || System.currentTimeMillis() - checkedAt < CHECK_INTERVAL_MS)) {
            emit(state);
            return;
        }
        busy = true;
        emit(message("checking", "Checking for updates…"));
        worker.execute(
                () -> {
                    try {
                        JSONArray releases =
                                new JSONArray(
                                        new String(
                                                read(RELEASES, 500_000), StandardCharsets.UTF_8));
                        Release candidate = null;
                        for (int i = 0; i < releases.length(); i++) {
                            JSONObject release = releases.getJSONObject(i);
                            if (release.optBoolean("draft") || release.optBoolean("prerelease"))
                                continue;
                            String tag = release.optString("tag_name");
                            if (!tag.matches("android-v[0-9]+\\.[0-9]+\\.[0-9]+")) continue;
                            String next = tag.substring(9);
                            if (compare(next, version) <= 0
                                    || (candidate != null && compare(next, candidate.version) <= 0))
                                continue;
                            String name = "Certiflow-Android-" + next + ".apk",
                                    url = "",
                                    digest = "",
                                    checksumUrl = "";
                            JSONArray assets = release.optJSONArray("assets");
                            if (assets == null) continue;
                            for (int j = 0; j < assets.length(); j++) {
                                JSONObject asset = assets.getJSONObject(j);
                                if (name.equals(asset.optString("name"))
                                        && asset.optLong("size") > 0
                                        && asset.optLong("size") <= MAX_APK) {
                                    url = asset.optString("browser_download_url");
                                    digest = asset.optString("digest").replaceFirst("^sha256:", "");
                                }
                                if ((name + ".sha256").equals(asset.optString("name")))
                                    checksumUrl = asset.optString("browser_download_url");
                            }
                            String expected = DOWNLOAD + tag + "/" + name;
                            if (!expected.equals(url)) continue;
                            if (!digest.matches("[a-fA-F0-9]{64}")) {
                                if (!(expected + ".sha256").equals(checksumUrl)) continue;
                                String checksum =
                                        new String(read(checksumUrl, 2048), StandardCharsets.UTF_8)
                                                .trim();
                                String[] fields = checksum.split("\\s+", 2);
                                if (fields.length != 2
                                        || !name.equals(fields[1].replaceFirst("^\\*", "")))
                                    continue;
                                digest = fields[0];
                            }
                            if (!digest.matches("[a-fA-F0-9]{64}")) continue;
                            candidate =
                                    new Release(
                                            next, url, digest.toLowerCase(java.util.Locale.ROOT));
                        }
                        available = candidate;
                        checkedAt = System.currentTimeMillis();
                        finish(
                                message(
                                        candidate == null ? "latest" : "available",
                                        candidate == null
                                                ? "You’re using the latest version."
                                                : "A new version of Certiflow is ready."));
                    } catch (Exception ex) {
                        finish(
                                message(
                                        "error",
                                        "Could not check for updates. Check your internet"
                                            + " connection and try again."));
                    }
                });
    }

    @JavascriptInterface
    public synchronized void download() {
        if (closed || busy || available == null) return;
        busy = true;
        Release selected = available;
        emit(message("downloading", "Downloading the update…"));
        worker.execute(
                () -> {
                    File folder = new File(activity.getCacheDir(), "updates"),
                            temporary = new File(folder, "download.part.apk"),
                            apk = new File(folder, "update.apk");
                    try {
                        if (!folder.isDirectory() && !folder.mkdirs())
                            throw new java.io.IOException();
                        HttpURLConnection connection = open(selected.url);
                        try (InputStream input = connection.getInputStream();
                                FileOutputStream output = new FileOutputStream(temporary)) {
                            long expected = connection.getContentLengthLong(),
                                    size = 0,
                                    lastUpdate = 0;
                            if (expected > MAX_APK) throw new java.io.IOException();
                            byte[] buffer = new byte[32768];
                            int count;
                            while ((count = input.read(buffer)) != -1) {
                                if (closed || Thread.currentThread().isInterrupted())
                                    throw new java.io.IOException();
                                size += count;
                                if (size > MAX_APK) throw new java.io.IOException();
                                output.write(buffer, 0, count);
                                if (System.currentTimeMillis() - lastUpdate > 400) {
                                    JSONObject progress =
                                            message("downloading", "Downloading the update…");
                                    progress.put(
                                            "progress",
                                            expected > 0
                                                    ? Math.min(99, (int) (100 * size / expected))
                                                    : -1);
                                    emit(progress);
                                    lastUpdate = System.currentTimeMillis();
                                }
                            }
                            output.getFD().sync();
                        } finally {
                            connection.disconnect();
                        }
                        if (!selected.hash.equals(hash(temporary))) throw new java.io.IOException();
                        verifyPackage(temporary, selected.version);
                        if (apk.exists() && !apk.delete()) throw new java.io.IOException();
                        if (!temporary.renameTo(apk)) throw new java.io.IOException();
                        finish(message("ready", "The update is verified and ready to install."));
                    } catch (Exception ex) {
                        temporary.delete();
                        finish(
                                message(
                                        "error",
                                        "The update could not be downloaded or verified. Please"
                                            + " check your connection and try again."));
                    }
                });
    }

    @JavascriptInterface
    public void install() {
        if (closed || busy || available == null) return;
        activity.runOnUiThread(
                () -> {
                    try {
                        verifyPackage(
                                new File(activity.getCacheDir(), "updates/update.apk"),
                                available.version);
                        if (!activity.getPackageManager().canRequestPackageInstalls()) {
                            pendingInstall = true;
                            emit(
                                    message(
                                            "permission",
                                            "Allow updates from Certiflow on the next screen, then"
                                                + " return to install."));
                            activity.startActivity(
                                    new Intent(
                                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                            Uri.parse("package:" + activity.getPackageName())));
                            return;
                        }
                        pendingInstall = false;
                        Uri uri = Uri.parse("content://com.certiflow.mobile.updates/update.apk");
                        activity.startActivity(
                                new Intent(Intent.ACTION_VIEW)
                                        .setDataAndType(
                                                uri, "application/vnd.android.package-archive")
                                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                        emit(
                                message(
                                        "ready",
                                        "Confirm the update in Android’s installer. Your account"
                                            + " and app data are kept."));
                    } catch (Exception ex) {
                        emit(
                                message(
                                        "error",
                                        "Android could not open this update. Download it again and"
                                            + " retry."));
                    }
                });
    }

    public void onResume() {
        if (pendingInstall) {
            pendingInstall = false;
            if (activity.getPackageManager().canRequestPackageInstalls()) install();
            else emit(message("ready", "Tap Install update when you’re ready."));
        } else {
            check(false);
        }
    }

    public void close() {
        closed = true;
        worker.shutdownNow();
    }

    private JSONObject message(String status, String text) {
        JSONObject result = new JSONObject();
        try {
            result.put("status", status).put("message", text).put("currentVersion", version);
            if (available != null) result.put("newVersion", available.version);
        } catch (Exception ignored) {
        }
        return result;
    }

    private synchronized void finish(JSONObject next) {
        busy = false;
        emit(next);
    }

    private void emit(JSONObject next) {
        state = next;
        if (closed) return;
        activity.runOnUiThread(
                () -> {
                    if (!closed)
                        web.evaluateJavascript(
                                "window.dispatchEvent(new CustomEvent('certiflow:update',{detail:"
                                        + next.toString()
                                        + "}))",
                                null);
                });
    }

    private static int compare(String a, String b) {
        String[] left = a.split("\\."), right = b.split("\\.");
        try {
            for (int i = 0; i < 3; i++) {
                int result = Integer.compare(Integer.parseInt(left[i]), Integer.parseInt(right[i]));
                if (result != 0) return result;
            }
        } catch (RuntimeException ex) {
            return 0;
        }
        return 0;
    }

    private static HttpURLConnection open(String address) throws Exception {
        Set<String> hosts =
                new HashSet<>(
                        Arrays.asList(
                                "api.github.com",
                                "github.com",
                                "release-assets.githubusercontent.com",
                                "objects.githubusercontent.com"));
        URL url = new URL(address);
        for (int count = 0; count < 6; count++) {
            if (!"https".equals(url.getProtocol())
                    || !hosts.contains(url.getHost())
                    || url.getUserInfo() != null) throw new java.io.IOException();
            HttpURLConnection connection = (HttpURLConnection) url.openConnection();
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestProperty("User-Agent", "Certiflow-Android");
            connection.setRequestProperty(
                    "Accept",
                    "api.github.com".equals(url.getHost()) ? "application/vnd.github+json" : "*/*");
            int status = connection.getResponseCode();
            if (status >= 300 && status < 400) {
                String location = connection.getHeaderField("Location");
                connection.disconnect();
                url = new URL(url, location);
                continue;
            }
            if (status != 200) {
                connection.disconnect();
                throw new java.io.IOException();
            }
            return connection;
        }
        throw new java.io.IOException();
    }

    private static byte[] read(String address, int limit) throws Exception {
        HttpURLConnection connection = open(address);
        try (InputStream input = connection.getInputStream();
                ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int n;
            while ((n = input.read(buffer)) != -1) {
                if (output.size() + n > limit) throw new java.io.IOException();
                output.write(buffer, 0, n);
            }
            return output.toByteArray();
        } finally {
            connection.disconnect();
        }
    }

    private static String hash(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[32768];
            int n;
            while ((n = input.read(buffer)) != -1) digest.update(buffer, 0, n);
        }
        StringBuilder result = new StringBuilder();
        for (byte value : digest.digest())
            result.append(String.format(java.util.Locale.ROOT, "%02x", value & 255));
        return result.toString();
    }

    private void verifyPackage(File file, String expectedVersion) throws Exception {
        PackageManager manager = activity.getPackageManager();
        int flags =
                Build.VERSION.SDK_INT >= 28
                        ? PackageManager.GET_SIGNING_CERTIFICATES
                        : PackageManager.GET_SIGNATURES;
        PackageInfo incoming = manager.getPackageArchiveInfo(file.getAbsolutePath(), flags),
                installed = manager.getPackageInfo(activity.getPackageName(), flags);
        if (incoming == null
                || !activity.getPackageName().equals(incoming.packageName)
                || !expectedVersion.equals(incoming.versionName)
                || incoming.versionCode <= installed.versionCode) throw new java.io.IOException();
        Signature[] theirs =
                Build.VERSION.SDK_INT >= 28
                        ? incoming.signingInfo.getApkContentsSigners()
                        : incoming.signatures;
        Signature[] ours =
                Build.VERSION.SDK_INT >= 28
                        ? installed.signingInfo.getApkContentsSigners()
                        : installed.signatures;
        if (theirs == null
                || ours == null
                || theirs.length == 0
                || ours.length == 0
                || !new HashSet<>(Arrays.asList(theirs)).equals(new HashSet<>(Arrays.asList(ours))))
            throw new java.io.IOException();
    }

    private static final class Release {
        final String version, url, hash;

        Release(String version, String url, String hash) {
            this.version = version;
            this.url = url;
            this.hash = hash;
        }
    }
}

package com.certiflow.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

/** The WebView hosts bundled app code only; external sites never receive the native bridge. */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/index.html";
    private static final int PICK_FILE = 101;
    private static final int SAVE_FILE = 102;
    private WebView web;
    private ValueCallback<Uri[]> pendingPicker;
    private byte[] pendingDownload;
    private AndroidUpdates updates;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(247, 248, 242));
        web = new WebView(this);
        updates = new AndroidUpdates(this, web);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        // Keep content clear of status/navigation bars and the onscreen keyboard on Android 16.
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : insets.consumeSystemWindowInsets();
        });
        root.requestApplyInsets();
        web.setBackgroundColor(Color.rgb(247, 248, 242));
        WebView.setWebContentsDebuggingEnabled(false);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // Appearance preferences only; credentials use the Keystore bridge.
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true); // Android's document picker supplies content URIs.
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        web.addJavascriptInterface(new NativeFiles(), "CertiflowNative");
        web.addJavascriptInterface(new SecureSessionStore(this), "CertiflowSession");
        web.addJavascriptInterface(updates, "CertiflowUpdates");
        web.setWebViewClient(new LocalClient());
        web.setWebChromeClient(new Chrome());
        web.loadUrl(START);
    }

    private static boolean isApp(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost())
            && uri.getPort() == -1 && uri.getUserInfo() == null;
    }

    private final class LocalClient extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (!isApp(uri)) return null;
            String path = uri.getPath();
            // A strict path check prevents local-path traversal; missing resources never go to the network.
            if (path == null || !path.matches("/[A-Za-z0-9_./-]+") || path.contains("..")) return missing();
            String asset = path.equals("/") ? "index.html" : path.substring(1);
            try {
                String mime = asset.endsWith(".html") ? "text/html" : asset.endsWith(".js") ? "text/javascript"
                    : asset.endsWith(".css") ? "text/css" : asset.endsWith(".png") ? "image/png"
                    : asset.endsWith(".gif") ? "image/gif" : asset.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream";
                return new WebResourceResponse(mime, "UTF-8", 200, "OK",
                    Collections.singletonMap("Cache-Control", "no-store"), getAssets().open("web/" + asset));
            } catch (IOException ex) { return missing(); }
        }
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (isApp(request.getUrl())) return false;
            if (request.isForMainFrame()) openExternal(request.getUrl());
            return true;
        }
        @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
            Uri uri = Uri.parse(url);
            if (isApp(uri)) return false;
            openExternal(uri);
            return true;
        }
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not found", Collections.emptyMap(),
            new ByteArrayInputStream("Not found".getBytes(StandardCharsets.UTF_8)));
    }

    private void openExternal(Uri uri) {
        String scheme = uri.getScheme();
        if (!("https".equals(scheme) || "http".equals(scheme)) || uri.getHost() == null || uri.getUserInfo() != null) return;
        runOnUiThread(() -> {
            try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
            catch (ActivityNotFoundException ex) { toast("Install a browser to open this link."); }
        });
    }

    private final class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (pendingPicker != null) pendingPicker.onReceiveValue(null);
            pendingPicker = callback;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain"});
            try { startActivityForResult(intent, PICK_FILE); return true; }
            catch (ActivityNotFoundException ex) {
                pendingPicker = null;
                callback.onReceiveValue(null);
                toast("No file picker is available on this device.");
                return true;
            }
        }
        @Override public boolean onCreateWindow(WebView view, boolean dialog, boolean userGesture, Message result) {
            if (!userGesture) return false;
            // This transient WebView has no bridge or JavaScript and never displays remote content.
            WebView popup = new WebView(MainActivity.this);
            popup.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView child, WebResourceRequest request) {
                    openExternal(request.getUrl()); child.destroy(); return true;
                }
                @Override public boolean shouldOverrideUrlLoading(WebView child, String url) {
                    openExternal(Uri.parse(url)); child.destroy(); return true;
                }
            });
            ((WebView.WebViewTransport) result.obj).setWebView(popup);
            result.sendToTarget();
            return true;
        }
    }

    /** Downloads go through Android's Save dialog; the app requests no broad storage permission. */
    private final class NativeFiles {
        @JavascriptInterface public void saveFile(String name, String mime, String encoded) {
            if (encoded == null || encoded.length() > 36_000_000) { toast("This file is too large to save."); return; }
            final byte[] bytes;
            try { bytes = Base64.decode(encoded, Base64.DEFAULT); }
            catch (IllegalArgumentException ex) { toast("The file could not be decoded."); return; }
            if (bytes.length > 25 * 1024 * 1024) { toast("Files must be 25 MB or smaller."); return; }
            final String safeName = name == null ? "Certiflow-file" : name.replaceAll("[\\\\/\\p{Cntrl}]", "_");
            final String safeMime = mime != null && mime.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+") ? mime : "application/octet-stream";
            runOnUiThread(() -> {
                if (pendingDownload != null) { toast("Finish saving the previous file first."); return; }
                pendingDownload = bytes;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(safeMime).putExtra(Intent.EXTRA_TITLE, safeName), SAVE_FILE);
                } catch (ActivityNotFoundException ex) { pendingDownload = null; toast("No document saver is available."); }
            });
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == PICK_FILE && pendingPicker != null) {
            Uri[] selected = null;
            if (result == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    selected = new Uri[count];
                    for (int i = 0; i < count; i++) selected[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) selected = new Uri[]{data.getData()};
            }
            pendingPicker.onReceiveValue(selected);
            pendingPicker = null;
        }
        if (code == SAVE_FILE) {
            byte[] bytes = pendingDownload;
            pendingDownload = null;
            if (result == RESULT_OK && data != null && data.getData() != null && bytes != null) {
                Uri destination = data.getData();
                new Thread(() -> {
                    try (OutputStream output = getContentResolver().openOutputStream(destination)) {
                        if (output == null) throw new IOException();
                        output.write(bytes);
                        toast("File saved.");
                    } catch (IOException ex) { toast("Could not save the file. Please try again."); }
                }, "certiflow-file-save").start();
            }
        }
    }

    private void toast(String message) { runOnUiThread(() -> Toast.makeText(this, message, Toast.LENGTH_LONG).show()); }

    @Override public void onBackPressed() {
        web.evaluateJavascript("Boolean(window.certiflowBack && window.certiflowBack())", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }
    @Override protected void onPause() { super.onPause(); if (web != null) web.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); if (updates != null) updates.onResume(); }
    @Override protected void onDestroy() {
        if (pendingPicker != null) pendingPicker.onReceiveValue(null);
        pendingDownload = null;
        if (updates != null) updates.close();
        if (web != null) { web.removeJavascriptInterface("CertiflowNative"); web.removeJavascriptInterface("CertiflowSession"); web.removeJavascriptInterface("CertiflowUpdates"); web.destroy(); }
        super.onDestroy();
    }
}

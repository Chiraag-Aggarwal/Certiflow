package com.certiflow.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.JavascriptInterface;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Refresh credentials are encrypted with a non-exportable Android Keystore key. */
public final class SecureSessionStore {
    private static final String ALIAS = "certiflow.saved-session.v1";
    private static final String PROJECT = "https://eudohdwwzaqotjxiehqe.supabase.co";
    private final SharedPreferences preferences;

    public SecureSessionStore(Context context) {
        preferences = context.getSharedPreferences("secure-session", Context.MODE_PRIVATE);
    }

    @JavascriptInterface
    public synchronized String loadSession() {
        String stored = preferences.getString("ciphertext", null);
        if (stored == null) return null;
        try {
            JSONObject envelope = new JSONObject(stored);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(
                    Cipher.DECRYPT_MODE,
                    key(),
                    new GCMParameterSpec(
                            128, Base64.decode(envelope.getString("iv"), Base64.NO_WRAP)));
            cipher.updateAAD(PROJECT.getBytes(StandardCharsets.UTF_8));
            String value =
                    new String(
                            cipher.doFinal(
                                    Base64.decode(envelope.getString("data"), Base64.NO_WRAP)),
                            StandardCharsets.UTF_8);
            validate(value);
            return value;
        } catch (Exception ex) {
            preferences.edit().remove("ciphertext").commit();
            return null;
        }
    }

    @JavascriptInterface
    public synchronized boolean saveSession(String value) {
        try {
            validate(value);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            cipher.updateAAD(PROJECT.getBytes(StandardCharsets.UTF_8));
            byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
            JSONObject envelope =
                    new JSONObject()
                            .put("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                            .put("data", Base64.encodeToString(encrypted, Base64.NO_WRAP));
            // commit is atomic and synchronous, so token rotation completes only after durable
            // storage.
            return preferences.edit().putString("ciphertext", envelope.toString()).commit();
        } catch (Exception ex) {
            return false;
        }
    }

    @JavascriptInterface
    public synchronized boolean clearSession() {
        return preferences.edit().remove("ciphertext").commit();
    }

    private static void validate(String value) throws Exception {
        if (value == null || value.length() > 16384) throw new IllegalArgumentException();
        JSONObject record = new JSONObject(value);
        if (record.length() != 4
                || record.getInt("version") != 1
                || !PROJECT.equals(record.getString("project"))
                || !record.getString("subject")
                        .matches(
                                "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
                || record.getString("refresh_token").isEmpty()
                || record.getString("refresh_token").length() > 4096)
            throw new IllegalArgumentException();
    }

    private static SecretKey key() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (store.containsAlias(ALIAS))
            return ((KeyStore.SecretKeyEntry) store.getEntry(ALIAS, null)).getSecretKey();
        KeyGenerator generator =
                KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(
                new KeyGenParameterSpec.Builder(
                                ALIAS,
                                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                        .setKeySize(256)
                        .setRandomizedEncryptionRequired(true)
                        .build());
        return generator.generateKey();
    }
}

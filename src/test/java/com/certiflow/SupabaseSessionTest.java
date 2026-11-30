package com.certiflow;

import static org.junit.jupiter.api.Assertions.*;

import com.google.gson.*;
import com.sun.net.httpserver.HttpServer;

import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.net.*;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

class SupabaseSessionTest {
    private static final String ID = "11111111-1111-4111-8111-111111111111";
    @TempDir Path directory;

    static final class MemoryStore implements SessionStore {
        volatile String saved;

        public boolean supported() {
            return true;
        }

        public boolean exists() {
            return saved != null;
        }

        public String load() {
            return saved;
        }

        public void save(String value) {
            saved = value;
        }

        public void clear() {
            saved = null;
        }
    }

    static final class Fixture implements AutoCloseable {
        final HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        final MemoryStore store = new MemoryStore();
        volatile int tokenStatus = 200, refreshes;
        volatile boolean shortSession, verified = true;
        volatile String subject = ID;
        volatile CountDownLatch entered, release;

        Fixture() throws IOException {
            server.createContext(
                    "/",
                    ex -> {
                        String path = ex.getRequestURI().toString();
                        ex.getRequestBody().readAllBytes();
                        String result = "{}";
                        int status = 200;
                        if (path.startsWith("/auth/v1/token")) {
                            boolean refreshing = path.contains("refresh_token");
                            if (refreshing) {
                                refreshes++;
                                if (entered != null) entered.countDown();
                                if (release != null)
                                    try {
                                        release.await(5, TimeUnit.SECONDS);
                                    } catch (InterruptedException ignored) {
                                        Thread.currentThread().interrupt();
                                    }
                                status = tokenStatus;
                            }
                            result =
                                    "{\"access_token\":\"fixture-access\",\"refresh_token\":\"fixture-refresh-"
                                            + refreshes
                                            + "\",\"expires_in\":"
                                            + (shortSession ? 1 : 3600)
                                            + ",\"user\":{\"id\":\""
                                            + subject
                                            + "\",\"email_confirmed_at\":"
                                            + (verified ? "\"2026-11-01T00:00:00Z\"" : "null")
                                            + "}}";
                        }
                        byte[] bytes = result.getBytes(StandardCharsets.UTF_8);
                        ex.sendResponseHeaders(status, bytes.length);
                        ex.getResponseBody().write(bytes);
                        ex.close();
                    });
            server.start();
        }

        SupabaseApi client() {
            return new SupabaseApi(
                    URI.create("http://127.0.0.1:" + server.getAddress().getPort()),
                    "fixture-key",
                    HttpClient.newHttpClient(),
                    store);
        }

        public void close() {
            server.stop(0);
        }
    }

    @Test
    void savesOnlyRenewableCredentialAndRestoresVerifiedIdentity() throws Exception {
        try (Fixture f = new Fixture()) {
            f.client().signIn("fixture@example.invalid", "not-persisted");
            JsonObject saved = JsonParser.parseString(f.store.saved).getAsJsonObject();
            assertEquals(Set.of("version", "project", "subject", "refresh_token"), saved.keySet());
            assertFalse(f.store.saved.contains("fixture-access"));
            assertFalse(f.store.saved.contains("not-persisted"));
            SupabaseApi reopened = f.client();
            assertTrue(reopened.restoreSession());
            assertEquals(ID, reopened.userId());
            assertTrue(f.store.saved.contains("fixture-refresh-1"));
        }
    }

    @Test
    void temporaryOutagePreservesSavedCredentialForRetry() throws Exception {
        try (Fixture f = new Fixture()) {
            f.client().signIn("fixture@example.invalid", "fixture-password");
            f.tokenStatus = 503;
            SupabaseApi reopened = f.client();
            assertThrows(IOException.class, reopened::restoreSession);
            assertTrue(reopened.hasSavedSession());
            f.tokenStatus = 200;
            assertTrue(reopened.restoreSession());
        }
    }

    @Test
    void revokedSessionAndChangedIdentityAreForgotten() throws Exception {
        try (Fixture f = new Fixture()) {
            f.client().signIn("fixture@example.invalid", "fixture-password");
            f.tokenStatus = 400;
            assertFalse(f.client().restoreSession());
            assertNull(f.store.saved);
            f.tokenStatus = 200;
            f.client().signIn("fixture@example.invalid", "fixture-password");
            f.subject = "22222222-2222-4222-8222-222222222222";
            assertFalse(f.client().restoreSession());
            assertNull(f.store.saved);
        }
    }

    @Test
    void optOutAndSignOutRemoveTheDeviceCredential() throws Exception {
        try (Fixture f = new Fixture()) {
            SupabaseApi api = f.client();
            api.signIn("fixture@example.invalid", "fixture-password");
            api.signIn("fixture@example.invalid", "fixture-password", false);
            assertNull(f.store.saved);
            api.signIn("fixture@example.invalid", "fixture-password");
            api.signOut();
            assertNull(f.store.saved);
            assertNull(api.userId());
        }
    }

    @Test
    void forgettingDeviceWhileRenewalRunsCannotRepersistIt() throws Exception {
        try (Fixture f = new Fixture()) {
            f.shortSession = true;
            SupabaseApi api = f.client();
            api.signIn("fixture@example.invalid", "fixture-password");
            f.entered = new CountDownLatch(1);
            f.release = new CountDownLatch(1);
            var work =
                    CompletableFuture.runAsync(
                            () -> {
                                try {
                                    api.json("GET", "/rest/v1/profiles", null, true);
                                } catch (IOException ex) {
                                    throw new CompletionException(ex);
                                }
                            });
            assertTrue(f.entered.await(3, TimeUnit.SECONDS));
            api.forgetSavedSession();
            assertNull(f.store.saved);
            f.release.countDown();
            work.get(5, TimeUnit.SECONDS);
            assertNull(f.store.saved);
        }
    }

    @Test
    void windowsStoreEncryptsAndAtomicallyReplacesCredentials() throws Exception {
        Assumptions.assumeTrue(
                System.getProperty("os.name").toLowerCase(Locale.ROOT).startsWith("windows"));
        SessionStore store = SessionStore.desktop(directory);
        String value = "{\"fixture\":\"" + "local-test-only-".repeat(250) + "\"}";
        store.save(value);
        assertEquals(value, store.load());
        byte[] first = Files.readAllBytes(directory.resolve("saved-session.bin"));
        assertFalse(new String(first, StandardCharsets.UTF_8).contains("local-test-only"));
        store.save(value);
        assertEquals(value, store.load());
        assertFalse(
                Arrays.equals(first, Files.readAllBytes(directory.resolve("saved-session.bin"))));
        store.clear();
        assertFalse(store.exists());
    }
}

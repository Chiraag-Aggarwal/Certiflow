package com.certiflow;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Base64;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

/** Stores only the renewable session credential, never passwords or cached profiles. */
interface SessionStore {
    boolean supported();

    boolean exists();

    String load() throws IOException;

    void save(String value) throws IOException;

    void clear() throws IOException;

    SessionStore NONE =
            new SessionStore() {
                public boolean supported() {
                    return false;
                }

                public boolean exists() {
                    return false;
                }

                public String load() {
                    return null;
                }

                public void save(String value) {}

                public void clear() {}
            };

    static SessionStore desktop(Path directory) {
        return System.getProperty("os.name", "").toLowerCase(Locale.ROOT).startsWith("windows")
                ? new WindowsSessionStore(directory.resolve("saved-session.bin"))
                : NONE;
    }
}

/** DPAPI binds ciphertext to the current Windows account. Secrets travel over stdin only. */
final class WindowsSessionStore implements SessionStore {
    private final Path file;

    WindowsSessionStore(Path file) {
        this.file = file.toAbsolutePath().normalize();
    }

    public boolean supported() {
        return true;
    }

    public synchronized boolean exists() {
        return Files.isRegularFile(file);
    }

    public synchronized String load() throws IOException {
        if (!exists()) return null;
        if (Files.size(file) > 65536) {
            clear();
            return null;
        }
        return new String(crypt(Files.readAllBytes(file), false), StandardCharsets.UTF_8);
    }

    public synchronized void save(String value) throws IOException {
        if (value == null || value.length() > 16384)
            throw new IOException("Invalid saved session.");
        byte[] protectedBytes = crypt(value.getBytes(StandardCharsets.UTF_8), true);
        Files.createDirectories(file.getParent());
        Path temporary = Files.createTempFile(file.getParent(), ".session-", ".tmp");
        try {
            Files.write(temporary, protectedBytes);
            try {
                Files.move(
                        temporary,
                        file,
                        StandardCopyOption.REPLACE_EXISTING,
                        StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException ex) {
                Files.move(temporary, file, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temporary);
        }
    }

    public synchronized void clear() throws IOException {
        Files.deleteIfExists(file);
    }

    private static byte[] crypt(byte[] value, boolean protect) throws IOException {
        String script =
                "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;"
                        + "$inputBytes=[Convert]::FromBase64String([Console]::In.ReadToEnd());"
                        + "$entropy=[Text.Encoding]::UTF8.GetBytes('Certiflow saved sign-in v1');"
                        + "$result=[Security.Cryptography.ProtectedData]::"
                        + (protect ? "Protect" : "Unprotect")
                        + "($inputBytes,$entropy,[Security.Cryptography.DataProtectionScope]::CurrentUser);"
                        + "[Console]::Out.Write([Convert]::ToBase64String($result));";
        Path powershell =
                Path.of(
                        System.getenv().getOrDefault("SystemRoot", "C:\\Windows"),
                        "System32",
                        "WindowsPowerShell",
                        "v1.0",
                        "powershell.exe");
        Process process =
                new ProcessBuilder(
                                powershell.toString(),
                                "-NoLogo",
                                "-NoProfile",
                                "-NonInteractive",
                                "-WindowStyle",
                                "Hidden",
                                "-Command",
                                script)
                        .redirectError(ProcessBuilder.Redirect.DISCARD)
                        .start();
        var outputReader =
                java.util.concurrent.CompletableFuture.supplyAsync(
                        () -> {
                            try {
                                return process.getInputStream().readNBytes(131072);
                            } catch (IOException ex) {
                                throw new java.util.concurrent.CompletionException(ex);
                            }
                        });
        try {
            try (var input = process.getOutputStream()) {
                input.write(Base64.getEncoder().encode(value));
            }
            if (!process.waitFor(15, TimeUnit.SECONDS)) {
                process.destroyForcibly();
                throw new IOException("Windows secure storage did not respond.");
            }
            byte[] output = outputReader.get(2, TimeUnit.SECONDS);
            if (process.exitValue() != 0)
                throw new IOException("Windows could not access secure sign-in storage.");
            return Base64.getDecoder().decode(new String(output, StandardCharsets.US_ASCII).trim());
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            process.destroyForcibly();
            throw new IOException("Secure storage was interrupted.", ex);
        } catch (java.util.concurrent.ExecutionException
                | java.util.concurrent.TimeoutException ex) {
            throw new IOException("Windows secure storage could not be read.", ex);
        } catch (IllegalArgumentException ex) {
            throw new IOException("Windows returned invalid secure storage data.", ex);
        } finally {
            process.destroy();
        }
    }
}

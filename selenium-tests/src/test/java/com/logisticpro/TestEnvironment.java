package com.logisticpro;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import org.bson.Document;

final class TestEnvironment {
    static final String FRONTEND_URL = System.getenv().getOrDefault("TEST_FRONTEND_URL", "http://localhost:5173").replaceFirst("/$", "");

    private static final HttpClient HTTP = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
        .followRedirects(HttpClient.Redirect.NEVER).connectTimeout(Duration.ofSeconds(5)).build();

    private TestEnvironment() {}

    static String mongoUri() {
        String uri = System.getenv("TEST_MONGODB_URI");
        if (uri == null || !uri.matches("mongodb://(localhost|127\\.0\\.0\\.1):[0-9]+/logisticpro_test_[a-z0-9_]+")) {
            throw new IllegalStateException("Set TEST_MONGODB_URI to an isolated loopback database");
        }
        return uri;
    }

    static void verify() {
        mongoUri();
        URI target = URI.create(FRONTEND_URL);
        if (!("localhost".equals(target.getHost()) || "127.0.0.1".equals(target.getHost()))
            || !("http".equals(target.getScheme()) || "https".equals(target.getScheme()))
            || !FRONTEND_URL.equals(target.getScheme() + "://" + target.getHost() +
                (target.getPort() >= 0 ? ":" + target.getPort() : ""))) {
            throw new IllegalStateException("Selenium requires a loopback frontend");
        }
        var request = HttpRequest.newBuilder(target.resolve("/api/healthz")).timeout(Duration.ofSeconds(5)).build();
        try {
            var response = HTTP.send(request, HttpResponse.BodyHandlers.ofString());
            Document health = response.statusCode() == 200 ? Document.parse(response.body()) : new Document();
            if (!health.getBoolean("isolatedTest", false) || !health.getBoolean("ready", false)) {
                throw new IllegalStateException("The backend must run in isolated test mode");
            }
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Test environment check interrupted", error);
        } catch (IOException error) {
            throw new IllegalStateException("The isolated test backend could not be reached", error);
        }
    }

    static void registerFixture(String email, String password) throws IOException, InterruptedException {
        verify();
        if (!email.matches("[a-z0-9_-]+@example\\.test")) throw new IllegalArgumentException("Use a synthetic fixture email");
        String body = new Document("email", email).append("password", password).toJson();
        var request = HttpRequest.newBuilder(URI.create(FRONTEND_URL + "/api/user/register"))
            .timeout(Duration.ofSeconds(5)).header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(body)).build();
        if (HTTP.send(request, HttpResponse.BodyHandlers.discarding()).statusCode() != 201) {
            throw new IllegalStateException("Could not register the isolated sign-in fixture");
        }
    }

    static String recoveryLink(String email) throws Exception {
        String mailbox = System.getenv("RECOVERY_MAILBOX_DIR");
        if (mailbox == null) throw new IllegalStateException("RECOVERY_MAILBOX_DIR is required");
        var digest = MessageDigest.getInstance("SHA-256");
        String fileName = HexFormat.of().formatHex(digest.digest(email.getBytes(StandardCharsets.UTF_8))) + ".json";
        Path message = Path.of(mailbox).resolve(fileName);
        for (int attempt = 0; attempt < 60; attempt++) {
            if (Files.exists(message)) {
                String link = Document.parse(Files.readString(message)).getString("url");
                URI target = URI.create(link);
                URI origin = URI.create(FRONTEND_URL);
                if (!target.getScheme().equals(origin.getScheme()) || !target.getAuthority().equals(origin.getAuthority())) {
                    throw new IllegalStateException("Mailbox link points outside the test app");
                }
                return link;
            }
            Thread.sleep(100);
        }
        throw new IllegalStateException("Recovery email did not arrive");
    }
}

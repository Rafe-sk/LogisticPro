package com.logisticpro;

import org.bson.Document;
import org.openqa.selenium.By;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.testng.annotations.Test;

import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.concurrent.TimeUnit;

public class CoordinationTest extends BaseTest {
    private By button(String label) {
        return By.xpath("//button[normalize-space(.)='" + label + "']");
    }

    private void login(Document account, String destination) {
        driver.manage().deleteAllCookies();
        driver.get(FRONTEND_URL + "/login");
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.id("login-email"))).sendKeys(account.getString("email"));
        driver.findElement(By.id("login-password")).sendKeys(account.getString("password"));
        clickWhenReady(By.id("login-btn"));
        wait.until(ExpectedConditions.not(ExpectedConditions.urlContains("/login")));
        driver.get(FRONTEND_URL + destination);
    }

    @Test
    public void riderRequestAppearsInTheOriginManagersInboxAndQueue() throws Exception {
        String backend = System.getenv("TEST_BACKEND_DIR");
        if (backend == null || !"1".equals(System.getenv("TEST_LIFECYCLE"))) {
            throw new IllegalStateException("Run CoordinationTest in the isolated demo lifecycle profile");
        }
        Process process = new ProcessBuilder("node", "scripts/lifecycle-fixture.js", "--prepare")
            .directory(Path.of(backend).toFile()).redirectError(ProcessBuilder.Redirect.DISCARD).start();
        if (!process.waitFor(30, TimeUnit.SECONDS)) {
            process.destroyForcibly();
            throw new IllegalStateException("The isolated lifecycle fixture timed out");
        }
        if (process.exitValue() != 0) throw new IllegalStateException("Could not prepare the isolated lifecycle fixture");
        Document fixture = Document.parse(new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8));
        login(fixture.get("rider", Document.class), "/agent?shipment=" + fixture.getString("orderID"));
        for (String label : new String[] {
            "Start pickup", "Arrived at pickup", "Mark parcel collected",
            "Start trip to origin hub", "Arrived at hub", "Request hub handover"
        }) clickWhenReady(button(label));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.xpath("//*[contains(text(),'Waiting for the hub to confirm')]")));

        login(fixture.get("originManager", Document.class), "/hub");
        clickWhenReady(By.cssSelector("button[aria-label='Notifications (1 unread)']"));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.xpath("//strong[text()='Parcel awaiting receipt']")));
        clickWhenReady(By.linkText("View shipment"));
        wait.until(ExpectedConditions.urlContains("tab=receive"));
        clickWhenReady(button("Verify receipt"));
        clickWhenReady(By.cssSelector("form[aria-label='Verify shipment handover'] input[type=checkbox]"));
        clickWhenReady(button("Accept parcel"));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.xpath("//*[text()='Parcel receipt recorded.']")));

        login(fixture.get("rider", Document.class), "/agent?shipment=" + fixture.getString("orderID"));
        clickWhenReady(By.cssSelector("button[aria-label^='Notifications (']"));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.xpath("//strong[text()='Parcel accepted']")));
    }
}

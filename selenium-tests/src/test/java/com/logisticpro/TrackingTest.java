package com.logisticpro;

import org.openqa.selenium.By;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.testng.Assert;
import org.testng.annotations.Test;

public class TrackingTest extends BaseTest {

    private final String TEST_EMAIL = "selenium_track_" + java.util.UUID.randomUUID() + "@example.test";
    private final String TEST_PASSWORD = java.util.UUID.randomUUID().toString();

    @Test
    public void testTrackingFlow() {
        // Register and quick profile
        driver.get(FRONTEND_URL + "/register");
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector("input[name='email']"))).sendKeys(TEST_EMAIL);
        driver.findElement(By.cssSelector("input[name='password']")).sendKeys(TEST_PASSWORD);
        wait.until(ExpectedConditions.elementToBeClickable(By.id("register-btn"))).click();
        wait.until(ExpectedConditions.urlContains("/profileSetup"));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector("input[name='name']"))).sendKeys("Tracker");
        driver.findElement(By.cssSelector("input[name='phone']")).sendKeys("9009009000");
        clickWhenReady(By.id("profile-submit"));

        // Create order
        clickWhenReady(By.id("dashboard-create-order"));
        wait.until(ExpectedConditions.urlContains("/pickup"));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.id("pickup-contact"))).sendKeys("9000000001");
        driver.findElement(By.id("pickup-address")).sendKeys("1 Track Ln");
        driver.findElement(By.id("pickup-city")).sendKeys("City");
        driver.findElement(By.id("pickup-pincode")).sendKeys("400001");
        driver.findElement(By.id("pickup-state")).sendKeys("State");
        clickWhenReady(By.id("pickup-next-btn"));

        wait.until(ExpectedConditions.visibilityOfElementLocated(By.id("delivery-contact"))).sendKeys("9000000002");
        driver.findElement(By.id("delivery-address")).sendKeys("2 Track Ave");
        driver.findElement(By.id("delivery-city")).sendKeys("City");
        driver.findElement(By.id("delivery-pincode")).sendKeys("400002");
        driver.findElement(By.id("delivery-state")).sendKeys("State");
        clickWhenReady(By.id("delivery-next-btn"));

        wait.until(ExpectedConditions.visibilityOfElementLocated(By.id("parcel-weight"))).sendKeys("0.5");
        clickWhenReady(By.id("parcel-next-btn"));

        clickWhenReady(By.id("submit-payment-btn"));
        String reference = wait.until(ExpectedConditions.visibilityOfElementLocated(
            By.cssSelector("a[href*='/tracking?id=TRK']"))).getText();
        Assert.assertTrue(reference.startsWith("TRK"), "Tracking reference should be present");

        driver.manage().deleteAllCookies();
        driver.get(FRONTEND_URL + "/");
        var input = wait.until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector("#tracking-reference")));
        input.sendKeys(reference);
        input.submit();
        wait.until(ExpectedConditions.urlContains("/tracking"));
        var result = By.cssSelector("section[aria-label='Tracking reference and status']");
        wait.until(ExpectedConditions.textToBePresentInElementLocated(result, reference));
        Assert.assertTrue(driver.findElement(result).getText().contains("Confirmed"), "Tracking should show recorded status");
    }
}

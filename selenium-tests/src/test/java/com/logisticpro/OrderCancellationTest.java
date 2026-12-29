package com.logisticpro;

import org.openqa.selenium.By;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.testng.annotations.Test;

public class OrderCancellationTest extends BaseTest {

    private final String TEST_EMAIL = "selenium_cancel_" + java.util.UUID.randomUUID() + "@example.test";
    private final String TEST_PASSWORD = java.util.UUID.randomUUID().toString();

    @Test
    public void testCancelOrderFromProfile() {
        // Register + profile
        driver.get(FRONTEND_URL + "/register");
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector("input[name='email']"))).sendKeys(TEST_EMAIL);
        driver.findElement(By.cssSelector("input[name='password']")).sendKeys(TEST_PASSWORD);
        wait.until(ExpectedConditions.elementToBeClickable(By.id("register-btn"))).click();
        wait.until(ExpectedConditions.urlContains("/profileSetup"));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector("input[name='name']"))).sendKeys("Canceller");
        driver.findElement(By.cssSelector("input[name='phone']")).sendKeys("9009009000");
        clickWhenReady(By.id("profile-submit"));

        // Create order
        clickWhenReady(By.id("dashboard-create-order"));
        wait.until(ExpectedConditions.urlContains("/pickup"));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.id("pickup-contact"))).sendKeys("9001110001");
        driver.findElement(By.id("pickup-address")).sendKeys("Cancel St 1");
        driver.findElement(By.id("pickup-city")).sendKeys("City");
        driver.findElement(By.id("pickup-pincode")).sendKeys("400001");
        driver.findElement(By.id("pickup-state")).sendKeys("State");
        clickWhenReady(By.id("pickup-next-btn"));

        wait.until(ExpectedConditions.visibilityOfElementLocated(By.id("delivery-contact"))).sendKeys("9001110002");
        driver.findElement(By.id("delivery-address")).sendKeys("Cancel Ave 2");
        driver.findElement(By.id("delivery-city")).sendKeys("City");
        driver.findElement(By.id("delivery-pincode")).sendKeys("400002");
        driver.findElement(By.id("delivery-state")).sendKeys("State");
        clickWhenReady(By.id("delivery-next-btn"));

        wait.until(ExpectedConditions.visibilityOfElementLocated(By.id("parcel-weight"))).sendKeys("1");
        clickWhenReady(By.id("parcel-next-btn"));

        clickWhenReady(By.id("submit-payment-btn"));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.id("booking-confirmed")));
        String reference = driver.findElement(By.cssSelector("a[href*='/tracking?id=TRK']")).getText();

        wait.until(ExpectedConditions.elementToBeClickable(By.id("profile-orders-tab"))).click();
        wait.until(ExpectedConditions.elementToBeClickable(By.linkText(reference))).click();
        wait.until(ExpectedConditions.elementToBeClickable(By.xpath("//button[normalize-space(.)='Cancel order']"))).click();
        wait.until(ExpectedConditions.elementToBeClickable(By.xpath("//dialog[@open]//button[normalize-space(.)='Cancel shipment']"))).click();

        var cancelled = By.xpath("//span[normalize-space(.)='Cancelled']");
        wait.until(ExpectedConditions.visibilityOfElementLocated(cancelled));
        driver.navigate().refresh();
        wait.until(ExpectedConditions.visibilityOfElementLocated(cancelled));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.xpath("//span[normalize-space(.)='Payment voided']")));
    }
}

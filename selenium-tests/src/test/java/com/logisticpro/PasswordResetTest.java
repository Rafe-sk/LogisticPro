package com.logisticpro;

import org.openqa.selenium.By;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.testng.Assert;
import org.testng.annotations.Test;

public class PasswordResetTest extends BaseTest {

    private final String TEST_EMAIL = "selenium_reset_" + java.util.UUID.randomUUID() + "@example.test";
    private final String ORIGINAL_PASSWORD = java.util.UUID.randomUUID().toString();
    private final String NEW_PASSWORD = java.util.UUID.randomUUID().toString();

    @Test
    public void testPasswordResetFlow() throws Exception {
        // Register user
        driver.get(FRONTEND_URL + "/register");
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector("input[name='email']"))).sendKeys(TEST_EMAIL);
        driver.findElement(By.cssSelector("input[name='password']")).sendKeys(ORIGINAL_PASSWORD);
        wait.until(ExpectedConditions.elementToBeClickable(By.id("register-btn"))).click();
        wait.until(ExpectedConditions.urlContains("/profileSetup"));

        // Go to Forgot Password
        driver.get(FRONTEND_URL + "/forgot-password");
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector("input[type='email']"))).sendKeys(TEST_EMAIL);
        driver.findElement(By.xpath("//button[normalize-space(text())='Send Reset Link']")).click();

        wait.until(ExpectedConditions.visibilityOfElementLocated(By.xpath("//h1[normalize-space(.)='Check your email']")));
        driver.get(TestEnvironment.recoveryLink(TEST_EMAIL));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector("input[type='password']")));
        var pwFields = driver.findElements(By.cssSelector("input[type='password']"));
        pwFields.get(0).sendKeys(NEW_PASSWORD);
        pwFields.get(1).sendKeys(NEW_PASSWORD);
        driver.findElement(By.xpath("//button[normalize-space(text())='Reset Password']")).click();

        wait.until(ExpectedConditions.elementToBeClickable(By.id("reset-sign-in"))).click();
        // Sign in with the new password
        wait.until(ExpectedConditions.urlContains("/login"));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector("input[name='email']"))).sendKeys(TEST_EMAIL);
        driver.findElement(By.cssSelector("input[name='password']")).sendKeys(NEW_PASSWORD);
        driver.findElement(By.id("login-btn")).click();
        wait.until(ExpectedConditions.urlContains("/dashboard"));
        Assert.assertTrue(driver.getCurrentUrl().contains("/dashboard"), "Login after reset should redirect to /dashboard");
    }
}

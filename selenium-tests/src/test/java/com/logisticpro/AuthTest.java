package com.logisticpro;

import com.mongodb.client.MongoClient;
import com.mongodb.client.MongoClients;
import com.mongodb.client.MongoCollection;
import com.mongodb.client.MongoDatabase;
import org.bson.Document;
import org.openqa.selenium.By;
import org.openqa.selenium.support.ui.ExpectedConditions;
import org.testng.Assert;
import org.testng.annotations.Test;

import java.util.UUID;

/** Exercises signup, profile persistence, and protected-route sign-in. */
public class AuthTest extends BaseTest {

    // ── Config ────────────────────────────────────────────────────────────────
    private static final String MONGO_COLL   = "users";

    // Unique email per test run — no duplicate conflicts
    private static final String TEST_EMAIL    = "java_" + UUID.randomUUID().toString().substring(0, 6) + "@example.test";
    private static final String TEST_PASSWORD = java.util.UUID.randomUUID().toString();

    // Profile Setup data
    private static final String PROFILE_NAME    = "Java Tester";
    private static final String PROFILE_PHONE   = "9988776655";
    private static final String PROFILE_ADDRESS = "789 Java Street, Maven Nagar";
    private static final String PROFILE_CITY    = "Bengaluru";
    private static final String PROFILE_PINCODE = "560001";
    private static final String PROFILE_STATE   = "Karnataka";

    // ── Test 1: Signup + ProfileSetup ─────────────────────────────────────────
    @Test(priority = 1, description = "Register with email/password, complete ProfileSetup, verify MongoDB")
    public void testSignupAndProfileSetup() {

        // 1. Open Register page
        driver.get(FRONTEND_URL + "/");
        driver.manage().deleteAllCookies();
        driver.get(FRONTEND_URL + "/register");
        System.out.println("\n[SIGNUP] Email: " + TEST_EMAIL);

        // 2. Fill email + password
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector("input[name='email']")))
            .sendKeys(TEST_EMAIL);
        driver.findElement(By.cssSelector("input[name='password']"))
            .sendKeys(TEST_PASSWORD);

        // 3. Click Create Account button (id=register-btn, text='Create Account')
        wait.until(ExpectedConditions.elementToBeClickable(By.id("register-btn"))).click();
        System.out.println("[SIGNUP] Clicked Create Account ✓");

        // 4. Wait for redirect to /profileSetup
        wait.until(ExpectedConditions.urlContains("/profileSetup"));
        System.out.println("[SIGNUP] Redirected to /profileSetup ✓");

        // 5. Fill profile form
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector("input[name='name']")))
            .sendKeys(PROFILE_NAME);

        driver.findElement(By.cssSelector("input[name='phone']")).sendKeys(PROFILE_PHONE);

        Assert.assertEquals(driver.findElement(By.id("profile-role")).getDomProperty("value"), "User / Customer");

        driver.findElement(By.cssSelector("textarea[name='address']")).sendKeys(PROFILE_ADDRESS);
        driver.findElement(By.cssSelector("input[name='city']")).sendKeys(PROFILE_CITY);
        driver.findElement(By.cssSelector("input[name='pincode']")).sendKeys(PROFILE_PINCODE);
        driver.findElement(By.cssSelector("input[name='state']")).sendKeys(PROFILE_STATE);
        System.out.println("[SIGNUP] Profile form filled ✓");

        clickWhenReady(By.id("profile-submit"));
        wait.until(ExpectedConditions.urlToBe(FRONTEND_URL + "/dashboard"));

        // 8. Verify record in MongoDB
        try (MongoClient mongoClient = MongoClients.create(TestEnvironment.mongoUri() + "?directConnection=true")) {
            MongoDatabase db         = mongoClient.getDatabase(java.net.URI.create(TestEnvironment.mongoUri()).getPath().substring(1));
            MongoCollection<Document> col = db.getCollection(MONGO_COLL);

            Document user = col.find(new Document("email", TEST_EMAIL)).first();

            Assert.assertNotNull(user, "[FAIL] No user found in MongoDB for: " + TEST_EMAIL);
            Assert.assertEquals(user.getString("name"),    PROFILE_NAME,    "Name mismatch");
            Assert.assertEquals(user.getString("phone"),   PROFILE_PHONE,   "Phone mismatch");
            Assert.assertEquals(user.getString("city"),    PROFILE_CITY,    "City mismatch");
            Assert.assertEquals(user.getString("pincode"), PROFILE_PINCODE, "Pincode mismatch");
            Assert.assertEquals(user.getString("state"),   PROFILE_STATE,   "State mismatch");

            System.out.println("[SIGNUP] MongoDB verified ✓  _id=" + user.getObjectId("_id"));
        }
    }

    @Test(description = "Return to the requested customer dashboard after sign-in")
    public void testLogin() throws Exception {
        String loginEmail = "selenium-login-" + UUID.randomUUID() + "@example.test";
        TestEnvironment.registerFixture(loginEmail, TEST_PASSWORD);
        driver.manage().deleteAllCookies();
        driver.get(FRONTEND_URL + "/dashboard");
        wait.until(ExpectedConditions.urlToBe(FRONTEND_URL + "/login"));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.cssSelector("input[name='email']")))
            .sendKeys(loginEmail);
        driver.findElement(By.cssSelector("input[name='password']")).sendKeys(TEST_PASSWORD);
        clickWhenReady(By.id("login-btn"));
        wait.until(ExpectedConditions.urlToBe(FRONTEND_URL + "/dashboard"));
        wait.until(ExpectedConditions.visibilityOfElementLocated(By.tagName("h1")));
    }
}

# LogisticPro Phase 1 implementation report

Phase 1 secures the existing customer application while keeping its Express REST APIs, Apollo GraphQL, dark/orange interface, and academic suites. Development and automated browser runs use a loopback API and isolated test data. Production rollout requires the configuration and prerequisite checks below.

## Authentication and authorization

- Registration and sign-in still use bcrypt. Existing eligible bcrypt hashes remain usable. New and reset passwords require at least eight characters and fit within bcrypt's 72-byte input limit. The API never includes password hashes in session or profile responses.
- The server issues a 30-minute JWT and sets it in a host-only, HttpOnly, SameSite=Lax cookie. Production uses a Secure `__Host-lp_session` cookie. The browser restores a public session profile through `GET /api/user/session`. The API validates the signature, algorithm, expiry, token age, issuer, audience, session record, and account session version. Logout revokes the individual session. Password reset increments the account session version to invalidate previously issued sessions.
- The frontend uses the same-origin `/api` path and centralized session state. Protected routes return the user to their intended destination after sign-in. Session expiry clears the frontend auth state and private API responses use `Cache-Control: no-store`.
- Backend identity comes from the authenticated principal. Profile updates allow only editable fields and cannot alter identity, credentials, or roles. Existing agent role values are treated as untrusted unless server-approved. If an operator assigns a real agent, the trusted MongoDB operation must set both `role: 'delivery agent'` and `roleAssignedByServer: true` after verifying the account. This phase adds no agent role-changing endpoint or agent dashboard.
- REST order, address, parcel and payment operations check ownership. Missing and other customers' resource IDs return 404. Invalid input returns 400 and absent or invalid sessions return 401. Cross-origin requests are rejected, and GraphQL explicitly rejects another account's identity with a `FORBIDDEN` error. GraphQL requires authentication and no longer exposes a user directory.
- Public shipment tracking returns only the reference, shipment status and creation date. Internal order details remain available only to the owner. Checkout calculates the existing quote server-side and only creates pending records. The API rejects client-supplied price and status fields.
- Password recovery returns the same message for known and unknown valid email addresses. IP and email rate limits are stored in MongoDB. The server generates a random token valid for 15 minutes, stores its digest, and consumes it atomically while updating the password. Development and tests can use a private filesystem mailbox. Production recovery defaults to disabled. Operators can enable the Resend email adapter with a verified sending identity and a sending-only API key. A recovery URL uses a fragment that the reset form removes after reading. [OWASP password recovery guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html), [MDN cookie attributes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie), [Resend sending permissions](https://resend.com/docs/dashboard/api-keys/permissions)

## Audit findings addressed

| Audit ID | Phase 1 result |
| --- | --- |
| S01, S03 | Environment-based JWT keys, persistent revocation, centralized verification, principal-based profile writes and trusted roles. |
| S02 | Replaced browser-disclosed codes with email delivery, hashed tokens, rate limits, expiry, single use, and session invalidation. |
| S04, S05 | Added ownership and payment input controls, private GraphQL access, the public tracking projection, and server-calculated pending payment amounts. Verified settlement and booking integrity remain separate work. |
| S06, S07 | Restricted origins, bounded JSON bodies, throttled account/recovery/tracking operations, added field checks to private writes, and normalized API errors. Global GraphQL operation budgeting and comprehensive validation remain open. |
| S08, S09 | Removed committed constants from active code, added env examples and ignores, and removed inactive auth and legacy Apollo dependencies. The active Apollo release and other dependency advisories still need a separately scoped upgrade and re-scan. |
| B02, B07, F01, F02 | Added atomic cancellation state checks and persisted display on reload, configurable database startup and readiness, same-origin API routing, exact stylesheet casing, and centralized frontend session guards. |
| T01–T04 | Updated test fixtures, added backend regression coverage, verified the mailbox flow from Selenium and Cypress, and made both JMeter plans propagate session cookies and order IDs. |

## Configuration and local setup

Use Node.js 24 LTS and npm. Selenium uses Java 17, Maven and Chrome. Install dependencies with `npm ci` in `Backend` and `Frontend`.

| Variable | Usage |
| --- | --- |
| `MONGODB_URI` | Required backend connection string. Test mode requires a loopback connection to a database named `logisticpro_test_*`. |
| `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE` | Required. Generate a new random signing secret of at least 32 bytes, and set identifiers for the environment. Configure them only on the backend. |
| `APP_ORIGIN` | Required exact frontend origin with no path or trailing slash. Production requires HTTPS. |
| `PORT`, `HOST`, `NODE_ENV`, `TRUST_PROXY` | Runtime binding and configuration. By default, development listens on loopback and production listens on all interfaces. Configure proxy trust explicitly for a known reverse proxy network, especially before relying on IP limits. |
| `RECOVERY_MODE` | `disabled` by default. `mailbox` is limited to nonproduction. `resend` sends email when explicitly configured. |
| `RECOVERY_MAILBOX_DIR` | Private per-run directory for the development and test mailbox. It contains reset links by design. Keep it outside served paths and delete the disposable mailbox after testing. |
| `RESEND_API_KEY`, `RECOVERY_FROM` | Server-only settings for Resend mode. Use a verified sender, a sending-only key and disable click tracking on recovery mail before rollout. |
| `DEV_API_TARGET` | Vite dev and preview API proxy target. Defaults to `http://127.0.0.1:8000`. |
| `TEST_MONGODB_URI`, `TEST_FRONTEND_URL`, `TEST_API_PORT` | Test runner settings. The frontend URL is loopback for the browser suites. `TEST_API_PORT` controls the Node regression runner, which starts a separate API and defaults to 8011. |

Copy `Backend/.env.example` to `Backend/.env`, fill the required values, and run `npm start` from `Backend`. Copy the frontend example only if overriding the proxy target. Run `npm run dev` from `Frontend` and open the URL matching `APP_ORIGIN`. Verify `/api/healthz` before trying a workflow. For a hosted frontend, route same-origin `/api/*` to Express with the prefix stripped, preserve the Origin and cookie headers, and apply the SPA fallback separately. No hosting configuration was deployed in this phase.

### Manual verification

1. In an isolated local run, open `/profile` while signed out, sign in, and verify that the app returns to the profile. Reload to confirm that the session persists, then sign out and confirm that the protected route requires login.
2. Create two test accounts. Create an order with the first account, check that its public tracking page shows limited shipment details, then check that the second account can neither open private details nor cancel it. Verify that a profile edit keeps the assigned role.
3. Use `RECOVERY_MODE=mailbox` and a dedicated test mailbox. Request a reset, open the email link from the mailbox, change the password, and verify that the previous session and the same recovery link cannot be used again.
4. Use the test commands in [README.md](../../README.md) and [jmeter/README.md](../../jmeter/README.md). Keep temporary MongoDB data, mailbox messages, and generated reports separate from development and production data.

### Credential rotation and existing data

The former hardcoded signing secret and unused constant were removed from the working tree. A value-free scan of the repository and tracked paths located the historical signing configuration. No deployed credentials or hosted data were accessed. Deploy with a fresh signing key and restart all backend instances together so no legacy issuer remains reachable. Rotate any other credentials that reused the historical values. The new cookie and required signed claims reject tokens issued by the old system. Treat former browser-disclosed reset codes as compromised and arrange a reviewed cleanup of historical reset fields if a real database exists. Review preexisting order ownership and role records before trusting imported data. Git history was untouched.

## Automated verification

| Check | Final result |
| --- | --- |
| Backend security regression suite | **Passed, 7 tests.** Verified unauthenticated requests, invalid and expired JWTs, issuer/audience mismatches, origin rejection, profile role restrictions, positive and cross-account access, logout, and recovery including digest storage, expiry, atomic single use, session revocation and throttling. |
| Backend JavaScript syntax | **Passed.** All backend JavaScript files passed `node --check`. |
| Frontend production build | **Passed.** Vite compiled 1,627 modules on the local toolchain with output in a temporary directory. |
| Frontend ESLint | **Failed, 14 errors and 2 warnings.** Cypress and Node config globals now lint correctly. Remaining source diagnostics include legacy prop validation, unused declarations, JSX escaping and effect dependencies. |
| Cypress | **Passed, 6 tests across 5 specs.** Auth/profile, create order, cancellation, mailbox recovery and tracking succeeded on the final isolated run. |
| Selenium/TestNG | **Passed, 6 tests.** No failures, errors or skips on the final isolated run. |
| JMeter | **Passed, both plans.** Each recorded one passing health check and six passing business samples. This verifies smoke behavior. Sustained and concurrent load was not executed. |
| Hosted, email and payments | **Unexecuted.** No real provider email, cloud database/hosting, online settlement, browser accessibility audit, or fresh full dependency advisory scan was performed. |

Earlier browser runs detected a GraphQL order lookup failure. Returning executed database queries from the Apollo resolvers corrected it. Selenium's first isolated health check also failed under the local loopback host selection. The final run used an explicit IPv4 loopback and fresh, separate test databases and mailboxes. No existing development database was used.

## Remaining issues and limits

- Online checkout records a pending selection. Payment-provider integration, refunds, pricing policy, multi-step draft finalization and concurrent draft integrity remain open. The current UI still relies on looking up the latest order for a user during the wizard.
- The active dependency tree still needs targeted upgrades, especially Apollo Server and Mongoose, and a fresh advisory scan. Broader GraphQL query budgeting, workflow validation and operational hardening remain open.
- Local test mail delivery is implemented and exercised without an external provider. Production delivery, HTTPS proxy behavior, Atlas, Vercel and Render were not verified. Recovery must stay disabled until live email configuration is validated.
- The original audit remains a historical snapshot. Its Firebase references describe the pre-implementation state. Repository search found no active application, test, or lockfile references after removal.

## File inventory

### Created

- `Backend/.env.example`
- `Backend/config.js`
- `Backend/middleware/auth.js`
- `Backend/models/sessionModel.js`
- `Backend/services/http.js`
- `Backend/services/orders.js`
- `Backend/services/rateLimit.js`
- `Backend/services/recoveryMail.js`
- `Backend/test/security.test.js`
- `Frontend/.env.example`
- `Frontend/src/components/ProtectedRoute.jsx`
- `PHASE_1_REPORT.md`
- `PHASE_1_REPORT.md`
- `selenium-tests/src/test/java/com/logisticpro/TestEnvironment.java`

### Modified

- `.gitignore`
- `Backend/controllers/addressController.js`
- `Backend/controllers/orderController.js`
- `Backend/controllers/parcelController.js`
- `Backend/controllers/paymentController.js`
- `Backend/controllers/userController.js`
- `Backend/dbConnection.js`
- `Backend/graphql/resolver.js`
- `Backend/graphql/schema.js`
- `Backend/index.js`
- `Backend/models/orderModel.js`
- `Backend/models/parcelModel.js`
- `Backend/models/userModel.js`
- `Backend/package-lock.json`
- `Backend/package.json`
- `Backend/routes/addressRoute.js`
- `Backend/routes/orderRoute.js`
- `Backend/routes/parcelRoute.js`
- `Backend/routes/paymentRoute.js`
- `Backend/routes/userRoute.js`
- `Frontend/README.md`
- `Frontend/cypress.config.js`
- `Frontend/cypress/e2e/auth.cy.js`
- `Frontend/cypress/e2e/create_order.cy.js`
- `Frontend/cypress/e2e/order_cancellation.cy.js`
- `Frontend/cypress/e2e/password_reset.cy.js`
- `Frontend/cypress/e2e/tracking.cy.js`
- `Frontend/cypress/support/e2e.js`
- `Frontend/eslint.config.js`
- `Frontend/index.html`
- `Frontend/package-lock.json`
- `Frontend/package.json`
- `Frontend/src/App.jsx`
- `Frontend/src/auth.js`
- `Frontend/src/components/Navlinks.jsx`
- `Frontend/src/pages/CreateOrder.jsx`
- `Frontend/src/pages/CreateParcel.jsx`
- `Frontend/src/pages/Delivery.jsx`
- `Frontend/src/pages/ForgotPassword.jsx`
- `Frontend/src/pages/Home.jsx`
- `Frontend/src/pages/Login.jsx`
- `Frontend/src/pages/Orders.jsx`
- `Frontend/src/pages/Payment.jsx`
- `Frontend/src/pages/Pickup.jsx`
- `Frontend/src/pages/Profile.jsx`
- `Frontend/src/pages/ProfileSetup.jsx`
- `Frontend/src/pages/Register.jsx`
- `Frontend/src/pages/ResetPassword.jsx`
- `Frontend/src/pages/TrackingResults.jsx`
- `Frontend/vite.config.js`
- `README.md`
- `jmeter/LogisticPro.jmx`
- `jmeter/README.md`
- `jmeter/View Results Tree.jmx`
- `selenium-tests/src/test/java/com/logisticpro/AuthTest.java`
- `selenium-tests/src/test/java/com/logisticpro/BaseTest.java`
- `selenium-tests/src/test/java/com/logisticpro/CreateOrderTest.java`
- `selenium-tests/src/test/java/com/logisticpro/OrderCancellationTest.java`
- `selenium-tests/src/test/java/com/logisticpro/PasswordResetTest.java`
- `selenium-tests/src/test/java/com/logisticpro/TrackingTest.java`

### Removed

- `Backend/constant.js`
- `Frontend/src/Firebase.js`

The existing root `.DS_Store` edit and audit report were preserved. The primary JMeter plan was updated in place, retaining its six workflow samplers and existing non-authentication fixture content. No commit, push or deployment was made.

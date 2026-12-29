# Running LogisticPro tests

Use Node.js 24 LTS and MongoDB 7.0. Selenium needs Java 17, Maven and Chrome. Selenium Manager resolves ChromeDriver automatically, or you can supply a compatible ChromeDriver on `PATH`. JMeter uses the installed `jmeter` CLI.

Install both npm projects from the repository root.

```sh
npm --prefix Backend ci
npm --prefix Frontend ci
npm --prefix Frontend run lint -- --max-warnings 0
npm --prefix Frontend run build
```

If npm skips the Cypress desktop binary, install it explicitly with `(cd Frontend && npx cypress install)`.

## Start disposable services

Use a new temporary directory and database name for each suite. Start all commands from the repository root. Choose local ports that are free.

```sh
export LP_TEST_DIR="$(mktemp -d)"
mkdir -m 700 "$LP_TEST_DIR/mongo" "$LP_TEST_DIR/mailbox"
export TEST_MONGODB_URI="mongodb://127.0.0.1:27028/logisticpro_test_$(openssl rand -hex 8)"
export RECOVERY_MAILBOX_DIR="$LP_TEST_DIR/mailbox"
export TEST_FRONTEND_URL=http://127.0.0.1:5174
mongod --bind_ip 127.0.0.1 --port 27028 --dbpath "$LP_TEST_DIR/mongo" \
  --logpath "$LP_TEST_DIR/mongo.log" --pidfilepath "$LP_TEST_DIR/mongo.pid" --fork
```

The Node suite launches its own API. Run it with the environment above using `npm --prefix Backend test`. Set `TEST_API_PORT` to use a port other than 8011.

For browser or JMeter tests, start Express and Vite in the background from the same shell.

```sh
(
  cd Backend
  NODE_ENV=test HOST=127.0.0.1 PORT=8000 MONGODB_URI="$TEST_MONGODB_URI" \
    JWT_SECRET="$(openssl rand -hex 32)" JWT_ISSUER=logisticpro-test \
    JWT_AUDIENCE=logisticpro-test-web APP_ORIGIN="$TEST_FRONTEND_URL" \
    MAPS_PROVIDER=disabled RECOVERY_MODE=mailbox TRUST_PROXY='' exec node index.js
) >"$LP_TEST_DIR/api.log" 2>&1 &
lp_test_api_pid=$!

(
  cd Frontend
  DEV_API_TARGET=http://127.0.0.1:8000 \
    exec node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5174 --strictPort
) >"$LP_TEST_DIR/vite.log" 2>&1 &
lp_test_ui_pid=$!
```

Verify `curl --fail "$TEST_FRONTEND_URL/api/healthz"` returns `ready: true` and `isolatedTest: true` before starting the browser suites.

## Run a suite

| Suite | Command from repository root |
| --- | --- |
| Backend regression | `npm --prefix Backend test` |
| Frontend unit tests | `node --test Frontend/test/pricingUnits.test.js` |
| Cypress | `npm --prefix Frontend run cypress:run` |
| Cypress booking only | `npm --prefix Frontend run cypress:run -- --spec cypress/e2e/create_order.cy.js` |
| Selenium | `mvn -B -f selenium-tests/pom.xml test` |
| Selenium tracking only | `mvn -B -f selenium-tests/pom.xml test -Dtest=TrackingTest` |
| JMeter | [Run both smoke plans](../jmeter/README.md) |

Cypress supports interactive mode with `npm --prefix Frontend run cypress:open`. Selenium runs headlessly by default. Set `TEST_SELENIUM_HEADLESS=false` for a visible browser.

The browser suites require a loopback base URL and an API running in isolated test mode. The backend test configuration requires a loopback-only API, frontend origin and direct MongoDB connection to a `logisticpro_test_*` database. Test mode accepts disabled recovery or a private mailbox. Fixture accounts use the reserved `example.test` domain, and the suites keep their data inside the disposable database. Use an unused loopback port and a fresh data directory even when a local development MongoDB server is running.

When finished, stop the processes you started.

```sh
kill "$lp_test_ui_pid" "$lp_test_api_pid"
kill "$(cat "$LP_TEST_DIR/mongo.pid")"
```

Keep test mailboxes, browser logs and reports private. Dispose of the per-run directory after stopping the services. Git ignores generated test reports, screenshots, videos and logs. Versioned visual evidence lives under `docs/screenshots/`.

## Hybrid and coordinated workflows

Start the isolated replica set described in the [local setup guide](demo.md#start-the-isolated-services). Use separate databases for the backend suite and the browser demo.

```sh
export TEST_HYBRID_MONGODB_URI="mongodb://127.0.0.1:27038/logisticpro_test_hybrid_$(openssl rand -hex 8)"
npm --prefix Backend test
```

Keep `TEST_MONGODB_URI` and `RECOVERY_MAILBOX_DIR` set for the legacy cases. The hybrid tests start their own API and mailbox. Set `TEST_HYBRID_API_PORT` to override port 18712. They stub Geoapify responses and consume no provider credits.

Run the default browser suites with the disabled-provider profile shown above. To run the coordinated browser scenarios, use a separate test-mode service with `MAPS_PROVIDER=demo` and the disposable replica set. Export `TEST_LIFECYCLE=1`, `TEST_FRONTEND_URL`, `TEST_BACKEND_DIR` and `TEST_MONGODB_URI`. Export the same backend test environment for the fixture process, including the matching database URI, origin and private mailbox.

```sh
npm --prefix Frontend run cypress:run -- --spec cypress/e2e/coordinated_lifecycle.cy.js
mvn -B -f selenium-tests/pom.xml test -Dtest=CoordinationTest
```

The latest isolated local run passed 31 backend tests, 2 frontend unit tests, 23 Cypress tests (21 default and two coordinated), 7 Selenium tests (six default and one coordinated), and 16 JMeter samples. Frontend lint and the production build passed. For manual spot checks, use the [role walkthrough](demo.md#direct-delivery-and-deferred-dispatch) in independent sessions. Verify Light and Dark modes at mobile and desktop widths, and keep screenshots free of private data and handover codes.

# LogisticPro Phase 2 implementation report

Phase 2 hardens the current Phase 1 implementation. The original audit's findings on missing session verification, ownership and insecure reset codes were already addressed in Phase 1. This phase retained the custom JWT and bcrypt architecture, REST and Apollo GraphQL, MongoDB, the existing order workflow, and the academic test suites.

## Implemented changes and audit findings

| Audit reference | Phase 2 implementation |
| --- | --- |
| S06 · HTTP controls | Added Helmet API headers and production HSTS, restricted credentialed CORS to the configured frontend origin and listed headers and methods, and applied `Cache-Control: no-store` to all API responses including health and errors. Node caps headers and request time, and Express accepts uncompressed JSON bodies up to 32 KiB. Cross-site browser writes are rejected by Origin and Fetch Metadata checks. Originless nonbrowser clients can continue to use the cookie API with JSON. |
| S06 · Limits and error disclosure | Added shared MongoDB-backed IP and authenticated account budgets, a separate GraphQL account budget, and an aggregate login limit per submitted email. Existing registration, login, recovery and tracking limits remain. Errors use short JSON responses. GraphQL masks stack traces, execution failures, parser and validation detail, and pre-execution variable error detail. Backend startup and database logs use fixed diagnostic messages. |
| S06, B05 · GraphQL | One authenticated POST operation per JSON request. Disallowed HTTP query parameters, batching and persisted queries. Added an 8,000-character query cap, 1,000 parser tokens, depth 6, 8 aliases, 8 root selections, and weighted complexity 120. Expanded fragments count toward the budgets and recursive fragments are rejected. Repeated order history fields cost more than scalar or single-record reads. Production introspection is disabled. |
| S07, B03, B04 · Validation | Shared field allowlists and validators for identifiers, email, contact details, postal codes, enum values, booleans, bounded decimal measurements and pagination. Invalid bodies and selectors are rejected before domain queries wherever the fields can be validated independently. Stored addresses use string postal codes. Mongoose update validation applies to customer-facing writes, including the final cancellation and recovery mutations. |
| B02, B05 · Collection queries | Order, parcel and payment REST lists and the GraphQL order list have stable sorting and bounded pagination. The order history aggregates one page of orders and joins at most one payment per order in MongoDB. Added owner/sort, child lookup and case-insensitive account lookup indexes. The existing atomic cancellation remains in place. |
| B07 · Startup and shutdown | The API waits for MongoDB connectivity, declared indexes and an initial ping before listening. A background readiness probe gates database-dependent routes and `/healthz`. The HTTP listener drains on SIGTERM and SIGINT, then closes MongoDB, with a bounded deadline. Database operations use connection, queue and socket timeouts. |
| S09, F07 · Dependencies | Installed compatible supported releases, refreshed the two lockfiles and removed legacy lint tooling, the unused nodemon dependency, and the redundant GraphQL template helper. Cypress stays in development tooling along with the Node MongoDB client it uses. |

### Limits and compatibility

- List responses retain their existing array shape. Optional `limit` and `offset` default to 100 and 0. The maximum values are 100 and 5,000 respectively. This bounds offset pagination and limits deep history access until a cursor and UI navigation are added.
- GraphQL uses POST only. Existing frontend queries remain valid. Clients that use GET, batched requests, persisted queries or multiple operations per document must send a single JSON POST. Variable coercion failures return HTTP 400 with the upgraded GraphQL stack. Resolver input and ownership errors use standard GraphQL error codes.
- REST returns 400 for invalid values, 404 for missing or unowned resources, 409 for duplicate records or disallowed state transitions, and 413 or 415 for incompatible bodies. Address writes still accept six-digit numeric fixture inputs. Address reads serialize postal codes as strings. No document rewrite or destructive migration was run.
- The global limit is 360 requests per IP per minute, the private limit is 180 per account per minute, and GraphQL is limited to 60 per account per minute. Login is also limited to 15 attempts per supplied email per 15-minute window. API offenders receive 429 and a Retry-After header. Proxied installs must configure `TRUST_PROXY` for the known proxy chain so unrelated clients do not share one IP bucket.

## Dependency upgrades

Versions are resolved lockfile versions. Node.js 24 LTS remains the recommended runtime. The migration used Apollo's Express 5 adapter and GraphQL 17 peer release, Express 5's promise-aware handlers and simple query parser, and Mongoose 9's promise-based middleware and update option names. The established Vite config only needed dependency compatibility checks across the Vite 7 and 8 migrations. Cypress 16 dropped the obsolete `allowCypressEnv` option. ESLint 10's new JSX scope handling and the maintained React plugin replaced the incompatible legacy plugin. [Apollo migration from 4](https://www.apollographql.com/docs/apollo-server/migration-from-v4), [Apollo migration to 6](https://www.apollographql.com/docs/apollo-server/migration), [Express 5 migration](https://expressjs.com/en/guide/migrating-5/), [Mongoose 9 migration](https://mongoosejs.com/docs/migrating_to_9.html), [MongoDB compatibility](https://mongoosejs.com/docs/compatibility.html), [Vite 7 migration](https://v7.vite.dev/guide/migration.html), [Vite 8 migration](https://vite.dev/guide/migration.html), [React Router changelog](https://reactrouter.com/changelog), [Cypress migration](https://docs.cypress.io/app/references/migration-guide), [ESLint migration](https://eslint.org/docs/latest/use/migrate-to-10.0.0)

| Package | Before | After |
| --- | --- | --- |
| `@apollo/server` | 4.11.2 | 6.0.1 |
| `@as-integrations/express5` | Absent | 2.0.0 |
| `graphql` | 16.10.0 | 17.1.0 |
| `express` | 4.21.2 | 5.3.0 |
| `mongoose` | 8.8.4 | 9.13.6 |
| `bcryptjs` | 2.4.3 | 3.0.3 |
| `jose` | 6.2.3 | 6.3.1 |
| `cors` | 2.8.5 | 2.8.6 |
| `helmet` | Absent | 8.3.1 |
| `graphql-tag`, `nodemon` | 2.12.6, 3.1.14 | Removed |
| `react-router-dom` | 7.0.2 | 7.18.8 |
| `vite` | 6.0.3 | 8.4.6 |
| `@vitejs/plugin-react` | 4.3.4 | 6.4.0 |
| `cypress` | 15.16.0 | 16.7.0 |
| `mongodb` (Cypress helper) | 7.2.0 | 7.10.1 |
| `eslint`, `@eslint/js` | 9.16.0, 9.16.0 | 10.17.0, 10.0.1 |
| `eslint-plugin-react`, `eslint-plugin-react-hooks` | 7.37.2, 5.1.0 | Replaced by `@eslint-react/eslint-plugin` 3.0.0 |
| `eslint-plugin-react-refresh` | 0.4.16 | 0.5.8 |
| `@types/react`, `@types/react-dom`, `globals` | 18.3.16, 18.3.5, 15.13.0 | 18.3.33, 18.3.7, 15.15.0 |

### npm security audit

Both audits used the public npm advisory registry. Production-only used `npm audit --omit=dev`. The baseline is the Phase 1 lockfiles, independent of the older audit snapshot. Counts are packages flagged by npm, including transitive entries.

| Lockfile view | Before | After |
| --- | --- | --- |
| Backend full | 19 · 5 critical, 8 high, 6 moderate | 0 |
| Backend production | 15 · 5 critical, 7 high, 3 moderate | 0 |
| Frontend full | 26 · 3 critical, 14 high, 6 moderate, 3 low | 0 |
| Frontend production | 3 · 3 high | 0 |

No npm advisories remained in the final scans. npm did not scan Chrome, the Cypress desktop binary, Maven dependencies, JMeter, MongoDB Server, or the host operating system. Apollo Server 4 was end-of-life, the backend watcher was superseded by Node's native watch mode, and the ESLint 9 line was end-of-life at the time of the upgrade. [Apollo version support](https://www.apollographql.com/docs/apollo-server/previous-versions), [ESLint version support](https://eslint.org/version-support/)

## Verification

The checks used Node 26.15.1, npm 11.21.3, and a temporary MongoDB 7.0.30 instance. Each test suite used its own disposable database. The recommended Node 24 LTS target was checked against package requirements. Execution used the installed Node 26 runtime.

| Check | Final result |
| --- | --- |
| Dependency resolution and install | **Passed.** Clean npm installs and direct dependency tree checks succeeded for both lockfiles. |
| Full and production-only npm scans | **Passed.** All four views reported zero advisories. |
| Backend syntax and regression suite | **Passed.** All backend JavaScript passed syntax checks and all 12 tests passed, including all 7 Phase 1 tests. Covered origin and JSON policy, normalized errors, GraphQL transport and request budgets, validation, indexing, pagination, independent throttling and clean shutdown. |
| Frontend production build | **Passed.** Vite 8.4.6 compiled 1,610 modules into a temporary output directory. |
| Frontend lint | **Failed.** Six errors and seven warnings remain in application source. The upgraded linter and React rules executed successfully. These include unused declarations, nested component definitions, and effect or render diagnostics. |
| Cypress | **Passed.** Six tests across five specs using Cypress 16.7.0. |
| Selenium | **Passed.** Six tests with zero failures, errors or skips. |
| JMeter | **Passed.** Both plans reported seven successful samples each, including one test-environment health probe per plan. |
| Production-mode loopback lifecycle | **Passed.** A missing DB caused sanitized startup failure before binding. Production mode supplied HSTS and the secure host-only cookie and kept recovery disabled. An interrupted DB returned 503 and recovered after restart. SIGTERM exited cleanly. |
| Hosted and external systems | **Unexecuted.** Public hosting, Atlas, real email and payment providers, sustained load, reverse proxy behavior and Linux CI were outside the execution scope. |

During migration, the first backend smoke run found Apollo's requirement to start before constructing the Express middleware. The first lifecycle run found overlapping signal handling. The final runs passed after mounting Apollo after startup and assigning shutdown handling to the application.

## Manual verification

1. Install both projects with `npm ci` using the runtime in [README.md](../../README.md). Install the Cypress binary if npm's lifecycle script policy skipped it.
2. Use the isolated test configuration from the README. Set `NODE_ENV=test`, select a disposable loopback MongoDB database with a `logisticpro_test_*` name, and set `APP_ORIGIN` to the exact Vite origin. Check `/api/healthz` for HTTP 200 with `ready: true` and `isolatedTest: true`.
3. Sign in and open the Orders and Profile screens. Verify data after reload. Verify a valid browser GraphQL operation with `getOrdersByUser`, supplying a positive page limit and an offset. Inspect the API response headers for `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
4. Run `npm test` in `Backend`, then run the existing Cypress, Selenium, and both JMeter plans against isolated services. The backend suite checks denied cross-account access, cookie request policy, body validation and limits, GraphQL budgets, data validation and pagination.
5. Using only the disposable local MongoDB instance, stop it while the test API runs. Verify `/healthz` and an API read return 503. Restart the instance to verify recovery. Send SIGTERM to the API process and verify it exits cleanly. For hosted rollout, review index creation permissions and known trusted proxy addresses first.

## Remaining risks and deferred work

- Fixed-window limits and offsets are deliberate bounds. A production reverse proxy or edge rate limit, cursor-based navigation for deep history, and monitoring on real traffic remain outside this phase.
- The existing checkout still records demo payment intent. Real online payments, payment reconciliation, and multi-step draft integrity were deferred as requested.
- MongoDB 7.0.30 was exercised locally. Atlas permissions and index build time, reverse proxy topology, public HTTPS routing, production email, and CI on Linux were unverified. No load test against an external system was run.
- Historical data quality, duplicate child records, and legacy role or ownership review remain operational tasks. Indexes added here are non-destructive. No existing development or production data was touched.

## File inventory

### Created

- `Backend/graphql/limits.js`
- `Backend/server.js`
- `Backend/services/validation.js`
- `PHASE_2_REPORT.md`

### Modified

- `Backend/config.js`
- `Backend/controllers/addressController.js`
- `Backend/controllers/orderController.js`
- `Backend/controllers/parcelController.js`
- `Backend/controllers/paymentController.js`
- `Backend/controllers/userController.js`
- `Backend/dbConnection.js`
- `Backend/graphql/resolver.js`
- `Backend/graphql/schema.js`
- `Backend/index.js`
- `Backend/middleware/auth.js`
- `Backend/models/deliveryAddressModel.js`
- `Backend/models/orderModel.js`
- `Backend/models/parcelModel.js`
- `Backend/models/paymentModel.js`
- `Backend/models/pickupAddressModel.js`
- `Backend/models/userModel.js`
- `Backend/package-lock.json`
- `Backend/package.json`
- `Backend/routes/addressRoute.js`
- `Backend/routes/orderRoute.js`
- `Backend/routes/parcelRoute.js`
- `Backend/routes/paymentRoute.js`
- `Backend/routes/userRoute.js`
- `Backend/services/http.js`
- `Backend/services/orders.js`
- `Backend/services/rateLimit.js`
- `Backend/test/security.test.js`
- `Frontend/cypress.config.js`
- `Frontend/eslint.config.js`
- `Frontend/package-lock.json`
- `Frontend/package.json`
- `README.md`

### Removed

No source files were removed. Package removals are listed above.

The Phase 1 reports, working-tree changes outside this scope, Selenium sources, both JMeter plans and Jenkins coursework were preserved. No commit, push, or deployment was made.

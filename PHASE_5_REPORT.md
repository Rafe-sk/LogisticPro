# LogisticPro Phase 5 report

Phase 5 polishes the existing interface, improves the academic suites, organizes the repository, and verifies the local application on Node.js 24 LTS. The working tree and its current behavior were the baseline for this review.

## Final improvements

- Long shipment references wrap at predictable boundaries. The displayed text, copy action, tracking URL and API values retain the complete reference.
- Agents see Assignments and Account settings in the workspace navigation. Customer navigation still includes Overview, Shipments and Saved addresses. Backend roles, shipment ownership and assignment authorization continue to govern API access.
- The customer overview counts confirmed, picked-up and in-transit shipments from the authorized history. The active metric is omitted when history reaches the API’s pagination ceiling, because the client cannot establish a complete total.
- The public site says that LogisticPro is a portfolio demo with no real courier service or cash collection. Checkout explains that it records simulated COD status.

## Repository and CI

```text
.github/workflows/ci.yml     GitHub Actions frontend and backend checks
Backend/                     Express, MongoDB, REST, GraphQL and API regressions
Frontend/                    React application and Cypress specs
selenium-tests/              Maven, TestNG and Selenium browser tests
jmeter/                      Both runnable academic smoke plans
docs/
  coursework/                Sanitized Jenkins results
  reports/                   Audit and Phase 1–4 implementation reports
  screenshots/phase-4/       Fourteen screenshots from the Phase 4 verification
  testing.md                 Disposable test setup and commands
PHASE_5_REPORT.md             Final QA and deployment assessment
```

The tracked `.DS_Store` was removed from the working tree. Ignore rules cover builds, caches, transient test reports, local environment files and common credential files. The historical Jenkins transcripts were reviewed and replaced with a [sanitized coursework record](docs/coursework/jenkins.md) retaining job results. Both npm lockfiles, all functional test sources, the audit, earlier reports and the screenshots were retained. Links to the relocated reports and screenshots were updated.

Selenium uses the supported Chrome and support modules and Selenium Manager, which replaces the separate WebDriverManager dependency. Profile save and booking now use native clicks with explicit waits. Sign-in tests in Selenium and Cypress register independent fixtures and verify return to a protected route. Cypress uses unique synthetic accounts in a disposable database, so account deletion tasks were removed. JMeter requires a healthy isolation marker and an HTTP 2xx for each sample. The [test guide](docs/testing.md) gives commands and environment settings. [Selenium Manager](https://www.selenium.dev/documentation/selenium_manager/)

The [GitHub Actions workflow](.github/workflows/ci.yml) runs on pushes and pull requests. It pins the checkout and Node setup actions, installs both lockfiles with `npm ci`, and runs zero-warning lint, the production frontend build and backend regression. MongoDB is a job-scoped service published on the runner loopback. The workflow uses read-only repository permissions and a temporary recovery mailbox. YAML was checked locally and the underlying commands passed locally. A hosted Actions run remains to be verified after publication. [GitHub Actions Node.js guide](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs), [GitHub service containers](https://docs.github.com/en/actions/tutorials/use-containerized-services/use-docker-service-containers)

## Verification results

Clean installs and tests used Node **24.24.0**, npm **11.21.3**, MongoDB **7.0.30** and synthetic accounts. Browser workflows used isolated databases and private test mailboxes.

| Check | Result |
| --- | --- |
| Clean npm installs | Both passed in fresh directories using the existing lockfiles. Cypress ran with its installed 16.7.0 desktop binary. |
| Production build and ESLint | Passed. Vite 8.4.6 transformed 1,604 modules. ESLint reported zero errors and warnings. |
| Backend regression | 16 passed. Covered session validation and revocation, ownership, GraphQL request limits, recovery, booking and cancellation, agent transitions, and rejection of unsafe test configuration. |
| Cypress | 7 passed across 6 specs. Includes separate sign-in and signup fixtures, COD booking, the active shipment count, tracking, cancellation, mailbox recovery and role-specific agent navigation. |
| Selenium | 6 passed, with zero failures, errors or skips. Maven resolved dependencies into a new local repository. |
| JMeter | Both plans passed all seven samples, including the environment gate. |
| Chrome workflow and responsive checks | Verified 320, 375, 768, 1024 and 1440 px. Completed draft recovery, saved-address editing, server-priced checkout, clipboard copy, agent COD transition and public tracking. |
| Production-mode local smoke | Verified host-only cookie attributes, authenticated session restore, foreign-origin write rejection, HSTS, disabled recovery, database startup and readiness failure, recovery after MongoDB restart and graceful shutdown. |

### Test isolation

Cypress and Selenium validate the effective loopback frontend and require the isolated API’s healthy marker. They use direct MongoDB connections for fixture verification. JMeter uses a fixed loopback IP, disables redirects and stops on a failed sample. The backend’s test mode requires a loopback API bind and frontend origin, an explicit loopback `logisticpro_test_*` database, and test mailbox or disabled recovery. The operator CLI requires that same test mode. The API regression suite exercises rejected configurations before opening any external connection. Verification used only disposable local databases.

## Security and dependencies

| Review | Finding |
| --- | --- |
| npm advisories | Fresh full and production-only scans returned **0** advisories for each lockfile. |
| Maven advisories | OSV returned **0** known advisories for 38 resolved classpath and Surefire coordinates. Selenium is 4.54.0, TestNG is 7.10.2, the Java MongoDB driver is 5.2.1 and Surefire is 3.5.2. This review covers the declared test classpath and Surefire artifact, with Maven plugins, browser binaries and the JDK as separate tooling surfaces. |
| JMeter | The local installation is 5.6.3. Apache tracks vulnerable bundled dependencies in this release, including shaded Netty in the Neo4j driver and older XStream, json-smart and Log4j. The repository uses trusted loopback HTTP plans. Adopt an official patched release when available and review any distribution-specific patches and plugins before broader use. [Apache JMeter issue 6714](https://github.com/apache/jmeter/issues/6714), [Apache JMeter backport review](https://github.com/apache/jmeter/pull/6701) |
| Working tree and production output | Gitleaks 8.30.1 reported **0** findings in the tracked and non-ignored source snapshot. The bundle scan found no server configuration values, database URI, or hardcoded loopback API endpoint. The build used synthetic canary values for server-only environment variables. Git ignore checks covered local env files, credentials and generated reports. |
| Git history | A redacted Gitleaks scan flagged the legacy Firebase browser API key in the old frontend. Manual review confirmed historical hardcoded JWT signing material in the removed backend implementation. Git history was left intact. [Firebase API key guidance](https://firebase.google.com/docs/projects/api-keys) |

### Outstanding credential actions

1. Treat any previously deployed or reused historical signing material as exposed. Generate a new independent signing key per hosting environment, replace the backend secret across all instances together, and invalidate any surviving legacy sessions. Rotation status depends on the hosting account and was outside the local review.
2. If the retired Firebase project still exists, review API restrictions, Auth settings, rules and billing usage. Revoke the old web key if the project no longer needs it. If a legacy database was retained, review and invalidate historical recovery codes with the database owner.
3. Store the Atlas connection string, signing key and any future recovery provider credentials in backend secret settings. The frontend build needs only the same-origin `/api` path.

## Deployment readiness

The application starts and builds on Node.js 24 LTS. The providers support this runtime. The local production-mode smoke verified backend headers and behavior. Cross-provider routing, CDN behavior and Atlas connectivity still require a hosted staging run. [Node.js release schedule](https://nodejs.org/en/about/previous-releases), [Vercel runtime versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), [Render Node version configuration](https://render.com/docs/node-version)

| Platform | Configuration to validate in staging |
| --- | --- |
| Vercel | Use `Frontend/`, Node 24.x, `npm ci`, `npm run build` and `dist`. Route `/api/:path*` to the Render origin with the prefix stripped. Serve assets directly and apply the SPA fallback to frontend paths only. Keep API rewrites ahead of the fallback. Verify cookie and Origin forwarding, Set-Cookie propagation, no-store behavior and reloads on nested routes. [Vercel rewrites](https://vercel.com/docs/routing/rewrites), [Vercel SPA routing](https://vercel.com/docs/frameworks/frontend) |
| Render | Use `Backend/`, Node 24, `npm ci`, `npm start` and `/healthz`. Bind `0.0.0.0` on Render’s `PORT`. Review the proxy chain before setting `TRUST_PROXY`. Verify header normalization and realistic rate limiting for traffic through the CDN and through any reachable direct origin. [Render web services](https://render.com/docs/web-services), [Render health checks](https://render.com/docs/health-checks), [Express proxy guidance](https://expressjs.com/guide/behind-proxies/) |
| MongoDB Atlas | Use a dedicated demo database and database user with permissions to use the application collections and required indexes. Restrict incoming database access to trusted Render egress ranges or private connectivity. Test credentials, TLS/SRV connectivity and index readiness before opening staging traffic. [Atlas database users](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/), [Atlas IP access lists](https://www.mongodb.com/docs/atlas/security/ip-access-list/), [Render egress](https://render.com/docs/outbound-ip-addresses) |

### Production environment

| Variable | Usage |
| --- | --- |
| `NODE_ENV`, `HOST`, `PORT` | Use `production`, the Render bind address and its assigned port. |
| `MONGODB_URI` | Backend-only Atlas connection string for the dedicated demo database. |
| `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE` | Fresh backend signing secret of at least 32 bytes and environment-specific claims. |
| `APP_ORIGIN` | Exact HTTPS browser origin, without a path or trailing slash. Use a separate backend configuration for a separate staging origin. |
| `TRUST_PROXY` | Leave unset until trusted proxy ranges and forwarded-header behavior are verified. Configure only the verified boundary. |
| `RECOVERY_MODE` | Start with `disabled`. If verified delivery is added, set `RESEND_API_KEY` and `RECOVERY_FROM` in the backend. Mailbox recovery is local only. |

Production emits `__Host-lp_session` with `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/` and no Domain attribute. The browser must see both application and API on the same HTTPS origin for this cookie flow. Preserve the original Origin and Fetch Metadata headers and exempt API responses from caching. The backend checks the configured origin and denies cross-site state changes. Verify these interactions through the actual Vercel–Render chain before enabling public access.

### Remaining gates and deployment sequence

1. Rotate any reused credentials, provision the dedicated staging database, set the backend environment, and verify readiness and startup index creation.
2. Configure the same-origin routing in staging. Verify protected routes, session cookies, denied cross-site requests, public tracking’s limited fields and client IP handling through the intended proxy chain.
3. Define hosted operator access before showing agent workflows. The existing operator command is loopback-test-only. Use a separately reviewed, audited operator job or deployment seed for synthetic agents and shipments. Keep role assignment server-owned and reuse the assignment service’s state checks. Until that exists, demonstrate fulfillment locally or with the retained screenshots.
4. Use fictitious addresses and accounts for the hosted walkthrough. Set a data retention policy and validate recovery delivery before enabling it. Open wider access after the hosted checks pass and the supported demo scope is clear.

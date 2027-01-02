# Deployment guide

This runbook is for an approved deployment of LogisticPro to MongoDB Atlas, Render and Vercel. Start with a restricted staging environment and fictional data. Keep provider connections, pushes and deployments pending until the repository owner approves them. The frontend uses one canonical HTTPS origin for both the React app and its API.

## 1. Create the MongoDB Atlas database

1. Create a dedicated Atlas project and cluster for the demonstration. Use separate databases and credentials for staging and any public deployment. Choose a region near the intended Render service.
2. Choose an explicit database name, such as `logisticpro_demo_staging`. Include it in the connection URI. The API initializes its collections and indexes on startup.
3. Use only synthetic records. Keep existing development, test and production datasets separate from the demo. [Connect to an Atlas cluster](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/)

## 2. Configure database access and credentials

1. Under **Database Access**, create a dedicated application database user with `readWrite` scoped to the demo database. The API needs data writes and index creation. Keep Atlas administration separate from the application account.
2. Under **Network Access**, allow the Render service’s verified outbound ranges, or use approved private connectivity where supported. If the ranges become available only after creating the service, leave Atlas closed and retry the first backend deploy once the narrow access rule is configured. Avoid an unrestricted IP allowlist.
3. In Atlas, use **Connect → Drivers** to obtain the TLS SRV connection URI. Use the actual cluster host, database user and percent-encoded password. Keep the completed URI in Render’s backend environment.

```text
mongodb+srv://<encoded-user>:<encoded-password>@<atlas-cluster-host>/logisticpro_demo_staging?retryWrites=true&w=majority
```

Verify startup and index creation from Render in step 5. [Atlas database users](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/), [Atlas IP access lists](https://www.mongodb.com/docs/atlas/security/ip-access-list/), [Render outbound ranges](https://render.com/docs/outbound-ip-addresses)

## 3. Prepare and push the repository to GitHub

1. Review tracked deletions and changes, the Git index, and new files in `git status --short`. Run `git diff --check` and `git diff --cached --check`. Confirm test sources, lockfiles, deployment files and screenshots are included. Review ignore rules with `git check-ignore Backend/.env Frontend/.env.local Frontend/.vercel/project.json`.
2. Resolve the [historical credential checks](#historical-credential-rotation) and scan the candidate contents with redacted results. Keep environment files, credentials, mailboxes and generated reports out of the commit.
3. After approval, create or use the intended private GitHub repository or approved staging branch. Stage the reviewed paths, check the resulting index again, commit, then push that branch to the verified remote. Limit provider access to this repository and branch. Keep repository visibility private until publication is approved. [GitHub guidance on adding local code](https://docs.github.com/en/repositories/creating-and-managing-repositories/adding-locally-hosted-code-to-github)

## 4. Create the Render backend service

Use **New → Blueprint** and choose the approved repository and branch. The root [`render.yaml`](../render.yaml) declares one Node web service. If setting up the service manually, enter the equivalent values below. Applying a Blueprint can create resources and trigger an initial deployment. Confirm the region, cost and access arrangements before applying it.

| Setting | Value |
| --- | --- |
| Root directory | `Backend` |
| Runtime | Node.js 24 LTS |
| Build command | `npm ci --omit=dev` |
| Start command | `node index.js` |
| Health check path | `/healthz` |
| Auto-deploy | Off while preparing and verifying the release |
| Instance plan | The Blueprint specifies Free for initial demo setup. Confirm availability and cold-start behavior, or review and approve a different plan before applying it. |

Render supplies the port and terminates TLS before forwarding to Express. The Node process binds to `0.0.0.0` and handles the platform’s `SIGTERM` directly. The application waits for MongoDB connectivity and index readiness before listening and drains HTTP before closing MongoDB when it shuts down. [Render Blueprint reference](https://render.com/docs/blueprint-spec), [Render web services](https://render.com/docs/web-services), [Render health checks](https://render.com/docs/health-checks), [Render shutdown behavior](https://render.com/docs/deploys#graceful-shutdown)

## 5. Configure Render environment variables

Set the values in the service’s **Environment** settings, or supply the initial values when Render prompts for the Blueprint’s `sync: false` entries.

| Variable | Value or requirement |
| --- | --- |
| `NODE_VERSION` | `24.x` to stay on the Node 24 release line. |
| `NODE_ENV` | `production`. |
| `HOST` | `0.0.0.0`. |
| `PORT` | Use the platform-assigned value. |
| `MONGODB_URI` | Atlas URI from step 2 for the dedicated database. The cluster must support MongoDB transactions. |
| `APP_ORIGIN` | Exact canonical frontend origin, for example `https://staging.example.com`. Use the actual hostname and omit the trailing slash, path and query. |
| `JWT_SECRET` | Fresh random value of at least 32 bytes. Generate one per environment with `openssl rand -hex 32` and store it in Render. |
| `LOGISTICPRO_ORIGIN_SECRET` | A separate high-entropy random value that exactly matches the server-side Vercel setting. Production startup rejects a missing or invalid value. |
| `JWT_ISSUER` | Environment-specific label, such as `logisticpro-staging`. |
| `JWT_AUDIENCE` | Environment-specific client label, such as `logisticpro-staging-web`. |
| `MAPS_PROVIDER`, `GEOAPIFY_API_KEY` | Use `geoapify` and a private Geoapify Free-plan key. Production requires these settings. |
| `RECOVERY_MODE` | Defaults to `disabled` for health-only bootstrap. Use `resend` with `RESEND_API_KEY` and a verified `RECOVERY_FROM`, or configure `emailjs` as described below. Reserve `mailbox` for local development and automated tests. |
| `TRUST_PROXY` | Leave unset until the complete ingress chain and header normalization are verified. |

If the frontend hostname is pending, use a controlled staging domain you intend to attach in step 7. When no staging hostname is available yet, `https://frontend-pending.invalid` allows a health-only bootstrap. Replace it with the real origin before sign-in or customer testing. A provisional origin value is configuration, so restrict staging ingress separately.

After network access is configured, manually deploy the approved revision. Verify that the assigned Render HTTPS URL serves `GET /healthz` with HTTP 200 and `{"ready":true}`. Use the service dashboard and sanitized logs to diagnose missing configuration, SRV/TLS, database access or index failures. Production health has no `isolatedTest` marker. [Render Node version](https://render.com/docs/node-version)

After approval, configure the free Geoapify project and enter the staging service coverage and lane records. See the [Geoapify configuration guide](demo.md#geoapify-free-plan-setup) and [database reference](database.md). The API checks the MongoDB topology and executes a transaction probe before accepting hybrid traffic.

### Enable EmailJS on Render

1. In EmailJS, use the connected Gmail service, set API access to **Server-side**, and keep private key authentication required. Set both templates’ **To Email** field to `{{email}}`. The invitation template uses `{{name}}`, `{{role}}`, and `{{activation_link}}`. The recovery template uses `{{reset_link}}`. Use escaped template variables and avoid link tracking or URL rewriting for these links. [Official EmailJS Node.js setup](https://www.emailjs.com/docs/examples/nodejs/), [EmailJS template variables](https://www.emailjs.com/docs/user-guide/dynamic-variables-templates/)
2. After approval, open **Render → logisticpro-api → Environment**. In one update, set `RECOVERY_MODE=emailjs`, `EMAILJS_SERVICE_ID`, `EMAILJS_INVITE_TEMPLATE_ID`, `EMAILJS_RECOVERY_TEMPLATE_ID`, `EMAILJS_PUBLIC_KEY`, and `EMAILJS_PRIVATE_KEY` using the configured service and template IDs and the account keys. Keep all five settings on Render. Confirm `APP_ORIGIN` is the canonical HTTPS frontend origin with no trailing slash. The Blueprint leaves the provider settings dashboard-managed.
3. Manually deploy the approved backend revision to Render and check `/healthz`. From the protected frontend, invite a fictional staff account to a controlled mailbox and request a password reset for a separate controlled account. Confirm each message uses the right template and leads to the canonical frontend, where its link works once within 15 minutes. The frontend requires no redeploy for this provider change.

EmailJS and the Gmail sender handle messages containing sensitive activation and reset links. Restrict access to the EmailJS and Gmail accounts and review message retention. The backend reports generic delivery failures and never retries automatically. After five seconds the app treats the send as failed and invalidates the pending token. The SDK cannot cancel an in-flight send, so a delayed email can arrive with an unusable link. In that case, request a fresh reset or use the admin reinvite action.

## 6. Create the Vercel frontend project

Set the optional `VITE_GEOAPIFY_TILE_KEY` to an origin-restricted Geoapify browser key for the tile layer. Store the private geocoding and routing key only in Render. Rebuild the frontend after changing the browser key.

1. Import the approved GitHub repository and configure **Root Directory** as `Frontend`. Use the Vite preset and select **Node.js 24.x** in Build and Deployment settings. Ensure the initial environment is restricted to the approved staging audience.
2. The [Vercel configuration](../Frontend/vercel.json) sets `npm ci` with the Cypress desktop download disabled, `npm run build`, and `dist`. It registers [server-side Routing Middleware](../Frontend/proxy.js) for `/api` and its subpaths. Vercel supports this Node.js middleware alongside Vite on Hobby. [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite), [Routing Middleware](https://vercel.com/docs/routing-middleware), [proxy configuration](https://vercel.com/docs/project-configuration/vercel-json#proxy)
3. Keep **All Deployments** protection enabled. Use the approved stable preview alias as the canonical origin when validating this staging setup. Arbitrary per-commit preview hostnames are outside that origin configuration. [Vercel static configuration](https://vercel.com/docs/project-configuration/vercel-json), [Vercel Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), [Vercel deployment protection](https://vercel.com/docs/deployment-protection)

## 7. Configure the API proxy and final domain

1. For the existing service, reuse the ingress secret already configured on both platforms. For a new environment, generate one using `openssl rand -hex 32` in a private terminal or a password manager. Use a different value from `JWT_SECRET`. Store it only in the hosted secret settings. Keep it out of source files, logs, frontend environment files and all `VITE_` variables.
2. In **Vercel → Project Settings → Environment Variables**, verify `LOGISTICPRO_ORIGIN_SECRET` is available to **Preview** for `fix/vercel-deployment` and matches **Render → logisticpro-api → Environment**. Add it to **Production** only when you intend that environment to use this same Render service. Confirm Render uses `NODE_ENV=production` and the exact canonical HTTPS frontend `APP_ORIGIN`, with no trailing slash, path or query.
3. Check the public `GET /healthz` returns 200 with `{"ready":true}` and a direct API request without the secret returns 403. Render already passed these checks for this proxy change and needs no redeployment for it.

   ```sh
   curl -i https://logisticpro-api.onrender.com/healthz
   curl -i https://logisticpro-api.onrender.com/user/session
   ```

4. After approval, deploy the frontend revision to Vercel Preview. Keep **All Deployments** protection enabled and use an authorized browser on the canonical origin. A signed-out `GET /api/user/session` should return the API’s JSON 401 and `Cache-Control: no-store`. A JSON 503 from middleware means the preview secret is missing or invalid. A Render JSON 403 with `Access denied` means the request failed ingress. Check `/api/healthz` separately. Render exempts health from ingress, so its 200 alone does not verify secret forwarding.
5. Sign in with an approved fictional account, refresh a deep link, run a GraphQL query and a permitted write, then download a shipment PDF. Verify session 200, cookie attributes, the PDF’s `Content-Type` and `Content-Disposition`, and `Cache-Control: no-store` on API responses. Keep the proxy secret out of browser requests and responses.

Routing Middleware overwrites any incoming `x-origin-secret` and uses a native external rewrite to the fixed Render origin. The rewrite preserves the query, method, body and session and CSRF headers. It disables external rewrite caching. Non-API paths serve existing assets before the SPA fallback. Local development and tests can leave the setting empty for a direct local API. [Vercel middleware rewrite API](https://vercel.com/docs/routing-middleware/js-reference), [Vercel external rewrites](https://vercel.com/docs/routing/rewrites)

Vercel documents a 4 MB request-body limit for Routing Middleware. The current API accepts JSON up to 32 KiB and has no multipart upload endpoint. `skipMiddlewareRequestBody` delivers request bodies to Render without copying them to middleware. The external rewrite also forwards responses without buffering PDF downloads in middleware. Verify private PDF downloads on the protected preview before wider use. [Vercel middleware limits](https://vercel.com/docs/routing-middleware#limits-on-requests), [request body forwarding](https://vercel.com/docs/project-configuration/vercel-json#skipmiddlewarerequestbody)

Coordinate rotation across the two services. The application accepts a single ingress secret, so schedule a short maintenance window if needed to redeploy both with the replacement value.

### Review the trusted proxy boundary

Express uses the peer address by default. Behind Vercel and Render, that can cause multiple visitors to share an API rate limit. Before enabling wider access, review which ingress points can reach Render, which proxies overwrite forwarded headers and how the chain identifies the originating client. If appropriate, set `TRUST_PROXY` to the verified proxy IP addresses or CIDRs understood by Express. Check both the expected proxied path and any reachable direct-origin path. Avoid unconditional forwarding trust and fixed hop assumptions when paths differ.

The ingress secret protects the Render API while Vercel deployment protection gates the frontend. Only the readiness endpoint is public at Render. Keep browser origin and CORS checks enabled alongside ingress. [Express behind proxies](https://expressjs.com/guide/behind-proxies/), [Vercel origin protection](https://vercel.com/docs/routing/rewrites#restricting-your-origin-to-vercel-traffic)

## 8. Verify production authentication and cookies

1. In a clean browser on the canonical frontend URL, register a fictional account. In DevTools, confirm the login or registration response came from the frontend’s `/api` path and set `__Host-lp_session` with `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/` and no Domain attribute. Check the cookie attributes without copying its value.
2. Open and reload a protected page. Confirm that `GET /api/user/session` succeeds and carries `Cache-Control: no-store`. Sign out, then verify the protected route requires sign-in and the session endpoint returns 401.
3. With a synthetic test account, verify that requests with a foreign Origin are rejected. The backend checks an exact Origin value, blocks cross-site browser writes through Fetch Metadata and limits credentialed CORS to the named origin. Keep password recovery disabled until a real provider and end-to-end recovery have been verified.

## 9. Verify GraphQL and REST connectivity

- On the frontend host, `GET /api/healthz` should return HTTP 200 and JSON. A nonexistent API path should return a backend error with an appropriate HTTP status and `no-store`. A direct visit to `/orders` should load the frontend and restore the session or show sign-in. Verify the JavaScript, CSS and image assets load.
- While signed in, open **Account settings** and **Shipments**. In DevTools, verify the browser sends JSON POSTs to `/api/graphql` and receives the signed-in user’s profile and history. Verify a signed-out request receives 401. Inspect the response body for GraphQL errors as well as the HTTP status. Use an application query for this check because production introspection is disabled.
- Repeat a session-dependent GET across independent browser sessions and verify the results remain isolated and uncached. Check response type, `Cache-Control` and cache diagnostics when present. Keep authorization-dependent endpoints out of all CDN caches.

## 10. Test the complete hosted customer workflow

1. As a fictional customer, create a draft, save pickup details and reload. Resume from the same draft. Enter a fictional delivery address and parcel, review the itemized quote, and confirm the simulated COD booking.
2. Copy the tracking reference and open the public tracking page in a separate signed-out browser. Verify the displayed status and events are correct and the response excludes private contact, account and payment data.
3. Confirm a separate sample booking, then cancel it before pickup. Reload the order and confirm the cancellation persists. Verify the cancelled shipment cannot advance through fulfillment.

## 11. Verify hosted role and ownership restrictions

- Use two controlled customer accounts to check that one cannot open or cancel the other’s private order through REST. GraphQL should reject requests for another customer’s account and order data. Verify a customer receives 403 from the agent-only API.
- Provision the administrator with `node scripts/operations.js provision-admin EMAIL` in an operator-controlled environment with access to the staging database and API settings. Supply the password via stdin from a private terminal or approved secret mechanism. The command creates a new account and records the provisioning audit event.
- Configure staging’s private mail provider, then invite staff through **Riders** and **Hub managers**. Use receiving mailboxes controlled by the test team. Verify role isolation and cross-hub refusal, disable an account, and check that its existing browser session loses access.
- Run the direct, deferred dispatch and intercity scenarios in the [role walkthrough](demo.md) using addresses and routes authorized for the staging network. Verify live provider responses, planned route attribution and the public tracking disclosure boundary.

### Hosted demonstration and retention

Use short-lived operator credentials and a separate staging database. Approve the staging test identities and the data retention window before running fixtures.

Use fictional contact details and controlled test mailboxes for staging invitations. Use example.test email addresses for isolated mailbox verification. Keep the portfolio disclaimer visible and explain that COD entries are simulated. Keep staging behind a verified access gate until a synthetic-only data policy can be enforced. Application forms currently accept ordinary input, so open registration requires a separately approved privacy and abuse-control plan.

For a small guided demo, set a **30-day** maximum for fixture accounts, drafts, saved addresses and bookings. Review fixtures weekly, expire operator access at the end of each session and revoke sign-in sessions for retired accounts. Assign an owner to review and approve a cleanup that verifies the fixture database and the exact fixture set, accounts for related records and aligns backups with the retention policy. This phase defines the policy. Cleanup remains an operator responsibility until a separately reviewed mechanism exists.

## 12. Review GitHub Actions results

Open **Actions → LogisticPro CI** for the exact candidate revision. Require both jobs to pass. The frontend job runs the locked install, ESLint and build. The backend uses disposable standalone and replica-set MongoDB instances and a private mailbox. Keep browser suites and JMeter on isolated local environments. Record the first hosted CI result in the release evidence before promoting the revision. [GitHub Actions for Node.js](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs)

## 13. Publish the verified live URL

After the owner approves publication and the hosted checks pass on the canonical production domain, add the verified frontend URL to the root README and GitHub About website field. Check links in a signed-out browser. Describe the project as a portfolio demo and list only verified functionality. Record the release revision, verification date and supported scope alongside the deployment evidence.

### Historical credential rotation

- Treat historical hardcoded JWT signing material as exposed. A legacy Firebase browser key is also present in Git history. Before publishing, confirm that no environment still relies on them. Replace reused secrets with new per-environment keys, coordinate a restart across instances and invalidate surviving legacy sessions.
- If the retired identity-provider project still exists, review key restrictions, data access rules and billing. Retire unused keys and review any retained legacy recovery data with its owner.
- Keep Git history intact unless the owner separately approves a rewrite. Deleting or rewriting historical files does not substitute for rotating any credential that was exposed.

## PDF and handover verification

Keep `APP_ORIGIN` set to the canonical HTTPS frontend origin because shipping labels encode that origin in the tracking QR. Confirm private PDF downloads through the same-origin proxy. Confirm replica-set transactions, configure demonstration prices and verify live provider coverage before approved staging use.

Rotate JWT credentials through the existing coordinated session procedure. Active handover codes also become invalid when this key rotates. Issue a fresh customer code after rotation. Keep codes and browser-side tile keys out of operational logs, and accept OTPs only through the rider workflow.

## Configuration profiles

| Profile | Configuration |
| --- | --- |
| Local legacy or smoke | `MAPS_PROVIDER=disabled` permits a standalone MongoDB and the legacy workflow. |
| Local coordinated demo | Set `MAPS_PROVIDER=demo` on a separate local replica-set database and seed that disposable database only. Use the seeded PINs and fictional addresses. |
| Local live-provider check | Set `MAPS_PROVIDER=geoapify`, keep the server key private, and verify active real service areas and lanes. Synthetic addresses and demo network records are outside live serviceability. |
| Hosted preview | Requires HTTPS, Geoapify, a transaction-capable MongoDB deployment and a canonical frontend origin. Use verified mail delivery to invite staff; recovery disabled is suitable for initial health checks only. |

Set the profile in the intended backend environment file and restart the API. Confirm readiness through the Vite proxy or hosted frontend origin. Keep the optional frontend tile key origin-restricted and rebuild when that key changes. Avoid switching provider against the database used for an unrelated demo.

Vercel external rewrites, Render Node web services and Atlas deployments with replica-set transactions fit the current architecture. Verify the deployed proxy with both `/api/healthz` and the signed-out `/api/user/session` check in step 7. Validate direct SPA routes and shipping-label QR URLs against the canonical hostname. Render Free can spin down, pausing background dispatch while the service is asleep. [Vercel rewrites](https://vercel.com/docs/routing/rewrites), [Render Free](https://render.com/docs/free), [Render Node versions](https://render.com/docs/node-version), [Atlas client connections](https://www.mongodb.com/docs/atlas/driver-connection/), [MongoDB transaction requirements](https://www.mongodb.com/docs/manual/core/transactions-production-consideration/)

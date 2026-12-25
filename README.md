# LogisticPro

LogisticPro is a full-stack logistics portfolio project. A customer can save a shipment draft, get a server-calculated quote, confirm a sample booking and track recorded delivery events. A delivery agent can advance assigned shipments and record simulated cash-on-delivery (COD) status.

**Demo only.** Use fictional accounts and addresses. LogisticPro provides no real courier service, GPS tracking or cash collection.

![LogisticPro landing page with booking and public tracking](docs/screenshots/phase-4/home-1440.png)

| Customer workspace | Delivery-agent workspace |
| --- | --- |
| ![Customer dashboard with shipment totals and recent bookings](docs/screenshots/phase-4/customer-dashboard-1440.png) | ![Agent dashboard with an assigned pickup](docs/screenshots/phase-4/agent-assignments-1440.png) |

More views are available in the [Phase 4 screenshot gallery](docs/reports/PHASE_4_REPORT.md#representative-screenshots). These captures use isolated sample accounts.

## Features

| Customer | Delivery agent |
| --- | --- |
| Create and resume drafts through pickup, delivery, parcel and review steps. | See assigned shipments and the contact details for each active stop. |
| Reuse saved addresses, review itemized INR pricing and confirm a simulated COD booking. | Record pickup, transit and delivery in order. Confirm simulated COD collection at delivery. |
| Search and filter shipment history, copy the tracking reference and cancel eligible bookings before pickup. | Review assignment totals calculated from authorized shipment records. |

Public tracking exposes the reference, status and recorded shipment dates. Addresses, contact details and payment records stay within authorized views.

## Technology and architecture

| Layer | Technologies |
| --- | --- |
| Browser | React 18, React Router, CSS Modules, Vite and Lucide icons |
| API | Node.js 24 LTS, Express REST, Apollo Server and GraphQL |
| Data and identity | MongoDB, Mongoose, bcrypt password hashing and JWT sessions |
| Verification | Node test runner, Cypress, Selenium/TestNG, JMeter and GitHub Actions |
| Deployment target | Vercel frontend, Render API and MongoDB Atlas |

```mermaid
flowchart LR
    Browser["Browser<br/>Customer, agent or tracking visitor"]
    Site["Vercel<br/>React SPA"]
    API["Render<br/>Express REST and Apollo GraphQL"]
    DB[("MongoDB Atlas<br/>Users, sessions and shipments")]

    Browser -->|"HTTPS pages and assets"| Site
    Browser -->|"Same-origin /api requests"| Site
    Site -->|"External HTTPS rewrite strips /api"| API
    API -->|"Mongoose over TLS"| DB
```

In local development, Vite proxies the same `/api` paths to Express. The browser uses relative URLs in both environments.

- **REST** handles sign-in, session management, draft writes, quotes, COD booking, public tracking and agent status changes. A revision check protects draft updates, and booking confirmation persists the quote, payment state and shipment event together.
- **GraphQL** serves authenticated profile, history, parcel and payment queries over JSON `POST /api/graphql`. Resolvers enforce the same account and shipment ownership rules as REST. The API bounds query complexity and pagination.
- **Authentication** uses bcrypt and a 30-minute JWT in an HttpOnly cookie. Production uses the secure, host-only `__Host-lp_session` cookie. The API checks the signed claims, server-side session record and account session version. Logout revokes the session. The backend derives customer ownership and trusted agent assignments from the authenticated account.

## Project structure

```text
Frontend/               React app, Cypress specs and Vercel routing
Backend/                Express REST, GraphQL, Mongoose and API regression tests
selenium-tests/         Java WebDriver and TestNG tests
jmeter/                 Two local REST smoke plans
.github/workflows/      GitHub Actions lint, build and API regression checks
docs/                   Deployment and testing guides, reports and screenshots
render.yaml             Render service Blueprint
```

## Run locally

Use **Node.js 24 LTS** (`.nvmrc`), npm and a local MongoDB instance. MongoDB 7.0 was used for local verification. Browser and REST smoke prerequisites are listed in the [testing guide](docs/testing.md).

1. Start MongoDB on loopback. Copy [the backend environment example](Backend/.env.example) to `Backend/.env` and edit it locally. Generate a fresh `JWT_SECRET` with `openssl rand -hex 32`.
2. Install dependencies from the repository root.

   ```sh
   npm --prefix Backend ci
   npm --prefix Frontend ci
   ```

3. Start the backend and frontend in separate terminals.

   ```sh
   npm --prefix Backend start
   npm --prefix Frontend run dev
   ```

4. Open `http://localhost:5173` using the example configuration. Check `/api/healthz` on the same origin for `{"ready":true}`. If Vite uses a different host or port, update `APP_ORIGIN` to match and restart Express.

### Local environment

| Location | Variables | Purpose |
| --- | --- | --- |
| `Backend/.env` | `MONGODB_URI`, `APP_ORIGIN` | Local database URI and exact frontend origin. |
| `Backend/.env` | `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE` | Signing key of at least 32 bytes and expected JWT claims. |
| `Backend/.env` | `NODE_ENV`, `HOST`, `PORT` | Use `development`, loopback and port 8000 for the example setup. |
| `Backend/.env` | `RECOVERY_MODE`, `RECOVERY_MAILBOX_DIR`, `TRUST_PROXY` | Recovery defaults to disabled. Use a private mailbox for isolated tests, and leave proxy trust unset locally. |
| `Frontend/.env` | `DEV_API_TARGET` | Override the Vite dev and preview target if Express uses a different local origin. See [the frontend example](Frontend/.env.example). |

Production settings and their approval gates are in the [deployment guide](docs/deployment.md). Keep signing keys and database credentials in backend environment settings.

## Try the demo

1. Sign up as a fictional customer, then choose **Create shipment**. Fill pickup and delivery details, optionally save an address, and enter the parcel details. Refresh after saving a step to see draft continuation.
2. Check the quote, confirm the simulated COD booking and copy the `TRK…` reference. Open **Track shipment** in a signed-out browser and verify that it shows only the public tracking details.
3. For the agent walkthrough, use the [isolated test setup](docs/testing.md#start-disposable-services). Create a confirmed sample booking there and register `agent@example.test` as a separate fictional account. Run these commands from the repository root in the same test shell. Replace the private order ID with the one shown in the customer's order details.

   ```sh
   (
     cd Backend
     export NODE_ENV=test HOST=127.0.0.1 RECOVERY_MODE=disabled
     export MONGODB_URI="$TEST_MONGODB_URI" APP_ORIGIN="$TEST_FRONTEND_URL"
     export JWT_SECRET="$(openssl rand -hex 32)" JWT_ISSUER=local-demo JWT_AUDIENCE=local-demo
     node scripts/shipments.js provision agent@example.test
     node scripts/shipments.js assign '<PRIVATE_ORDER_ID>' agent@example.test
   )
   ```
4. Sign in as the agent and open **Assignments**. Record pickup, transit and delivery with simulated COD collection. Reload public tracking to see the new events. Use a separate booking to try cancellation before pickup.

## Testing and CI

Run frontend checks with `npm --prefix Frontend run lint -- --max-warnings 0` and `npm --prefix Frontend run build`. The [testing guide](docs/testing.md) gives commands for backend regression, Cypress, Selenium and both JMeter plans against disposable local services.

The [GitHub Actions workflow](.github/workflows/ci.yml) defines frontend lint and build and backend regression with a job-scoped MongoDB instance. The [Jenkins coursework record](docs/coursework/jenkins.md) describes historical runs.

| Check | Recorded result |
| --- | --- |
| Phase 6 frontend build and lint | Passed locally on Node.js 24 with zero lint warnings. |
| Phase 5 backend regression | 16 passed. |
| Phase 5 Cypress and Selenium | 7 Cypress tests and 6 Selenium tests passed. |
| Phase 5 JMeter | Both plans passed 7 samples each in local smoke runs. |
| Phase 5 browser workflows | Customer and agent flows passed. Layout checks covered five widths from 320 to 1440 px. |

See the [Phase 5 verification report](PHASE_5_REPORT.md#verification-results) and [Phase 6 readiness report](PHASE_6_REPORT.md) for scope and evidence. Hosted CI and staging verification are release gates.

## Deployment

After approval, provision a dedicated Atlas demo database, apply the [Render Blueprint](render.yaml), then create the Vercel project with `Frontend/` as its root. Set **`LOGISTICPRO_API_ORIGIN`** in Vercel to the actual Render HTTPS origin and set **`APP_ORIGIN`** in Render to the canonical frontend HTTPS origin. The [deployment guide](docs/deployment.md) covers credential rotation, network access, verification and publication.

## Known limitations

- Pricing and cash-on-delivery records are simulated. Shipment progress comes from recorded events.
- Hosted agent provisioning requires a separately reviewed operator process. The current operator CLI is limited to disposable local tests.
- The demo starts with password recovery disabled. Some historical imports are read-only, and history queries are bounded.
- The public release depends on hosted routing, cookie, access-control and retention checks described in the [Phase 6 report](PHASE_6_REPORT.md).

[Technical audit](docs/reports/AUDIT_REPORT.md) · [Phase 1](docs/reports/PHASE_1_REPORT.md) · [Phase 2](docs/reports/PHASE_2_REPORT.md) · [Phase 3](docs/reports/PHASE_3_REPORT.md) · [Phase 4](docs/reports/PHASE_4_REPORT.md) · [Phase 5](PHASE_5_REPORT.md) · [Phase 6](PHASE_6_REPORT.md)

# LogisticPro

LogisticPro is a full-stack logistics portfolio project for direct local deliveries and hub-based shipments between configured service areas. It supports quotes, cash-only booking, automated local dispatch, hub custody and tracking through four role-specific workspaces.

**Demo only.** Use fictional accounts and addresses. LogisticPro provides no real courier service, GPS tracking or cash collection.

![LogisticPro landing page with booking and public tracking](docs/screenshots/phase-4/home-1440.png)

| Customer workspace | Delivery-agent workspace |
| --- | --- |
| ![Customer dashboard with shipment totals and recent bookings](docs/screenshots/phase-4/customer-dashboard-1440.png) | ![Agent dashboard with an assigned pickup](docs/screenshots/phase-4/agent-assignments-1440.png) |

See the [Phase 7 admin and hub screenshots](PHASE_7_REPORT.md#screenshots) and the [Phase 4 screenshot gallery](docs/reports/PHASE_4_REPORT.md#representative-screenshots). These captures use isolated sample accounts.

## Features

| Workspace | Typical tasks |
| --- | --- |
| Customer | Save and resume booking drafts, manage addresses, obtain a quote, confirm a cash booking, review assignment and shipment history, and cancel before pickup. |
| Delivery agent | Go online or offline, check workload, work assigned stops, record progress and confirm simulated cash collection. |
| Hub manager | Review assigned hubs, verify parcel references, receive shipments into inventory and record onward handovers. |
| Administrator | Manage accounts, assignments, hubs, service areas, transport routes, operational settings, cash and audit activity. |

Public tracking exposes the reference, status and recorded shipment dates. Addresses, contact details and payment records stay within authorized views.

## Technology and architecture

| Layer | Technologies |
| --- | --- |
| Browser | React 18, React Router, CSS Modules, Vite, Leaflet and Lucide icons |
| API | Node.js 24 LTS, Express REST, Apollo Server and GraphQL |
| Maps | Geoapify geocoding, autocomplete and routing, plus a deterministic demonstration provider |
| Data and identity | MongoDB, Mongoose, bcrypt password hashing and JWT sessions |
| Verification | Node test runner, Cypress, Selenium/TestNG, JMeter and GitHub Actions |
| Deployment target | Vercel frontend, Render API and MongoDB Atlas |

See [Phase 7 architecture](docs/architecture.md) for shipment and custody diagrams, the [database reference](docs/database.md) for indexes and data migration, and the [API reference](docs/api.md) for role-scoped endpoints.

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

Use Node.js 24 LTS, npm and MongoDB 7 or newer. Phase 7 uses MongoDB transactions. The [local setup and demonstration guide](docs/phase7-demo.md) sets up a disposable single-node replica set, test identities and email delivery without touching the development database.

```sh
npm --prefix Backend ci
npm --prefix Frontend ci
```

For the Phase 7 walkthrough use `MAPS_PROVIDER=demo` with the isolated replica set. For existing coursework smoke tests, use `MAPS_PROVIDER=disabled` with isolated Phase 6-compatible fixtures. The [backend environment example](Backend/.env.example) and [frontend environment example](Frontend/.env.example) describe the configuration.

## Try the demo

The [role and workflow guide](docs/phase7-demo.md) covers a direct delivery with auto-assignment, confirmation while all riders are offline, and a complete Pune-to-Mumbai hub transfer. The synthetic network covers configured PIN codes in Mumbai, Pune, Ahmedabad, Bengaluru and Delhi.

## Testing and CI

Run frontend checks with `npm --prefix Frontend run lint -- --max-warnings 0` and `npm --prefix Frontend run build`. The [testing guide](docs/testing.md) gives commands for backend regression, Cypress, Selenium and both JMeter plans against disposable local services.

The [GitHub Actions workflow](.github/workflows/ci.yml) defines frontend lint and build and backend regression against job-scoped standalone and replica-set MongoDB instances. The [Jenkins coursework record](docs/coursework/jenkins.md) describes historical runs.

| Check | Recorded result |
| --- | --- |
| Phase 6 frontend build and lint | Passed locally on Node.js 24 with zero lint warnings. |
| Phase 5 backend regression | 16 passed. |
| Phase 5 Cypress and Selenium | 7 Cypress tests and 6 Selenium tests passed. |
| Phase 5 JMeter | Both plans passed 7 samples each in local smoke runs. |
| Phase 5 browser workflows | Customer and agent flows passed. Layout checks covered five widths from 320 to 1440 px. |

See the [Phase 7 implementation and verification report](PHASE_7_REPORT.md), the [Phase 5 verification report](PHASE_5_REPORT.md#verification-results) and [Phase 6 readiness report](PHASE_6_REPORT.md) for scope and evidence. Hosted CI and staging verification are release gates.

## Deployment

After approval, provision a dedicated Atlas demo database, apply the [Render Blueprint](render.yaml), then create the Vercel project with `Frontend/` as its root. Set **`LOGISTICPRO_API_ORIGIN`** in Vercel to the actual Render HTTPS origin and set **`APP_ORIGIN`** in Render to the canonical frontend HTTPS origin. The [deployment guide](docs/deployment.md) covers credential rotation, network access, verification and publication.

## Known limitations

- Pricing and cash-on-delivery records are simulated. Shipment progress comes from recorded events.
- Staff setup uses expiring links delivered to their email. The administrator is provisioned by an operator with write access to the deployment database.
- The demo starts with password recovery disabled. Some historical imports are read-only, and history queries are bounded.
- The public release depends on hosted routing, cookie, access-control and retention checks described in the [Phase 6 report](PHASE_6_REPORT.md).

[Technical audit](docs/reports/AUDIT_REPORT.md) · [Phase 1](docs/reports/PHASE_1_REPORT.md) · [Phase 2](docs/reports/PHASE_2_REPORT.md) · [Phase 3](docs/reports/PHASE_3_REPORT.md) · [Phase 4](docs/reports/PHASE_4_REPORT.md) · [Phase 5](PHASE_5_REPORT.md) · [Phase 6](PHASE_6_REPORT.md)

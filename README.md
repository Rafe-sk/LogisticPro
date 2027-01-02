# LogisticPro

LogisticPro is a full-stack logistics portfolio project. It models direct deliveries and hub-based intercity shipments, from an address-verified quote to custody handovers, proof of delivery or return, and cash reconciliation.

**Portfolio demo.** LogisticPro is not a real courier service. It simulates cash collection, does not process real payments, and shows planned routes without live GPS tracking. Use fictional accounts and shipment data.

## What it does

| Role | Responsibilities |
| --- | --- |
| Customer | Save a booking draft, review an itemized quote, book a shipment, see notifications and shipment history, and download authorized documents. |
| Rider | Set availability, work assigned legs, record arrival and handover readiness, verify final handover and record simulated cash when due. |
| Hub manager | Work assigned hubs, verify incoming parcel details, reserve eligible riders and confirm physical release or receipt. |
| Administrator | Manage roles, service areas, hubs, lanes and versioned pricing. Review failed deliveries, authorize returns, supervise assignments, and reconcile cash and audit activity. |

- **Direct delivery.** A capacity-aware dispatch worker automatically reserves an eligible rider when one is available. Administrators can also assign eligible riders manually. The rider records pickup travel, arrival, collection, delivery travel and arrival. A one-time code verifies final handover.
- **Hub delivery.** Separate riders can handle pickup, intercity transport and last mile. An incoming rider must request receipt. An outbound rider must acknowledge readiness. A manager can manually assign eligible riders at their hub and must verify the parcel before transferring custody.
- **Failures and returns.** Operations reviews delivery failures, may authorize a second attempt, and can plan a return. Reverse hub legs use the same receipt and release rules. Existing cash records are preserved.
- **Pricing and cash.** Volumetric weight is parcel length × width × height in centimetres divided by a configurable divisor. The server takes the greater of actual and volumetric weight, rounds up to the billing increment, and combines weight and distance charges with configured fees in integer paise. Booking freezes the quoted price. Customers choose sender-paid pickup cash or receiver-paid delivery cash. The administrator sees filtered totals across all result pages.
- **Notifications and documents.** Shipment events write recipient-scoped inbox entries in the same transaction. The browser polls for updates. PDF shipping labels, booking and cash receipts, and delivery and return proofs have role and ownership checks. Label QR codes open public tracking, which returns an allowlist of coarse statuses and timestamps.
- **Routing.** Geoapify verifies addresses and calculates road geometry. Leaflet displays routes, verified stops and road-snapping connectors. The local demo provider gives deterministic results for seeded PINs.

## Architecture

```mermaid
flowchart LR
    UI["React · four workspaces"] --> Proxy["Same-origin /api"]
    Proxy --> API["Express REST + Apollo GraphQL"]
    API --> Auth["JWT cookie · persisted session · role and ownership"]
    API --> Maps["Geoapify or local synthetic provider"]
    Auth --> DB[("MongoDB replica set")]
    API --> Ops["Booking · dispatch · custody"]
    Ops --> DB
    Ops --> Inbox["Audit and notification writes"]
    Inbox --> DB
```

React, Vite and Leaflet power the frontend. Node.js 24, Express, Apollo and Mongoose power the API. REST handles writes, operational actions and public tracking. GraphQL handles authenticated profile, shipment and operations queries. Production uses secure HttpOnly cookies, origin checks, CSRF protection, database-backed rate limits, and GraphQL query budgets. Transactions serialize changes to capacity, custody and the cash ledger.

Read the [architecture](docs/architecture.md), [data model](docs/database.md), [API](docs/api.md) and [deployment guide](docs/deployment.md).

## Run locally

Use Node.js 24 and MongoDB 7 or later. Routed workflows require a replica set. The [isolated demo setup](docs/demo.md#start-the-isolated-services) includes replica-set initialization, test accounts and a local recovery mailbox.

```sh
npm --prefix Backend ci
CYPRESS_INSTALL_BINARY=0 npm --prefix Frontend ci
```

For a fresh checkout, copy `Backend/.env.example` to `Backend/.env` and `Frontend/.env.example` to `Frontend/.env.local`. Configure the backend MongoDB URI, exact frontend origin, JWT issuer and audience, and a private signing secret. Set `DEV_API_TARGET` to the local API address. Keep environment files private.

```sh
# Separate terminals, using the example ports
npm --prefix Backend start
npm --prefix Frontend run dev -- --host localhost --port 5173 --strictPort
curl --fail http://localhost:5173/api/healthz
```

Choose `MAPS_PROVIDER=demo` and a seeded isolated replica set for synthetic routes, or `geoapify` with the private server key and active real coverage for live provider routing. Restart the backend after changing profiles. The optional `VITE_GEOAPIFY_TILE_KEY` is a separate browser key restricted to the frontend origin. `APP_ORIGIN` is also the base URL for label QR codes and recovery links. See [environment profiles and hosting](docs/deployment.md#configuration-profiles).

## Testing and repository structure

Automated regression checks passed locally, including backend, frontend unit, Cypress, Selenium and JMeter smoke coverage. Frontend ESLint and the production build passed. The final hosted deployment was also checked. GitHub Actions runs the frontend and backend checks. See the [testing guide](docs/testing.md) for reproducible commands and coverage.

| Directory | Contents |
| --- | --- |
| `Backend/` | API, domain services, persistence and regression tests |
| `Frontend/` | Browser app, Cypress and Vercel configuration |
| `selenium-tests/`, `jmeter/` | Browser regression and API smoke tests |
| `.github/workflows/`, `docs/` | CI, operations documentation and screenshot gallery |

## Deployment

The hosted setup uses a Vercel frontend, Render API and transaction-capable MongoDB Atlas database. Browser API calls stay on the same origin and pass through Vercel Routing Middleware, which adds a server-side ingress secret before forwarding requests to Render. Render rejects direct API access without that secret. Vercel deployment protection gates hosted deployments. EmailJS can deliver staff invitations and password recovery from the backend when configured. See the [deployment guide](docs/deployment.md) for environment settings and operational checks.

## Application gallery

<img src="docs/screenshots/01-landing.png" width="900" alt="LogisticPro landing page with shipment booking and public tracking entry points">

| Customer dashboard | Shipment booking |
| --- | --- |
| <img src="docs/screenshots/02-customer-dashboard.png" width="440" alt="Customer dashboard showing shipment statistics and recent bookings"> | <img src="docs/screenshots/03-shipment-booking.png" width="440" alt="Shipment booking review with routing, parcel details and itemized pricing"> |

| Shipment tracking | Rider workspace |
| --- | --- |
| <img src="docs/screenshots/04-shipment-tracking.png" width="440" alt="Public shipment tracking page with recorded shipment milestones"> | <img src="docs/screenshots/05-rider-workspace.png" width="440" alt="Rider workspace showing assignment status, capacity and shipment actions"> |

| Hub workspace | Administrator dashboard |
| --- | --- |
| <img src="docs/screenshots/06-hub-workspace.png" width="440" alt="Hub manager workspace showing inventory and parcel handover queues"> | <img src="docs/screenshots/07-admin-dashboard.png" width="440" alt="Administrator dashboard showing shipments, rider dispatch and recorded cash totals"> |

| Notifications | Mobile workspace |
| --- | --- |
| <img src="docs/screenshots/08-notifications.png" width="440" alt="Notification inbox showing shipment updates and unread controls"> | <img src="docs/screenshots/09-mobile.png" width="240" alt="LogisticPro workspace on a phone with its mobile navigation"> |

# Phase 7 implementation report

LogisticPro now handles direct local deliveries and hub-based shipping in the existing React, Express and MongoDB application. Customers retain their draft, address book, quote, history and tracking flows. Admin, delivery-agent and hub-manager workspaces share the existing visual design. The synthetic service network covers configured PIN codes in five cities. It is a portfolio demonstration.

The local parent commit is `5ec044e`. Phase 7 changes are in the working tree. The verification used isolated databases, fictional identities, and temporary mailboxes.

## Implementation

- **Booking and pricing.** The server matches addresses to active service areas, classifies eligible local shipments by configurable cutoff and parcel rules, and requires a supported lane for hub deliveries. Confirmation uses the draft revision, server price and verified network version. When supplied, the reviewed plan reference protects the customer against a plan change between quote and confirmation.
- **Dispatch.** Confirmed direct shipments enter a persistent order-based queue. The API worker reacts to assignment and availability changes, then reconciles after restarts and on a bounded interval. Shipment custody, assignment state and payment are recorded separately. Admins can make eligible manual assignments and reassignments. Hub-based legs remain manual.
- **Custody.** Pickup, hub receipt, intercity dispatch and transit, destination receipt, last-mile dispatch and delivery are server-checked stages. The active reservation changes atomically with the leg and custody event. Hub managers may act only at assigned hubs, using the shipment tracking reference.
- **Security.** Public registration creates customers. An operator provisions the first administrator through the audited CLI. Admin staff invitations use a private, expiring one-time setup email. Role checks use the server-assigned role, and disabled accounts lose existing sessions. Private REST and GraphQL reads use the same identity and resource boundaries.
- **Cash.** Phase 7 records simulated recipient-paid cash at delivery. The payment record can represent sender cash at pickup. Checkout uses recipient cash at delivery. Values are recorded in paise using the existing server-calculated pricing.
- **Maps.** A provider interface separates Geoapify from deterministic demo results. The backend performs geocoding, autocomplete and routing. Leaflet displays authorized planned routes. Provider errors return a service or validation error, and production rejects missing or demo provider configuration.

## Database, assignment and state diagrams

The transaction locks the singleton operations settings document before taking an operational snapshot. Checks and event writes commit together. The previous assignment is closed in the shipment history when released or replaced. Capacity counts the current reservations, with no separate reservation counter to reconcile. The same mechanism serializes network coverage changes and recent bookings so deactivation cannot orphan active work.

See the [architecture and lifecycle diagrams](docs/architecture.md), [MongoDB models and migration procedure](docs/database.md), [REST and GraphQL contracts](docs/api.md), and [local role walkthrough](docs/phase7-demo.md).

## Files

| Area | Created or updated |
| --- | --- |
| Backend operations | Added `Backend/models/operationsModel.js`, `Backend/routes/operationsRoute.js`, `Backend/scripts/operations.js`, and the `administration.js`, `dispatch.js`, `maps.js`, `operations.js` and `planning.js` services. Extended order and user models, authentication, booking, agent routes, order/payment/user controllers, GraphQL schema and resolvers, server startup and backend environment configuration. |
| Frontend | Added `AdminWorkspace.jsx`, `HubWorkspace.jsx`, `Operations.module.css`, `OperationsUI.jsx`, `AddressSearch.jsx`, `PlannedRoute.jsx`, and `logistics.js`. Updated route protection, navigation, booking, tracking, customer and agent screens, shipment timeline and data refresh hooks. Added Leaflet and its locked dependency entry. |
| Verification and deployment | Added `Backend/test/hybrid.test.js`, made the legacy security suite’s provider explicit, and extended GitHub Actions with a disposable replica set alongside the existing standalone service. Updated Cypress fixture configuration and the Render environment example. Retained the JMeter and Selenium suites. |
| Documentation | Updated the README, deployment and testing guides, added the architecture, schema, API and walkthrough documents, and captured eight screenshots under `docs/screenshots/phase7/`. |

## Verification

| Check | Observed result |
| --- | --- |
| Frontend lint and production build | Passed locally, including ESLint with zero allowed warnings. |
| Backend regression | 22 passed. This includes 16 existing regression tests and six hybrid cases. |
| Hybrid backend coverage | Direct booking with no rider; automatic assignment after a restart and availability change; simultaneous confirmations and manual assignment contention; retry and capacity release; full hub custody; role and cross-hub authorization; suspension and session revocation. |
| Geoapify adapter | Passed with stubbed responses for successful routing, request coalescing, ambiguous address, missing route, timeout, quota exhaustion and cooldown. |
| Chrome 159 | Customer, rider, hub manager and admin workspaces checked at 1440, 390 and 320 px. Completed a pending direct booking through automatic assignment and cash delivery, and a Pune-to-Mumbai hub booking through all three manual legs, the two hubs’ handovers and simulated cash delivery. Verified mobile admin navigation, hub and custody shipment filters, and absence of page-level overflow or uncaught browser errors during the run. |
| MongoDB topology | Hybrid startup rejected a separately created standalone instance. |
| Cypress and Selenium | All seven Cypress tests and all six Selenium tests passed against isolated services. |
| JMeter | Both academic smoke plans passed, seven successful samples per plan. |
| Hosted CI, external mail and maps | Hosted CI, live email and live Geoapify requests were outside local verification. |

The tests used MongoDB 7.0.50 and Node.js 26.15.1 locally. The GitHub workflow retains the project’s Node 24 version pin. User-facing Geoapify tiles and real-road results require the project’s own Free-plan credentials. No live Geoapify credentials were supplied for verification.

## Screenshots

| Workspace | Desktop | Mobile |
| --- | --- | --- |
| Administrator dashboard | [1440 px](docs/screenshots/phase7/admin-dashboard-1440.png) | [390 px](docs/screenshots/phase7/admin-dashboard-390.png) |
| Shipment management | [1440 px](docs/screenshots/phase7/admin-shipments-1440.png) | [390 px](docs/screenshots/phase7/admin-shipments-390.png) |
| Hub awaiting receipt | [1440 px](docs/screenshots/phase7/hub-incoming-1440.png) | [390 px](docs/screenshots/phase7/hub-incoming-390.png) |
| Hub inventory | [1440 px](docs/screenshots/phase7/hub-inventory-1440.png) | [390 px](docs/screenshots/phase7/hub-inventory-390.png) |

## Limitations and Phase 8 prerequisites

- The shared MongoDB write lock is designed for modest portfolio traffic. Benchmark write volume and reconciliation latency before expanding coverage or publishing assignment expectations.
- The current route estimate represents driving time. Pickup wait, hub time and transit scheduling need measured data before customer delivery windows can be offered.
- Rider ranking supports recent coordinates when present. Phase 7 provides no continuous GPS collection.
- The administrative assignment and network forms load up to 100 supporting records per selector. The corresponding admin tables have separate server-side pagination. Larger networks will benefit from server-backed searches within selectors.
- Verify live Geoapify Free-plan coverage and tiles against the intended environment. Set up controlled staff email and verify the production replica-set topology and session boundaries before approving release.
- Phase 8 can build on leg and custody history for failed attempts, reattempts and returns. Sender-paid pickup cash, configurable pricing, OTP proof of delivery, shipping labels and receipts require their own controls and verification.

## Live Geoapify follow-up

The original Phase 7 verification table records the first implementation run. This follow-up used the configured Geoapify Free-plan keys and verified the BKC quotation and map against the live service.

### Root cause

Autocomplete returned precise POIs with a formatted address, coordinates and a provider place ID. The API kept only `address_line1` and the city/state/PIN fields. For both POIs, `address_line1` was just the place name. The draft retained no link to the selected provider result. On review, the backend sent a new free-text forward-geocoding request and required a precise address type, exact city/state/PIN and confidence of at least 0.75.

Live diagnostics showed that autocomplete located **Jio World Drive** as an amenity in Mumbai, Maharashtra, PIN **400051**, even at approximately **0.111** query confidence. Forward geocoding for both the shortened and the more detailed manually entered address omitted that result. It returned other Jio landmarks in PINs **400017** and **400024**, some with confidence **0.90**. Rejecting those results was correct. The shortened Family Court name did resolve at confidence **1.0**, but the manually entered Bandra East variant returned lower-confidence street matches instead of the court. The city and state fields matched the configured Mumbai area. The regression came from re-resolving a selected POI through a different provider endpoint, losing its identity and street context.

### Fix

- The backend returns the full formatted address and a signed selection proof from the exact provider result. The draft and saved-address models support this optional field. The backend checks the signature and its binding to the street address, city, state and PIN on save and at quote time. The client clears the prior selection when those fields change. Client-supplied coordinates and unsigned place IDs are outside the address contract.
- Manual geocoding still checks confidence, address precision and service coverage. If forward geocoding finds no eligible result, it can use an exact named building or POI from live autocomplete, with the same country, city, state and PIN checks and ambiguity rejection. Verification errors identify the pickup or delivery stop.
- Autocomplete uses a compact keyboard-accessible combobox. Arrow keys highlight suggestions, Enter selects the highlighted row without submitting the address form, and Escape dismisses the dropdown. The review page offers a planned-route map before booking confirmation.

### Verification

- **Live Chrome workflow:** MMRDA/Family Court to Jio World Drive, both in PIN 400051, using a 1 kg document and isolated coverage equivalent to the configured BKC area. The quote returned **₹85.00**, **2,428 m** of driving distance, **207.77 seconds** of estimated driving time, and **82 points** in one route line. Manually entered addresses returned HTTP 200 with the same Geoapify road distance. The browser also verified that pressing Enter in the search field did not advance the booking form.
- **Live Leaflet check:** At 390 px, the route geometry rendered and four Geoapify tile requests returned HTTP 200. Chrome decoded and displayed the tiles.
- **Regression checks:** All seven focused hybrid backend tests passed, including address proof verification, tampering and field-mismatch rejection, exact-name fallback, and request coalescing. Frontend lint with zero allowed warnings and the production build passed.

Verification used a separate database on the existing replica set. The diagnostics recorded address metadata and route measurements only.

## Rider coverage and dispatch follow-up

The rider account update called `user.agent.set(patch)` on a plain nested Mongoose path. An isolated probe confirmed that passing a different area list left the in-memory `agent.areas` unchanged and produced no update for that path. A successful API response could therefore leave the previous service area IDs in MongoDB. Dispatch matches the IDs required by the shipment leg. Having an assignment slot and another service area in the same city did not qualify the rider for the new area. The old form independently showed “No account changes to save” before issuing a request whenever the native multi-select returned the same selected IDs as the original record.

The account editor now uses labeled checkboxes and announces the selected count. It compares the selected IDs with the original set and can post an `areas`-only patch. The backend validates the proposed profile, explicitly writes the supplied nested paths, and records the resulting area IDs in the audit log. After commit, the update wakes the pending-dispatch worker. Manual assignment now reports inactive or suspended accounts, offline riders, missing service areas by name where available, capacity limits, and unsuitable vehicles. Automatic and manual assignment retain the same eligibility checks and transactional reservation safeguards.

| Check | Observed result |
| --- | --- |
| Full backend suite | 24 passed, including area-only updates, add and remove persistence, pending dispatch after coverage changes, manual eligibility messages and duplicate-assignment protection. |
| Chrome | At 390 px, used the keyboard to add an area, inspected the area-only POST, and reloaded to verify persistence. Observed automatic assignment of an existing pending shipment, verified a manual retry did not duplicate it, then cancelled the fixture shipment and removed the area. The removal survived reload. The invitation form also showed the checkbox count. |
| Frontend | ESLint passed with zero allowed warnings. The production build passed. |
| Cypress and Selenium | All seven Cypress tests and all six Selenium tests passed. |
| JMeter | Both smoke plans passed, with seven successful samples per plan. |

The follow-up used separate synthetic databases on the loopback replica set. The manual-testing database and its account and shipment records were outside verification. A rider must retain at least one active service area, and admins must release or finish active assignments before changing rider coverage. The account form loads up to 100 area definitions and retains selected IDs beyond that list. Pending dispatch continues to use the bounded worker, so coverage becoming eligible triggers reevaluation without a fixed assignment-time guarantee.

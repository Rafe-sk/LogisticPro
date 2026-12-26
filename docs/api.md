# Phase 7 API

Browser requests use the `/api` prefix via the same-origin proxy. The paths below are Express paths. JSON writes use `Content-Type: application/json`. Authenticated endpoints use the existing HttpOnly session cookie. Operational errors include a short JSON `message`.

| Method and path | Role and scope | Main input or output |
| --- | --- | --- |
| `POST /user/register` | Public | Email and password. Always creates a customer. |
| `POST /order/quote` | Customer, own draft | `orderID`. Returns server amounts, revision, service type, route estimates and plan reference. |
| `POST /payment/createPayment` | Customer, own draft | `orderID`, draft `revision`, `paymentMethod: "COD"`, and the optional reviewed `planReference`. Hybrid orders confirm even while waiting for assignment. |
| `POST /order/details` | Owner | Returns authorized order, payment, assignment state, route and timeline. |
| `POST /order/cancelOrder` | Customer, own draft or confirmed shipment before pickup | `orderID`. Cancels and releases any current reservation. |
| `POST /order/getByOrderID` | Public, rate-limited | `orderID` contains the opaque tracking reference. Returns stage and event times, with coarse service type and assignment state. |
| `GET /ops/maps/autocomplete?q=…` | Customer | Address suggestions and postal metadata. |
| `GET /agent/shipments` | Agent, own assignments | `limit` and `offset`. Active assignments include their authorized stops and route. |
| `GET, POST /agent/availability` | Agent, own profile | `POST` takes `online` boolean. Returns account state, workload, capacity and availability. |
| `POST /agent/transition` | Agent, active leg | `orderID`, `status`, and `codCollected: true` only at the designated cash transition. |
| `GET /ops/hub` | Hub manager, assigned hubs | Hub names, cities and availability. |
| `GET /ops/hub/:hub/shipments` | Hub manager, assigned hub | `tab`: `incoming`, `receive`, `inventory`, `dispatch`, `dispatched` or `history`. Supports reference search and pagination. |
| `POST /ops/hub/:hub/handover` | Hub manager, assigned hub and valid custody stage | `reference` is the tracking reference and `action` is `receive` or `dispatch`. |
| `GET /ops/admin/dashboard` | Admin | Counts for shipments, assignments, riders, hubs, customers and cash, plus recent audit activity. |
| `GET /ops/admin/shipments` | Admin | Filter using `type`, `status`, `assignmentState`, `hub`, `custody` and reference search. Includes assignment and shipment history. |
| `POST /ops/admin/assign` | Admin, pending or pre-custody assigned hybrid leg | `orderID`, `agentId` or null to release. Reassigning uses the same eligibility and capacity checks as automatic dispatch. |
| `GET, POST /ops/admin/accounts` | Admin | `GET` requires `role` of `user`, `delivery agent` or `hub manager` with optional `access`. `POST` invites staff using their name, email, role and profile. |
| `POST /ops/admin/accounts/:id` | Admin | Apply account `access`, rider `areas`/ `vehicle`/ `capacity` or `managedHubs`. Role escalation is excluded. |
| `POST /ops/admin/accounts/:id/invite` | Admin | Reissue the email setup link for active staff awaiting initial setup. Empty JSON body. |
| `GET, POST /ops/admin/hubs`, `areas`, `lanes` | Admin | Lists or creates network records. Use `POST /ops/admin/<resource>/:id` for edits. Coordinates are `[longitude, latitude]`. Lane searches accept a hub ID. |
| `GET, POST /ops/admin/settings` | Admin | Direct service switch, distance, weight and single dimension limits, India-time cutoff, and default rider capacity. |
| `GET /ops/admin/cash`, `audit` | Admin | Recorded collections and operational audit entries, with search and pagination. |

Operational lists use `q`, `limit` (1–100), and `offset` (0–5000). They return `items`, `total`, `limit`, and `offset`. Validation issues return 400, ineligible network coverage or unusable addresses return 422, state conflicts return 409, role violations return 403, unavailable provider or topology returns 503 where applicable, and out-of-scope shipment or hub records return 404.

Authenticated GraphQL retains self-profile, order, history, parcel and payment reads. Order types now include shipment type and assignment state. `assignedShipments` is scoped to the signed-in delivery agent, `managedHubs` to the signed-in hub manager, and `operationsSummary` to administrators. GraphQL exposes no operational mutations. The same role and ownership rules apply to both transports.

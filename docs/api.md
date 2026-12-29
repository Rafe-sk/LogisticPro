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
| `GET /ops/hub/:hub/shipments` | Hub manager, assigned hub | Tabs are `incoming`, `receive`, `inventory`, `dispatch`, `dispatched`, `returns`, `return_inventory` and `history`. Supports reference search and pagination. |
| `GET /ops/hub/:hub/shipments/:orderID/riders?leg=...` | Hub manager, assigned hub and eligible current leg | Available riders for the specified active leg, with vehicle and capacity. |
| `POST /ops/hub/:hub/shipments/:orderID/assign` | Hub manager, assigned hub and eligible current leg | Requires `leg` and `agentId`. A null `agentId` releases a reservation before custody transfer. Use handover separately to record physical dispatch. |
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

## Phase 8 additions

| Route | Contract |
| --- | --- |
| `POST /order/quote` | Owner sends draft ID and payer `sender` or `receiver`. A hybrid quote requires dimensions and returns itemized paise, distance, weights and review reference. |
| `POST /payment/createPayment` | Owner sends COD, payer, current revision and the hybrid quote reference. A stale price, revision or material route returns 409. |
| `GET, POST /ops/admin/pricing` | Admin reads or updates pricing using the current version. Monetary rules use paise, distance allowances use meters and weight settings use grams. |
| `POST /order/handover-code` | Owner only. Send `orderID` at an eligible handover state. Returns a six-digit code, purpose and expiry. |
| `POST /agent/transition` | Active rider sends the state, an OTP where applicable and explicit cash confirmation only at the required collection stage. |
| `POST /agent/delivery-failure` | Active final rider sends `orderID`, current `attempt`, `reason`, optional `notes` and `atStop: true`. Notes are required for Other. |
| `POST /ops/admin/review-delivery` | Admin sends `orderID` and `reattempt` or `return`. Missing return coverage leaves the parcel with its current holder and records an actionable exception. |
| `GET /order/documents/:orderID/:type` | Owner or admin downloads an available `label`, `booking`, `cash`, `delivery` or `return` PDF. |
| `GET /ops/hub/:hub/labels/:orderID` | Hub manager may download a label relevant to the shipment's current leg at their assigned hub. |
| `GET /ops/admin/shipments`, `/cash` | Shipment queues support `work=failed` or `work=returns`. Cash supports `payer` and `collectionPoint`. Its `summary` reports count and totals in paise for the entire filtered result. |

Public tracking reports delivery failure and return stages with event times. It excludes OTPs, payment details, addresses and operational notes. Current GraphQL reads remain scoped, and the new privileged mutations and document downloads use REST.

A direct return supports an administrator-requested custody transfer before the sender handover starts. `POST /ops/admin/return-transfer` takes `orderID` and the receiving `agentId`, or null to cancel a pending request. Each involved rider uses `POST /agent/return-transfer` with the opaque transfer ID and their `release` or `receive` action, confirming handover at the recorded failed-delivery stop. The original reservation stays active until receipt, which rechecks the receiving rider's eligibility and capacity transactionally.

## Phase 10 coordination and inbox

New hybrid bookings use coordinated rider actions. `GET /agent/shipments` returns the active stage, next action and transition key for each applicable assignment. Send that key with `POST /agent/transition`. The API checks it against the current assignment and delivery attempt. Bookings recorded before Phase 10 continue through their existing steps.

`GET /ops/hub/:hub/handover?reference=...` retrieves the authorized pending receipt or dispatch, its parcel details and its key. Send the reference, action and key with `POST /ops/hub/:hub/handover` to confirm the physical transfer. Hub queues link to pending requests appropriate to the selected hub.

| Endpoint | Behavior |
| --- | --- |
| `GET /notifications?limit=10&offset=0` | Lists the signed-in account's visible notifications, unread count, pagination flag and `clearBefore` snapshot timestamp. |
| `GET /notifications/unread` | Returns the signed-in account's unread count. |
| `POST /notifications/:id/read` | Marks one notification owned by the account as read. |
| `POST /notifications/read-all` | Marks the current account's notifications as read. |
| `POST /notifications/clear-all` | Dismisses the signed-in account's notifications created before the `clearBefore` timestamp returned by the inbox. Returns the current first page and unread count. |

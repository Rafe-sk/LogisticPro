# LogisticPro Phase 3 implementation report

Phase 3 implements the core customer booking and delivery-agent workflows. It retains Phase 1 JWT sessions and ownership checks, Phase 2 request hardening, MongoDB, REST, GraphQL, and the dark/orange UI.

## Customer and delivery-agent workflows

| Area | Behavior |
| --- | --- |
| Drafts and continuation | Create Order opens or resumes the customer's single active draft. The server issues the booking ID, and every wizard URL carries it. Refresh restores the saved stage and its values. Direct links check ownership and redirect to the first missing stage when needed. Customers can also continue a draft from order history. A unique partial index prevents simultaneous active drafts for the same owner. Client request IDs replay to the same order, including after confirmation. |
| Pickup and delivery | Each order stores one snapshot for each stop. Addresses validate phone and six-digit postal code, and postal codes remain strings. The save checkbox writes a separate customer-scoped address-book entry. A customer can select, change and reuse saved pickup or delivery addresses within the wizard. Editing the address book leaves existing order snapshots as booked. |
| Parcel | The wizard and server use Document, Box, Suitcase, Backpack and Other. Documents require weight. Other types also require three dimensions. Each draft stores one parcel snapshot. Identical saves are idempotent, and revision checks reject conflicting edits from another tab. Confirmed shipments are immutable through draft endpoints. |
| Review and COD | The server calculates a quote from the saved parcel and returns it with the draft revision. Confirmation requires both addresses, the parcel, COD and the quoted revision. It commits the shipment state, tracking reference, frozen price, pending payment and confirmation event together. Repeated confirmation returns the existing booking. The UI labels online payment unavailable. |
| Tracking | The confirmation screen gives the customer a separate tracking reference. Public tracking exposes the reference, current state, creation date and recorded status timestamps. The owner can open full order details, including private addresses, parcel, payment state and shipment history. The tracking UI describes recorded status updates. |
| Assignment and delivery | An operator provisions demo agents and assigns confirmed shipments through the loopback CLI. An authenticated, provisioned agent sees assigned shipments only. The dashboard shows the currently relevant street address and contact number while fulfillment is active. It omits the customer account profile. The agent advances pickup, transit and delivery in order. Delivery requires explicit cash collection and records both transitions atomically. |
| Cancellation | An owner can cancel a draft or a confirmed shipment before pickup. Cancelling a confirmed shipment voids its pending COD. Later states reject cancellation. Repeated cancellation is safe, and REST, GraphQL, history and public tracking reflect the persisted shipment state. |

## Shipment and payment states

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Confirmed: Owner confirms complete COD booking
    Draft --> Cancelled: Owner abandons draft
    Confirmed --> Cancelled: Owner cancels before pickup
    Confirmed --> PickedUp: Assigned agent records pickup
    PickedUp --> InTransit: Assigned agent records transit
    InTransit --> Delivered: Assigned agent confirms cash collection
```

```mermaid
stateDiagram-v2
    [*] --> NoPayment
    NoPayment --> Pending: Confirm booking
    NoPayment --> [*]: Cancel draft
    Pending --> Voided: Cancel before pickup
    Pending --> Collected: Assigned agent confirms delivery and cash
```

A single MongoDB update commits each state change with its corresponding event and any payment change. The write predicate checks the expected state, owner or assigned agent, and the displayed draft revision where relevant. Assignment records the agent and assignment time. Shipment events store status, timestamp, actor ID and actor role. Actor fields are omitted from public tracking. [MongoDB single-document atomicity](https://www.mongodb.com/docs/manual/core/write-operations-atomicity/)

## Pricing policy

All monetary calculations and persisted charge amounts are integer INR paise. The server stores pricing policy version `inr-v1`. The amounts below are demonstration rates.

| Rule | Value |
| --- | --- |
| Document base | 6,000 paise (₹60) with a maximum actual weight of 2 kg. |
| Other parcel base | 9,000 paise (₹90) with a maximum actual weight of 30 kg. |
| COD fee | 2,500 paise (₹25). |
| Additional weight | 1,500 paise (₹15) per billable kilogram above the first. |
| Billable weight | At least 1 kg, rounded up. For documents use actual weight. For other parcels use the greater of actual weight and volumetric weight, calculated as length × breadth × height in cm ÷ 5,000. Reject billable weight above 30 kg. |
| Measurements | Weight starts at 0.01 kg and accepts gram precision. Each parcel dimension is 1–200 cm and accepts millimetre precision. |
| Example | A 30 × 25 × 20 cm box weighing 1 kg bills at 3 kg. Its COD total is 14,500 paise, or ₹145. |

The quote excludes distance, taxes, optional insurance and carrier-specific rates. Confirmation calculates the total again from the same saved revision before freezing it. There is no payment gateway and no generated online settlement. An agent's collection assertion records a cash-handling event. It does not verify a bank transfer.

## Data and API changes

- The existing `orders` collection stores workflow version 1 records with stage snapshots, revision, active-draft marker, request IDs, tracking reference, shipment events, COD payment and assignment metadata. One booking document makes checkout and status changes consistent on a standalone MongoDB instance as well as a replica set.
- The new `savedaddresses` collection indexes owner, stop type and address fingerprint. An optional saved-address write is independent of shipment persistence and safe to retry. Repeated stage writes do not create child records for new orders.
- `POST /order/createOrder` returns the draft's `orderID`, `revision` and `nextStep`. It accepts an optional UUID `requestId`. The browser supplies this key and reuses it if opening fails. A draft can bind up to 128 request IDs. `POST /order/details` loads an explicit owned order, and `POST /order/quote` prices a complete draft.
- Existing pickup, delivery and parcel POST endpoints update their single draft stage. Interactive clients should send the displayed `revision`. Omission remains supported for the existing JMeter fixture flow. Address-book functions are `GET /address/saved?kind=pickup|delivery` and `POST /address/saved/update`.
- `POST /payment/createPayment` confirms COD using `orderID`, `paymentMethod: COD`, and the quoted revision. It returns 201 for the first confirmation and 200 for a replay of a still-booked shipment. Online requests and client-supplied price or status fields are rejected. `POST /order/getByOrderID` accepts the public tracking reference in its existing `orderID` request field. Draft IDs do not work on that public endpoint.
- `GET /agent/shipments` and `POST /agent/transition` enforce the trusted agent role and assignment. Delivery additionally requires `codCollected: true`. Provisioning and assignment are local operator commands and have no public HTTP endpoint.
- Authenticated GraphQL `getOrder` requires both `userid` and explicit `orderID`. The wizard no longer uses an order-by-user lookup. `getOrdersByUser` exposes the canonical shipment status, separate payment state, minor-unit amount, tracking reference, cancellation eligibility and continuation step. Existing `getParcel` and `getPayment` resolve current snapshots or authorized historical data.

## Existing data and migration

No destructive migration or development-data update was run. New indexes apply on startup. Historical orders with no workflow version remain available to their owners as read-only records, with existing pickup, delivery, parcel and payment data available through private reads. Historical drafts are not automatically resumed and their old references do not resolve publicly. Invite users to create a new draft if they need to book an unfinished historical shipment.

A future migration would need an operator review of ownership, duplicate child records, the status and actual cash state, and customer contact data. It should issue fresh public references only for reviewed orders. It should preserve old rows and mark missing historical events as unavailable. There is no inferred confirmation, collection or backdated timeline.

## Manual demonstration

1. Use the isolated test setup in [README.md](../../README.md). Run the API and frontend on loopback with a disposable MongoDB database named `logisticpro_test_*`. Register separate customer and agent accounts with fictitious information.
2. Sign in as the customer. Create a draft, fill and save pickup details with the address-book checkbox, then refresh the delivery page. Verify the same draft ID remains in the URL. Use My Orders to resume the draft or return to pickup and select the saved address.
3. Add the delivery address and parcel. Review the quote and confirm COD. Copy the private `ORD…` identifier for assignment and the separate public `TRK…` reference from the receipt. A confirmed shipment shows pending cash on delivery.
4. From `Backend`, with the same isolated configuration as the API, run the operator commands below. Use the email of the registered demo agent and the confirmed order's private ID.

```sh
node --env-file-if-exists=.env scripts/shipments.js provision agent@example.test
node --env-file-if-exists=.env scripts/shipments.js assign 'ORD_REPLACE_WITH_BOOKING_ID' agent@example.test
```

5. Sign in as the agent, open Assignments, and mark the shipment picked up and in transit. Check the cash collection box when recording delivery. Refresh the dashboard, then open the public tracking reference to see the persisted status history.
6. Book a second shipment and cancel it before pickup. Reload order history and tracking to verify cancellation and the voided COD record. A picked-up or delivered shipment is ineligible.

## Verification

Node 26.15.1 and MongoDB 7.0.30 were used for local verification. Backend, Cypress, Selenium and JMeter ran against disposable loopback databases. The test harness used private temporary mailboxes for the existing recovery tests.

| Check | Result |
| --- | --- |
| Backend syntax and regression suite | **Passed.** All backend JavaScript passed syntax checks. Fifteen tests passed, covering Phase 1 and 2 controls, concurrent draft creation and replay, stale edits, address-book isolation, server quotes, duplicate confirmation, cancellation, assigned transitions, COD collection, and read-only historical data. |
| Frontend production build | **Passed.** Vite compiled 1,617 modules. |
| Cypress | **Passed.** Seven tests across six specs, including draft refresh, quote and confirmation, history cancellation after reload, public tracking, and the new agent dashboard and cash-collection smoke. |
| Selenium | **Passed.** Six tests with no failures, errors or skips. The updated cancellation test verified the persisted state after refresh. |
| JMeter | **Passed.** Both existing plans returned seven successful samples each, including their isolated readiness check. No load test was run. |
| Frontend lint | **Failed.** Three errors in the dormant combined-order component and one Profile effect-dependency warning remain. |
| External and production verification | **Unexecuted.** No hosted deployment, live email provider, payment gateway, real delivery, full load testing or academic CI execution. |

Earlier browser runs found that the Profile Orders selector matched the new navigation button or included the order-count badge. They also found that the cancellation test expected an obsolete success alert. The tests now use a stable tab selector and verify the persisted status in the page. The Home booking control waits for session restoration before accepting a click.

## Remaining limitations

- One live draft per customer is intentional. Account-level draft expiry, abandoned-draft cleanup and cursor-based history navigation remain future work.
- The demonstration operator CLI is restricted to a disposable loopback test database. A production dispatcher, reassignment, returns, exception and failed-delivery workflows, and auditable cash reconciliation are outside this phase.
- The legacy combined-order component stays unmounted. Historical bookings need reviewed migration before they can participate in the new workflow. Legacy academic CI configuration and outputs remain preserved.
- Live GPS, online payment, carrier coverage logic, live tax calculation and production load testing were outside scope.

## File inventory

### Created

- `Backend/models/savedAddressModel.js`
- `Backend/routes/agentRoute.js`
- `Backend/scripts/shipments.js`
- `Backend/services/booking.js`
- `Frontend/cypress/e2e/agent_shipment.cy.js`
- `Frontend/src/booking.js`
- `Frontend/src/components/BookingStep.jsx`
- `Frontend/src/components/SavedAddressPicker.jsx`
- `Frontend/src/pages/AgentDashboard.jsx`
- `Frontend/src/pages/OrderDetails.jsx`
- `Frontend/src/pages/Shipment.module.css`
- `Frontend/src/useAddressStage.js`
- `PHASE_3_REPORT.md`

### Modified

- `Backend/controllers/addressController.js`
- `Backend/controllers/orderController.js`
- `Backend/controllers/parcelController.js`
- `Backend/controllers/paymentController.js`
- `Backend/graphql/resolver.js`
- `Backend/graphql/schema.js`
- `Backend/models/orderModel.js`
- `Backend/routes/addressRoute.js`
- `Backend/routes/orderRoute.js`
- `Backend/server.js`
- `Backend/test/security.test.js`
- `Frontend/cypress.config.js`
- `Frontend/cypress/e2e/create_order.cy.js`
- `Frontend/cypress/e2e/order_cancellation.cy.js`
- `Frontend/cypress/e2e/tracking.cy.js`
- `Frontend/src/App.jsx`
- `Frontend/src/auth.js`
- `Frontend/src/components/Navlinks.jsx`
- `Frontend/src/pages/CreateParcel.jsx`
- `Frontend/src/pages/Delivery.jsx`
- `Frontend/src/pages/Home.jsx`
- `Frontend/src/pages/Login.jsx`
- `Frontend/src/pages/Orders.jsx`
- `Frontend/src/pages/Payment.jsx`
- `Frontend/src/pages/Pickup.jsx`
- `Frontend/src/pages/Profile.jsx`
- `Frontend/src/pages/TrackingForm.jsx`
- `Frontend/src/pages/TrackingResults.jsx`
- `README.md`
- `jmeter/README.md`
- `selenium-tests/src/test/java/com/logisticpro/OrderCancellationTest.java`
- `selenium-tests/src/test/java/com/logisticpro/TrackingTest.java`

### Removed

None.

Earlier reports, unrelated working-tree changes, both JMeter plans and the Jenkins coursework were preserved. No commit, push or deployment was made.

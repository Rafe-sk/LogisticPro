# LogisticPro architecture

```mermaid
flowchart LR
    Actors["Customer, rider, hub manager, admin"]
    UI["React workspaces + Leaflet"]
    API["Express REST + Apollo GraphQL"]
    Access["JWT session and resource authorization"]
    Planning["Service coverage and route planning"]
    Maps["Geoapify or explicit demo provider"]
    Dispatch["Dispatch worker inside the API"]
    DB[("MongoDB replica set")]
    Mail["Staff setup and password reset email"]

    Actors --> UI
    UI -->|Same-origin /api proxy| API
    API --> Access --> DB
    API --> Planning --> Maps
    Planning --> DB
    API --> Dispatch
    Dispatch --> DB
    API --> Mail
```

The server verifies signed JWT claims, the persisted session, the account version and the current account status on authenticated operations. Privileged roles require a server-assigned flag. Staff setup links use the same one-time, expiring password setup flow as recovery. Admin provisioning runs under an operator-controlled database identity. Access changes invalidate account sessions in the same transaction as the access change.

Booking retains editable address and parcel snapshots, revision checks and the Phase 6 per-customer open draft constraint. The backend geocodes addresses against exact configured PINs and city/state coverage, then evaluates distance, weight, dimensions, operational direct eligibility and India-time cutoff. It saves the selected service network, legs, route and payment in the confirmation transaction. Bookings use server pricing in integer paise.

Direct dispatch treats the confirmed shipment document as the durable queue entry. The worker wakes on confirmation, rider availability, capacity release, cancellation and completion. Startup and a 30-second timer reconcile up to 32 direct candidates per pass with a rotating cursor. A failed pass leaves pending shipments available to future passes. Rider capacity is calculated from active reservations. Ranking checks service areas, suitability and capacity before comparing recent locations when every candidate has one, then workload, last idle time and MongoDB ID. Phase 7 ships without a rider location collection interface. The workload ranking therefore covers the normal workflow.

Each hybrid mutation acquires the same MongoDB settings-document write lock before reading operational state. MongoDB retries write conflicts from a fresh snapshot. A transaction commits the reservation and audit event together, or rolls both back. The lock covers automatic and manual assignments, custody handovers, and operations that change coverage, account access or capacity. This makes the portfolio deployment straightforward at modest write volume. The shared lock is the primary scaling constraint.

## Direct shipment and physical custody

```mermaid
flowchart LR
    Draft --> Confirmed["Confirmed · sender custody"]
    Confirmed --> Pending["Pending rider assignment"]
    Pending --> Assigned["Rider assigned · sender custody"]
    Assigned --> Picked["Picked up · rider custody"]
    Picked --> Transit["In transit · rider custody"]
    Transit --> Out["Out for delivery · rider custody"]
    Out --> Delivered["Delivered · recipient custody"]
    Assigned --> Pending
    Confirmed --> Cancelled
    Assigned --> Cancelled
```

## Hub shipment and physical custody

```mermaid
flowchart TD
    Draft --> Booked["Confirmed · sender custody"]
    Booked --> Pickup["Pickup agent assigned"]
    Pickup --> Picked["Picked up · pickup agent custody"]
    Picked --> Origin["Origin hub receives · hub custody"]
    Origin --> Transport["Intercity rider assigned"]
    Transport --> Dispatch["Origin hub dispatches · transport agent custody"]
    Dispatch --> Transit["In intercity transit"]
    Transit --> Destination["Destination hub receives · hub custody"]
    Destination --> Last["Last-mile agent assigned"]
    Last --> Handover["Destination hub dispatches · last-mile agent custody"]
    Handover --> Out["Out for delivery"]
    Out --> Delivered["Delivered · recipient custody"]
    Booked --> Cancelled
    Pickup --> Cancelled
```

The road estimate covers driving along the planned route. Handling, pickup wait and hub scheduling can affect delivery time. Public tracking publishes coarse recorded stages and timestamps. Only customers and assigned agents get authorized planned geometry, and agents receive the geometry and stop details for their own active leg. Hub managers see references and logical custody without customer addresses.

## Phase 8 quote, payment and proof

```mermaid
flowchart LR
    Draft["Draft revision + actual weight + three dimensions"] --> Route["Provider verifies stops and plans road legs"]
    Rules["Direct or hub pricing version"] --> Quote
    Route --> Quote["Itemized INR quote + payer + review reference"]
    Quote --> Lock["Recompute then compare under network transaction lock"]
    Lock --> Snapshot["Immutable booked route and price"]
    Snapshot --> Pickup["Pickup: collect only when sender pays"]
    Pickup --> Last["Final rider starts delivery"]
    Last --> Code["Customer issues recipient-purpose code"]
    Code --> Commit["Transaction verifies code, records cash if due, proof, custody and capacity"]
    Commit --> PDF["On-demand receipt or proof PDF"]
    Snapshot --> Label["Private label PDF with public tracking QR"]
```

```mermaid
stateDiagram-v2
    [*] --> OutForDelivery
    OutForDelivery --> Delivered: Recipient code + cash if due
    OutForDelivery --> Review: First physical failure; rider retains parcel
    Review --> OutForDelivery: Admin authorizes attempt 2; rider starts it
    Review --> Requested: Admin authorizes early return
    OutForDelivery --> Requested: Second physical failure
    Requested --> Requested: Reverse lane or route missing; custody unchanged
    Requested --> DirectReturn: Direct route verified
    Requested --> DestinationHub: Rider takes parcel to destination hub
    DestinationHub --> ReverseTransit: Receipt, assignment and dispatch
    ReverseTransit --> OriginHub: Hub records receipt
    OriginHub --> SenderHandover: Assign and dispatch final return leg
    DirectReturn --> SenderHandover: Rider starts final stop
    SenderHandover --> Returned: Distinct return-purpose code
```

The authenticated owner issues a short-lived code only when an assigned rider has reached a handover state. The rider submits it; the server uses a domain-separated keyed digest bound to the shipment, purpose, attempt, state and active assignment. First and second failure are physical events, independent of incorrect OTP entries. A failure records the final rider's acknowledgement of an attempt at the planned destination and retains their reservation. A return route starts from that recorded location. The first return leg retains the current holder until a verified return to the sender or hub receipt. Reverse hub transport requires an explicitly active reverse lane.

Anonymous visitors can use the landing page, sign-in, registration and tracking. The application waits for server session restoration before redirecting authenticated visitors to their canonical role destination. The sign-in redirect preserves authorized deep links. Role and resource checks remain server-side. The browser stores the Light or Dark preference locally and defaults to Light. PDFs use an independent print palette.

## Coordinated shipments and notifications

For routed bookings confirmed since Phase 10, the active leg stores its intermediate milestone independently of custody. Arrival and readiness record progress. Hub receipt and release move custody in a transaction. The corresponding transition keys bind requests to the current assignment and attempt. Earlier bookings continue along their saved workflow and their timelines display recorded events only. See the [local role walkthrough](demo.md#hub-delivery) for the coordinated sequence.

Versioned prices store the booked amounts and any available breakdown metadata. Collection records are written with the verified physical step. Returns preserve previously collected cash and do not trigger a receiver charge. Document downloads recheck shipment ownership or hub scope. Label QR codes use the configured public frontend origin. Inbox writes use the same operational transaction and a unique recipient and event key.

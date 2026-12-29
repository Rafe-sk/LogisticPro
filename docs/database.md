# MongoDB database reference

| Model | Relationships and contents | Key indexes and invariants |
| --- | --- | --- |
| User | Customer or server-provisioned staff role, access state, session version, embedded rider profile or managed hub IDs | Unique email, case-insensitive lookup index, sparse recovery hash lookup. API responses use allowlisted fields. |
| Session | Token ID and user reference | Primary key on the token ID, expiry TTL. Disabling a user deletes their sessions and increments the account version. |
| Hub | Location, address, city, state, active and demonstration flags | MongoDB ID. In-use hubs cannot be deactivated or have their service topology changed. |
| ServiceArea | City/state, PIN codes, direct eligibility, active flag, optional serving hub | Unique multikey PIN index for active areas. A PIN matches at most one active service area. |
| TransportLane | One direction between two distinct hub IDs | Unique compound origin/destination index. Active legs block changes to the lane. |
| Order | Customer ID, booking snapshots, optional hybrid logistics, payment, recorded events | Unique order ID and sparse tracking reference, per-customer open draft and request-ID constraints, owner history, rider history and workload, pending direct queue and hub lookup indexes. |
| Order logistics | Ordered direct or pickup/intercity/last-mile legs, active leg, custody, service area and hub IDs, planned route, and assignment history | At most one current reservation per order. Release, reassignment, cancellation and handover close an assignment history entry and update custody and capacity atomically. |
| Order payment | Server-priced integer paise, currency, status, collection point and receipt actor/time | Existing payment snapshot remains canonical. Cash is collected once, at the designated authorized transition. Collection point supports pickup and delivery, with Phase 7 bookings using delivery. Historical payment collections remain readable. |
| OperationalAudit | Actor or system, role, action, target, timestamp, selected metadata | Recent-activity and target/history indexes. Privileged writes and their audit records commit together. |
| OperationsSettings | Singleton `network` holds service rules, default workload limit, network version and write-lock sequence | Primary-key write serialization across transactions. Network version changes separately from the lock sequence. |

Phase 1–6 records can coexist with Phase 7 records. Existing draft documents use the selected booking provider at confirmation. Existing confirmed shipments retain their original lifecycle and ownership. Older records without an active workflow version remain read-only. Assignments for previously assigned Phase 6 shipments count against rider capacity while active.

Phase 7 adds fields and indexes. It needs no destructive migration or bulk rewrite. Check backups before changing database topology and verify indexes in a disposable clone. For standalone installs, retain the current MongoDB files and connection settings until a separately prepared replica set is verified. Restore a backup into a new replica set if moving historical data. Validate matching counts, representative ownership reads and case-insensitive account lookups before switching the app. Startup verifies the replica-set or sharded topology and executes a transaction probe. Standalone MongoDB can still run the disabled-provider profile.

A confirmed hybrid booking snapshots its network selection. Configuration edits reject changes that would orphan active shipments. Assigned-agent and hub checks run inside the same transaction as custody changes. Contemporary agent locations are optional and private. No continuous location collection runs in Phase 7.

The dispatch and handover operations assume every application instance uses the same database and transaction rules. Direct database edits to active orders or rider profiles can bypass those rules. Keep production write access limited to the API and the administrator-provisioning operator.

## Phase 8 additive fields

| Path | Use |
| --- | --- |
| OperationsSettings `pricing` | Versioned direct and hub rates, global parcel size and weight limits, volumetric divisor and billing increment. Absence reads demonstration defaults. |
| Order `price` | Confirmed itemized paise, route distance, parcel measurements, volumetric, chargeable and billed weights, payer and pricing version. |
| Order `payment` | Optional payer, collection stage, amount, actor, timestamp and assignment ID. Existing collected records retain their original values. |
| Order `fulfillment` | Attempt number, failure audit entries with recorded custody location, return-planning exception, verified delivery and return proof. |
| Order `handoverCode` | Explicitly selected only in proof-dependent mutations. Stores an expiring keyed verifier, binding and attempt count. There is no plaintext code column. |
| Order `logistics.legs` | Optional verified endpoints, reverse lane ID, appended return legs and stable assignment IDs. |

No data rewrite is required. Test a backup or disposable clone and restart API instances together before enabling Phase 8 traffic. Existing confirmed shipments continue on their prior price and completion rules without fabricated proof. An incomplete hybrid draft must add all three dimensions before obtaining a Phase 8 quote. Use the disabled provider only for the non-hybrid academic compatibility profile. Production already requires Geoapify and a transaction-capable MongoDB deployment.

## Phase 10 additive storage

New routed bookings store `logistics.coordinationVersion` and an optional active-leg milestone. Older shipments keep their existing workflow. The `notifications` collection stores recipient, event identifier, type, message, shipment and assignment references, creation time, optional read time and optional dismissal time. A unique recipient/event index prevents duplicate entries. Recipient/newest and recipient/dismissed/read indexes support the inbox and unread count. Dismissal retains the record and its deduplication key. No shipment, audit or other recipient record changes. Existing model initialization creates the indexes. No backfill is required.

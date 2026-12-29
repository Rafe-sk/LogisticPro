# Local demo and role walkthrough

Use Node.js 24 LTS, MongoDB 7 or newer, and `mongosh`. The steps create a separate loopback replica set and a private mailbox under a temporary directory. Use reserved `example.test` emails and fictional contacts throughout. The demo provider generates deterministic coordinates, distances and timings for the seeded PINs.

## Start the isolated services

Run from the repository root in zsh or Bash. If a port is already in use, select a free port and update every reference to it.

```sh
npm --prefix Backend ci
npm --prefix Frontend ci

export LP_DEMO_DIR="$(mktemp -d)"
mkdir -m 700 "$LP_DEMO_DIR/mongo" "$LP_DEMO_DIR/mail"
mongod --bind_ip 127.0.0.1 --port 27038 --dbpath "$LP_DEMO_DIR/mongo" \
  --replSet lp_demo --logpath "$LP_DEMO_DIR/mongo.log" --pidfilepath "$LP_DEMO_DIR/mongo.pid" --fork
mongosh --quiet --port 27038 \
  --eval 'rs.initiate({_id:"lp_demo",members:[{_id:0,host:"127.0.0.1:27038"}]})'
mongosh --quiet --port 27038 --eval 'db.hello().isWritablePrimary'
```

Wait for the last command to report `true`, then set up a private environment file in the temporary directory.

```sh
(
  umask 077
  cat > "$LP_DEMO_DIR/backend.env" <<ENV
NODE_ENV=test
MONGODB_URI=mongodb://127.0.0.1:27038/logisticpro_test_portfolio_demo
JWT_SECRET=$(openssl rand -hex 32)
JWT_ISSUER=lp_demo-local
JWT_AUDIENCE=lp_demo-web
APP_ORIGIN=http://127.0.0.1:5178
PORT=8018
HOST=127.0.0.1
MAPS_PROVIDER=demo
RECOVERY_MODE=mailbox
RECOVERY_MAILBOX_DIR=$LP_DEMO_DIR/mail
ENV
)
(cd Backend && node --env-file="$LP_DEMO_DIR/backend.env" scripts/operations.js seed-demo)
```

Provision an administrator with a unique email and a password of at least 14 characters. Send the password through stdin using a protected pipe. For Bash or zsh, this example uses a prompt with echo disabled.

```sh
printf 'Administrator password: ' >&2
IFS= read -rs lp_demo_admin_password
printf '\n' >&2
printf '%s' "$lp_demo_admin_password" | (
  cd Backend && node --env-file="$LP_DEMO_DIR/backend.env" scripts/operations.js provision-admin admin@example.test
)
unset lp_demo_admin_password
```

Start the services in two terminals with access to `LP_DEMO_DIR`, or launch these background processes from the same shell.

```sh
(cd Backend && exec node --env-file="$LP_DEMO_DIR/backend.env" index.js) &
lp_demo_api_pid=$!
(cd Frontend && DEV_API_TARGET=http://127.0.0.1:8018 VITE_GEOAPIFY_TILE_KEY= exec npm run dev -- --host 127.0.0.1 --port 5178 --strictPort) &
lp_demo_ui_pid=$!
curl --fail http://127.0.0.1:5178/api/healthz
```

Open `http://127.0.0.1:5178` once readiness returns `ready: true` and `isolatedTest: true`.

## Create the demonstration accounts

1. Sign in as the administrator. **Operational settings** controls the cutoff, which defaults to 20:00 India time. Set it to 24 for a demo at any time. Check **Hubs**, **Service areas**, and **Transport routes** for the seeded network.
2. In **Riders**, invite a delivery agent with a van and both the Pune and Mumbai service areas. In **Hub managers**, invite one manager for Pune and another for Mumbai.
3. The local mailbox stores a private JSON file per recipient. The filename is the SHA-256 digest of the invitation email, followed by `.json`. Compute the filename with `printf '%s' 'rider@example.test' | shasum -a 256`, then open the file privately in an editor and follow its setup link. Links expire after 15 minutes. Use separate browser profiles for each role.
4. Use public registration for the customer. Create a fictional profile and keep another signed-out window for public tracking.

| City | State | Seeded PINs |
| --- | --- | --- |
| Mumbai | Maharashtra | 400001, 400002, 400050 |
| Pune | Maharashtra | 411001, 411002, 411004 |
| Ahmedabad | Gujarat | 380001, 380002 |
| Bengaluru | Karnataka | 560001, 560002 |
| Delhi | Delhi | 110001, 110002 |

Every listed city has one synthetic demo hub. Each pair has directional demonstration lanes. Real commercial coverage requires a separately configured network.

## Direct delivery and deferred dispatch

1. Sign in as admin and open **Pricing**. Review the version, route and weight allowances, rates and measurement limits. All defaults are demonstrations. The direct base is ₹60, hub base ₹120, hub handling ₹40 and cash handling ₹25. Included road distance is 5 km direct or 20 km hub. Extra road distance is ₹3/km direct or ₹1.20/km hub. The default divisor is 5000, included weight is 1 kg, the additional charge is ₹15/kg and billed weight rounds up to 0.5 kg. The minimum totals are ₹60 and ₹120. Parcel limits are 30 kg actual weight and 200 cm per dimension.
2. Sign in as the customer. From the dashboard choose **Create shipment**. Book a Pune 411001 to Pune 411002 local delivery. Use a 1 kg document with dimensions 22 × 15 × 3 cm. Review all charge lines and choose **Sender pays at pickup**.
3. Confirm and download the shipping label and booking receipt. Scan the label QR or open the tracking reference while signed out. The QR contains only the public tracking URL.
4. Take the rider online. Open the assigned shipment and verify the cash amount before recording pickup and simulated payment. Download the cash receipt as the customer. Start delivery and record arrival as the rider.
5. Go to the customer's order details and get the delivery code. Share it privately with the fictional recipient. Enter it in the rider's handover form and complete delivery. Verify that no second cash collection appears. Download proof of delivery as the customer.

Go offline as the rider and confirm a separate eligible Pune shipment. Verify it is awaiting assignment, then bring the rider online and wait for the assignment to appear. Use another shipment to verify cancellation before pickup and release of the rider slot.

## Hub delivery

1. Book a 1 kg document from Pune 411001 to Mumbai 400001. Review the displayed origin and destination hubs and choose **Receiver pays at delivery** and confirm the quote.
2. As Pune’s hub manager, assign the pickup leg to the van rider. The rider starts pickup, records arrival and collects the parcel.
3. The rider starts the trip to Pune’s hub, records arrival and requests the handover. The manager opens **Awaiting receipt**, verifies the parcel and accepts it into inventory.
4. The Pune manager assigns an intercity rider. The rider acknowledges readiness and the manager releases the parcel from **Awaiting dispatch**. The rider starts intercity transit, records arrival and requests receipt at Mumbai. Mumbai’s manager verifies and accepts the shipment.
5. The Mumbai manager assigns the last-mile leg, waits for rider readiness and releases the parcel. The rider starts delivery and records arrival. The customer issues the delivery code and the rider completes the handover, confirming simulated cash at delivery. The charge stays pending during pickup and both hub handovers.
6. Compare the event timeline with each hub’s history and the admin audit log. The public view shows only coarse shipment details.

## Failed delivery, reattempt and return

1. At an outbound final stop select **Record failed delivery**. Choose a reason, add notes if needed and confirm that the rider attempted delivery at the recorded address and retains the parcel. The rider remains assigned.
2. As admin, open **Failed deliveries**, review the record and authorize a second attempt or a return. If authorizing a second attempt, return to the assigned rider and start it by marking out for delivery. Use a new code for successful delivery. A second physical failure prohibits another attempt and creates a return request.
3. Open **Returns** and review the request. Plan the route. A direct return leaves the existing rider responsible for the parcel. For a hub return, the current rider returns the parcel to the destination hub. The rider records arrival and requests receipt. The hub manager accepts the parcel, assigns a van or truck to the reverse lane, and releases it after the rider reports readiness. The rider records reverse transit. At the origin hub, the rider records arrival and requests receipt. The manager accepts the parcel and releases it to the assigned final return rider once that rider reports readiness. If there is no reverse lane, activate an eligible lane and retry planning. The parcel stays in recorded custody while the exception is open.
4. The final rider starts the return trip and records arrival at the sender. The customer issues the return code for the sender. Submit it with the final return action. Download **Proof of return** and verify the original payment record. Returns add no fee or refund.

## Navigation, appearance and printed output

Sign in separately as all four roles. In each session visit the root, login and register paths to verify the role destination. Check authorized deep links and open public tracking while signed out. Use the sun/moon button to switch between Light and Dark. Refresh to check persistence. A browser without a saved preference starts in Light mode. Open the notification bell, mark an item as read, then confirm **Clear all** and refresh. Only your prior notifications are dismissed.

Check the workspaces at mobile, tablet and desktop widths. Open the mobile menu, use keyboard navigation, inspect a long tracking reference, open a planned map, and check an account form and a hub handover. Print a label from the PDF viewer and check that the QR and address blocks are legible. Avoid putting live codes or sensitive information in screenshots.

For a direct return that needs a different rider, an administrator can request **Transfer return custody** on the return record before the sender handover begins. Arrange for both riders to meet at the recorded failed-delivery stop. The holding rider confirms release, then the receiving rider confirms receipt. Only receipt moves the assignment and frees the previous rider's slot.

## Geoapify free-plan setup

Create a Geoapify project on the Free plan and obtain an API key for **Geocoding**, **Address Autocomplete** and **Routing**. Review the current plan terms before configuring a key. Configure `MAPS_PROVIDER=geoapify` and set `GEOAPIFY_API_KEY` in the backend environment. Use an independently restricted browser key for the optional Geoapify raster layer. Set `VITE_GEOAPIFY_TILE_KEY` in the frontend build environment, restrict it to the intended origins and tile API where supported, and rebuild. Without the browser key the planned route is displayed on a plain canvas. [Geoapify setup](https://www.geoapify.com/get-started-with-maps-api/) · [Free plan and attribution terms](https://www.geoapify.com/pricing/) · [Map tiles](https://apidocs.geoapify.com/docs/maps/map-tiles/)

The backend shares rate limits through MongoDB, bounds daily calls, coalesces identical in-flight requests per process and keeps a short in-memory result cache. The browser debounces suggestions and loads tiles only after the customer or agent opens a map. Watch total credits across both keys in the Geoapify project and keep usage within the Free plan. The route snapshot retains the geometry and calculated measures under the provider’s data terms and includes required attribution in authorized views. [Geoapify credit guidance](https://www.geoapify.com/credits/) · [Geoapify data usage and caching](https://www.geoapify.com/)

Use a dedicated replica-set database and configure the intended service network through the admin workspace before live booking. The Geoapify provider excludes records flagged as synthetic demo coverage. Confirm an authorized sample address, route duration and map attribution before acceptance. Backend keys belong only in the server environment. Production requires a configured Geoapify provider and fails at startup when its configuration is missing.

## Stop the demo

Use a PIN outside the seeded list to demonstrate an unsupported route. When finished, stop only the processes you started for this demo.

```sh
kill "$lp_demo_ui_pid" "$lp_demo_api_pid"
kill "$(cat "$LP_DEMO_DIR/mongo.pid")"
```

The temporary directory contains the disposable database and private mailbox. Keep them separate from your development data.

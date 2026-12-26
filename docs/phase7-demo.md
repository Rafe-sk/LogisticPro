# Local Phase 7 setup and role walkthrough

Use Node.js 24 LTS, MongoDB 7 or newer, and `mongosh`. The steps create a separate loopback replica set and a private mailbox under a temporary directory. Use reserved `example.test` emails and fictional contacts throughout. The demo provider generates deterministic coordinates, distances and timings for the seeded PINs.

## Start the isolated services

Run from the repository root in zsh or Bash. If a port is already in use, select a free port and update every reference to it.

```sh
npm --prefix Backend ci
npm --prefix Frontend ci

export LP7_DIR="$(mktemp -d)"
mkdir -m 700 "$LP7_DIR/mongo" "$LP7_DIR/mail"
mongod --bind_ip 127.0.0.1 --port 27029 --dbpath "$LP7_DIR/mongo" \
  --replSet lp7 --logpath "$LP7_DIR/mongo.log" --pidfilepath "$LP7_DIR/mongo.pid" --fork
mongosh --quiet --port 27029 \
  --eval 'rs.initiate({_id:"lp7",members:[{_id:0,host:"127.0.0.1:27029"}]})'
mongosh --quiet --port 27029 --eval 'db.hello().isWritablePrimary'
```

Wait for the last command to report `true`, then set up a private environment file in the temporary directory.

```sh
(
  umask 077
  cat > "$LP7_DIR/backend.env" <<ENV
NODE_ENV=test
MONGODB_URI=mongodb://127.0.0.1:27029/logisticpro_test_phase7_demo
JWT_SECRET=$(openssl rand -hex 32)
JWT_ISSUER=lp7-local
JWT_AUDIENCE=lp7-web
APP_ORIGIN=http://127.0.0.1:5175
PORT=8002
HOST=127.0.0.1
MAPS_PROVIDER=demo
RECOVERY_MODE=mailbox
RECOVERY_MAILBOX_DIR=$LP7_DIR/mail
ENV
)
(cd Backend && node --env-file="$LP7_DIR/backend.env" scripts/operations.js seed-demo)
```

Provision an administrator with a unique email and a password of at least 14 characters. Send the password through stdin using a protected pipe. For Bash or zsh, this example uses a prompt with echo disabled.

```sh
printf 'Administrator password: ' >&2
IFS= read -rs lp7_admin_password
printf '\n' >&2
printf '%s' "$lp7_admin_password" | (
  cd Backend && node --env-file="$LP7_DIR/backend.env" scripts/operations.js provision-admin admin@example.test
)
unset lp7_admin_password
```

Start the services in two terminals with access to `LP7_DIR`, or launch these background processes from the same shell.

```sh
(cd Backend && exec node --env-file="$LP7_DIR/backend.env" index.js) &
lp7_api_pid=$!
(cd Frontend && DEV_API_TARGET=http://127.0.0.1:8002 exec npm run dev -- --host 127.0.0.1 --port 5175 --strictPort) &
lp7_ui_pid=$!
curl --fail http://127.0.0.1:5175/api/healthz
```

Open `http://127.0.0.1:5175` once readiness returns `ready: true` and `isolatedTest: true`.

## Create the demonstration accounts

1. Sign in as the administrator. **Operational settings** controls the cutoff, which defaults to 20:00 India time. Set it to 24 for a demo at any time. Check **Hubs**, **Service areas**, and **Transport routes** for the seeded network.
2. In **Riders**, invite a delivery agent with a van and both the Pune and Mumbai service areas. In **Hub managers**, invite one manager for Pune and another for Mumbai.
3. The local mail directory holds one private file per email. For an invitation sent to `rider@example.test`, open its setup link locally using the following command to find the message. Give each staff member their own browser profile or private window. The links expire in 15 minutes and can be reissued through the admin workspace.

   ```sh
   lp7_mail_id="$(printf '%s' 'rider@example.test' | shasum -a 256 | cut -d ' ' -f1)"
   cat "$LP7_DIR/mail/$lp7_mail_id.json"
   ```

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

1. Go online as the rider. As the customer, book a 1 kg document with pickup PIN 411001 and delivery PIN 411002 using Pune, Maharashtra at both stops. Confirm the cash quote. The assignment should appear in the rider workspace.
2. As the rider, mark **Picked up**, **In transit**, **Out for delivery** and **Delivered** in order. Confirm the simulated cash amount at delivery. The released slot appears in the availability summary.
3. Go offline as the rider. Confirm another eligible Pune booking and open its receipt or shipment details. Check **Awaiting rider assignment** and the confirmation message. Go online while the customer page is still open. The customer and rider views refresh automatically.
4. Open the planned route and compare it with the event timeline and payment record. Try a cancellation before pickup on another booking. Check the shipment and cash counts in the admin workspace.

## Hub delivery

1. Book a 1 kg document from Pune 411001 to Mumbai 400001. Review the displayed origin and destination hubs and confirm the quote.
2. In **Shipment management**, locate the tracking reference and assign the pickup leg to the van rider. The rider records pickup.
3. As Pune’s hub manager, open **Awaiting receipt** and verify the reference with **Verify receipt**. The parcel appears in **Inventory**. The administrator assigns the intercity leg.
4. From **Awaiting dispatch**, confirm the parcel handover to the rider. The rider records **In intercity transit**, then Mumbai’s manager records receipt.
5. The administrator assigns the last-mile leg. Mumbai’s manager dispatches it, then the rider records **Out for delivery** and **Delivered** and confirms simulated cash collection.
6. Compare the event timeline with each hub’s history and the admin audit log. The public view shows only coarse shipment details.

Use a PIN outside the list to exercise the unsupported-route response. For the simulated no-rider case, leave each rider offline before confirming. When finished, stop only the processes started for the demonstration.

```sh
kill "$lp7_ui_pid" "$lp7_api_pid"
kill "$(cat "$LP7_DIR/mongo.pid")"
```

## Geoapify free-plan setup

Create a Geoapify project on the Free plan and obtain an API key for **Geocoding**, **Address Autocomplete** and **Routing**. The Free plan requires no payment card. Configure `MAPS_PROVIDER=geoapify` and set `GEOAPIFY_API_KEY` in the backend environment. Use an independently restricted browser key for the optional Geoapify raster layer. Set `VITE_GEOAPIFY_TILE_KEY` in the frontend build environment, restrict it to the intended origins and tile API where supported, and rebuild. Without the browser key the planned route is displayed on a plain canvas. [Geoapify setup](https://www.geoapify.com/get-started-with-maps-api/) · [Free plan and attribution terms](https://www.geoapify.com/pricing/) · [Map tiles](https://apidocs.geoapify.com/docs/maps/map-tiles/)

The backend shares rate limits through MongoDB, bounds daily calls, coalesces identical in-flight requests per process and keeps a short in-memory result cache. The browser debounces suggestions and loads tiles only after the customer or agent opens a map. Watch total credits across both keys in the Geoapify project and keep usage within the Free plan. The route snapshot retains the geometry and calculated measures under the provider’s data terms and includes required attribution in authorized views. [Geoapify credit guidance](https://www.geoapify.com/credits/) · [Geoapify data usage and caching](https://www.geoapify.com/)

Use a dedicated replica-set database and configure the intended service network through the admin workspace before live booking. The Geoapify provider excludes records flagged as synthetic demo coverage. Confirm an authorized sample address, route duration and map attribution before acceptance. Backend keys belong only in the server environment. Production requires a configured Geoapify provider and fails at startup when its configuration is missing.

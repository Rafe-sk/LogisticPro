# LogisticPro Phase 6 report

Phase 6 prepares the repository for portfolio publication and an approved hosted deployment. The [README](README.md) describes the app, architecture, REST and GraphQL boundaries, authentication, local workflows and testing. It uses existing sanitized screenshots and records previous test results separately from the checks run in this phase. The [deployment guide](docs/deployment.md) covers provider setup, security checks, demo operations and publication.

## Configuration

| File | Purpose |
| --- | --- |
| [`Frontend/vercel.js`](Frontend/vercel.js) | Evaluates `LOGISTICPRO_API_ORIGIN` at build time, requires a canonical HTTPS origin, places the prefix-stripping API rewrite before the SPA fallback, and opts API routes out of caching. |
| [`render.yaml`](render.yaml) | Declares a Node 24 web service rooted in `Backend/`, a direct `node index.js` start command, `/healthz`, disabled recovery and prompted environment values. Automatic deploys are off. The Blueprint specifies a Free instance for initial demo setup, subject to an approved plan review. |
| [`Frontend/eslint.config.js`](Frontend/eslint.config.js) | Applies Node globals to the Vercel configuration so it is covered by frontend lint. |
| [`.gitignore`](.gitignore) | Ignores local Vercel linkage and pulled configuration under `.vercel/`. |

The only upstream value Vercel needs is the actual Render HTTPS origin. Configure it as **`LOGISTICPRO_API_ORIGIN`** in the correct Vercel project environment and redeploy. Render needs **`APP_ORIGIN`** set to the exact canonical frontend origin and a dedicated Atlas URI in **`MONGODB_URI`**. The guide lists the remaining required values and leaves mail credentials and proxy trust unset for initial deployment.

The backend uses the existing MongoDB SRV/URI support, starts listening after database and index readiness, and handles graceful shutdown directly. Express retains JWT session cookies, cross-site request rejection and exact-origin credentialed CORS. End-to-end header forwarding and cache behavior through the deployed proxy require a hosted check. [Vercel programmatic configuration](https://vercel.com/docs/project-configuration/vercel-ts), [Vercel external rewrites](https://vercel.com/docs/routing/rewrites), [Render Blueprint specification](https://render.com/docs/blueprint-spec), [Atlas connectivity](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/)

## Verification

| Check | Result |
| --- | --- |
| Frontend production build | Passed on Node.js 24.24.0. Vite transformed 1,604 modules. The output matched the locally verified Phase 5 build byte for byte. |
| Frontend ESLint | Passed with zero warnings and errors using `--max-warnings 0`. |
| Vercel programmatic configuration | Evaluated with a synthetic HTTPS origin. Checked rewrite order and cache headers. Rejected seven missing or invalid origin cases, including a URL containing credentials. |
| Render and GitHub Actions | Parsed both YAML files and checked expected runtime, start command, health path, environment and CI settings against the local files and platform documentation. GitHub Actions execution remains a hosted check. |
| Backend startup smoke | Used `node index.js` in production mode with a synthetic signing key and temporary loopback MongoDB. Verified readiness, HSTS, no-store, secure host-only cookie attributes, session restore, exact-origin CORS, foreign-origin rejection, disabled reset and clean SIGTERM exit. |
| Git and documentation | Reviewed the index and 134 candidate files, checked diff whitespace and confirmed ignore rules. All 62 relative documentation links and anchors and all 14 screenshot files passed validation. The redacted candidate scan reported zero secret findings. |

The frontend and API behavior come from the previously tested implementation. Phase 5 remains the record for the full API regression, Selenium, Cypress, JMeter and dependency review. Provider accounts, Atlas connectivity, deployed rewrites and browser behavior at the final HTTPS origin were outside Phase 6 verification.

## Release blockers

1. **Before pushing** — Obtain owner approval, verify the intended repository and visibility, and resolve historical credential rotation. The prior audit records historical signing material and retired identity-provider configuration. Rotation status remains to be confirmed. Git history and the staging index were left intact.
2. **Before connecting providers** — Select approved staging and public domains, review instance cost and access settings, and prepare narrowly scoped Atlas access and fresh backend credentials.
3. **Before inviting testers** — Verify the actual proxy preserves cookies, Origin, response headers and API errors. Confirm the frontend SPA fallback, Atlas index readiness, hosted CI, end-to-end workflows and the public API ingress boundary. Confirm that proxy trust and rate limits behave correctly along all allowed paths.
4. **Before demonstrating agents on the hosted system** — Review and approve a restricted operator job or seed for synthetic accounts and bookings. The local CLI remains limited to disposable tests. Start with fictional data, an approved access gate and a documented 30-day fixture retention plan.
5. **Before publishing the live URL** — Verify the canonical production deployment, then update the README and GitHub About section. Keep recovery disabled until a real mail provider and the recovery flow have both been verified.

All deliverables are in the working tree, pending manual approval.

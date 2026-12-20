# DeployDesk

DeployDesk is a single-server MERN workspace for project management, manually reported releases and observed HTTP availability. The React client and Express API share one origin. MongoDB stores accounts, projects, releases, observations, incident metadata and encrypted connections.

## Live deployment

- **Published application:** [https://deploydesk-dklp.onrender.com](https://deploydesk-dklp.onrender.com)
- **Published deployment branch:** `enhancement/render-deployment` (single-origin Render Web Service and MongoDB Atlas `DeployDesk-Production`)
- **Release scope:** Only the published `enhancement/render-deployment` branch is deployed at the URL above; no unpublished local enhancements are live.

## Quick start

Use Node.js 24.16 and npm 11 from the repository root. On a fresh checkout run

```sh
npm ci
npm run local
```

Open [DeployDesk](http://127.0.0.1:5000) and register. No Atlas account, cloud tokens or environment file are needed for a local walkthrough. The first run downloads MongoDB 8.0.16 into `.cache/mongodb` if necessary. Allow network access and about 756 MB for the Windows download. Use Ctrl+C to stop the app.

| Command | When to use it |
| --- | --- |
| `npm run local` | Build and run with persistent MongoDB under the ignored `.local/mongodb` folder |
| `npm run demo` | Use a disposable database that starts empty |
| `npm run dev` | Use Vite and Express with your configured MongoDB URI |
| `npm run db:check` | Ping the configured database |
| `npm run build` then `npm start` | Serve the production build with the configured database |

Local mode ignores the configured Atlas URI and reads optional keys and monitoring targets from `server/.env`. It uses a loopback-only MongoDB process without database authentication. Use only on a trusted, single-user development machine. Do not run local and demo mode simultaneously. Use a dedicated secured database for production.

## Architecture

| Layer | Implementation |
| --- | --- |
| Browser | React 19, React Router, Tailwind CSS 4, Vite 8 and responsive layouts. The authenticated workspace loads on demand |
| API | Node.js, Express 5 and Mongoose. Versioned JSON routes enforce session and owner checks. Express serves the client build in local and production modes |
| Data | MongoDB stores each project's bounded environments and services together. Deployments, health observations and encrypted integrations have separate collections. The opening failed observation stores the incident |
| Monitoring | One server process checks approved HTTPS targets every five minutes. MongoDB aggregations supply current health, response times, observed availability and incident history |
| Tests | Node test runner, Supertest, disposable MongoDB, Vitest, Testing Library and Playwright Core with Edge |

## First session

1. Register and create a project. Supply an optional HTTPS repository URL without credentials, query parameters or fragments.
2. Open **Environments**. Add Development, Staging or Production with a branch and optional HTTPS application link. Register services under each environment. Each project supports 10 environments and each environment supports 10 services.
3. Under **Deployments**, record a release and its actual status. Select a queued release to mark it running or cancelled. Running releases can succeed, fail or be cancelled. Completed records keep the original labels. A retry is a new record. Start and finish default to recording time for a new running or terminal status respectively. Missing durations stay blank.
4. Follow the [operations guide](docs/OPERATIONS.md) to allow a monitoring target for your account. Assign it to a service, then open **Monitoring**. A service URL by itself never enables outbound requests.
5. Use **Analytics** for observed intervals and **Incidents** for failures and recoveries. The dashboard prioritizes production health. **Integrations** verifies credentials on demand. DeployDesk never triggers external deployments or automatically imports provider history.

## Screenshots

These are Edge captures from the [isolated browser test](server/scripts/browser.mjs). The test creates a disposable account, records a manual release and measures a local endpoint returning one HTTP 503 followed by one HTTP 200. The displayed 50% reflects those two checks only. No cloud account or live deployment is represented.

![Dashboard showing project health, observed coverage and a manual release](docs/screenshots/dashboard.png)

[Sign in](docs/screenshots/sign-in.png) · [Service management on a phone](docs/screenshots/services.png) · [Deployments](docs/screenshots/deployments.png) · [Monitoring](docs/screenshots/monitoring.png) · [Incident details](docs/screenshots/incident.png) · [Analytics](docs/screenshots/analytics.png) · [Integrations](docs/screenshots/integrations.png) · [Mobile dashboard](docs/screenshots/dashboard-phone.png)

## Scope and limitations

DeployDesk records releases manually. One-click deployment, automatic provider imports and rollback are outside this release. Provider checks require a separate encryption key and authorized credentials. Redis verification supports Upstash REST. HTTP monitoring requires a server-approved target. An empty account shows missing coverage until checks complete. Uptime is the fraction of successful observations, including manual checks. The scheduler, rate limits and write locks assume one continuously running backend.

See the [API contract](docs/API.md), [operations guide](docs/OPERATIONS.md), [technical interview guide](docs/INTERVIEW.md), [verification record](docs/VERIFICATION.md) and [Frigga assessment checklist](docs/FRIGGA.md).

## Run a local demo

After installation, stop any persistent local instance and run

```sh
npm run demo
```

Open [the local demo](http://127.0.0.1:5000). This builds the client and starts Express with an isolated MongoDB process. The demo ignores Atlas configuration, generates a temporary signing key, and discards accounts on exit. Stop it with Ctrl+C before starting the development server.

The demo and integration tests reuse the cached MongoDB binary. Each uses its own isolated data directory.

## Connect development to Atlas

1. Follow the [Atlas driver connection guide](https://www.mongodb.com/docs/atlas/driver-connection/). Allow the development machine's IP and use a database user with read/write access to the dedicated DeployDesk database.
2. Use the existing ignored `server/.env`. On a new checkout, copy `server/.env.example` to `server/.env` and generate a unique random `JWT_SECRET` of at least 32 characters with a password manager.
3. Set `MONGODB_URI` to the Atlas driver URI with the database name in its path, for example `/deploydesk` before the query string. Keep credentials in the server environment. The client does not need them.
4. Run `npm run db:check` to validate the configuration and ping MongoDB without modifying application data. This does not test write permissions.
5. Run `npm run dev` and open [DeployDesk](http://localhost:5173). Vite proxies `/api` to Express on port 5000. Express waits for the database and the unique email index before listening.

If the ping fails, check the database user, URI encoding, DNS and Atlas network access. The connection error omits the URI. Keep `CLIENT_ORIGIN` equal to the browser origin including the port and without a trailing slash.

## Authentication contract

Use `/api/v1/auth` for all authentication requests. The unversioned endpoints return 404. Deploy the client and server together. Users with older cookies must sign in again because those tokens lack the required audience.

Send JSON for POST requests. The `Origin` header must exactly match `CLIENT_ORIGIN`. Browsers supply it for the app's POST requests. API tools must set it explicitly. Missing or mismatched origins return 403. The JSON body limit is 12 KiB. Larger payloads return 413. Account responses contain only `user.id`, `user.name` and `user.email`.

| Method and path | Input | Success |
| --- | --- | --- |
| POST `/api/v1/auth/register` | name, email, password | 201, account and session cookie |
| POST `/api/v1/auth/login` | email, password | 200, account and session cookie |
| GET `/api/v1/auth/me` | Session cookie | 200, account or 401 for a missing or invalid session |
| POST `/api/v1/auth/logout` | Empty JSON object | 204, session revoked and cookie cleared |

- Names are trimmed and limited to 80 characters. Emails are trimmed, lowercased and uniquely indexed. Passwords accept 8–128 characters. New hashes use Argon2id v19 with 64 MiB of memory, three passes, one lane and a random 16-byte salt.
- Existing `scrypt-v1` hashes are upgraded to Argon2id on the next successful login. The database stores the new hash and the new session in one conditional update. Failed logins leave the stored password unchanged.
- The API verifies the HS256 JWT signature, issuer (`deploydesk`), audience (`deploydesk-api`) and expiry, then checks the user and session ID in MongoDB. Each user retains up to 10 session IDs. Signing out revokes only the current session. The HTTP-only cookie expires in eight hours, uses SameSite=Lax, is scoped to `/api` and requires HTTPS in production.
- Helmet sets the content security policy and other security headers. Production also enables HTTP Strict Transport Security and HTTPS upgrades.
- Registration and login share a limit of 20 requests per IP per 15 minutes per server process. A duplicate email returns 409. Invalid credentials return 401. Rate limiting returns 429.
- React restores the session before rendering `/dashboard` and rechecks on window focus. The API independently enforces access to the profile.

## Verification and production build

| Command | Purpose |
| --- | --- |
| `npm test` | Run the Node/Supertest integration suite against disposable MongoDB, then the Vitest React suite |
| `npm run build` | Generate optimized static assets in `client/dist` |
| `npm start` | Run Express with the configured database and serve the built client on the same origin |

Run `npm run test:production` for the production-mode checks, `npm run test:persistence` for restart durability, `npm run test:tls` for a local HTTPS check and `npm run test:browser` for the end-to-end browser workflow. The browser suite uses Playwright Core and installed Microsoft Edge by default. Set `BROWSER_CHANNEL=chrome` to use installed Chrome. The HTTPS test requires OpenSSL on PATH or Git for Windows.

For deployment prerequisites, proxy configuration, credentials, backup and limitations, see [Operations](docs/OPERATIONS.md).

## AI Development Experience

DeployDesk underwent five read-only **Code0** architecture and quality reviews during assessment preparation on 19 December 2026, paired with independent source verification and local automated test runs recorded in [the Frigga assessment record](docs/FRIGGA.md) and [the verification record](docs/VERIFICATION.md). Only source-backed findings and sanitized summaries are committed here; raw private conversation transcripts are not stored in the repository.

| Review activity | Core findings checked | Independent verification & outcome |
| --- | --- | --- |
| 1. Architecture trace | Single-origin React Fetch client, Express static/API bootstrap, and single-process 5-minute monitoring scheduler (stopped or down processes pause sweeps). | Traced [client API helper](client/src/api.js), [server startup](server/src/index.js), [monitoring service](server/src/services/monitoring.js), and [production checks](server/scripts/production-check.mjs) (`npm run test:production`). Confirmed single-origin routing and documented single-process scheduling/downtime limitations in [operations](docs/OPERATIONS.md). |
| 2. Backend security & APIs | Logout removes only the current session ID while keeping peer sessions valid; duplicate registration returns `409`; auth rate limiting is per process. | Audited [authentication handlers](server/src/auth.js) and verified session isolation, origin validation, cookie flags, and limit assertions in [auth tests](server/test/auth.test.js). |
| 3. MongoDB & data integrity | Projects embed bounded environments/services; opening failure observation stores the incident with a partial unique open-incident index; recovery/follow-up updates are separate writes. | Inspected [Project](server/src/models/Project.js), [HealthCheck](server/src/models/HealthCheck.js), and [incident service](server/src/services/incidents.js), then ran [workspace suite](server/test/workspace.test.js) covering incident uniqueness, recovery, and cleanup after interrupted deletions. |
| 4. React implementation | Environment/service forms keep assigned monitoring targets during unrelated updates, though failed background refreshes could disrupt editing without targeted regression coverage. | Audited [Environments](client/src/Environments.jsx) and [shared data hook/UI](client/src/ui.jsx); verified loading, failed, removed, and approved target-list cases cleanly preserve values in [Workspace.test.jsx](client/src/Workspace.test.jsx). |
| 5. Automated testing & QA | Full client/server coverage highlighted a cross-test dependency in an earlier dashboard assertion. | Inspected [workspace test isolation](server/test/workspace.test.js#L62-L75) and isolated test fixtures cleanly; split `npm test` counts from standalone browser, TLS, persistence, and production verification suites in [VERIFICATION.md](docs/VERIFICATION.md). |

See [docs/FRIGGA.md](docs/FRIGGA.md) for the complete review matrix, sanitized submission checks, and release checklist.

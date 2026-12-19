# DeployDesk verification record

Local acceptance run on **19 December 2026**, Windows x64, Node.js 24.16.0 and npm 11.13.0. All automated database tests used disposable MongoDB instances. The original local baseline was reproduced before final fixes with 97 backend and 51 frontend tests passing.

## Submission rerun on 19 December 2026

The submission run passed 104 server tests and 57 client tests, the production build and 16 deep links, and the MongoDB restart check. Two environment issues affected the first attempts at the separate TLS and browser checks.

- Windows blocked the MSYS OpenSSL process. The TLS script now prefers the native Git for Windows executable. Running `npm run test:tls` again passed the 200, 503, redirect and timeout assertions.
- Edge exited at startup. Running `npm run test:browser` with `BROWSER_CHANNEL=chrome` rebuilt the client and passed the isolated browser workflow, including failure and recovery, account isolation and the provider fixtures.

The earlier Edge screenshots and acceptance results below are retained for comparison. The dependency audit and Vite proxy smoke check belong to that earlier run.

## Earlier acceptance results

| Command or check | Observed result |
| --- | --- |
| `npm test` | **161 passed**. Node/Supertest passed 104 with zero failures, cancellations or skips. Vitest passed 57 across both frontend test files |
| `npm run test:production` | Vite built the client. Production-mode Express served 16 frontend routes and the initial assets. JSON 404, protected API, HSTS and Secure cookie assertions passed. Emitted JavaScript contained neither development JSX nor the checkout path |
| `npm run test:persistence` | Reopened the temporary MongoDB data directory after shutdown and found the journaled project by ID |
| `npm run test:tls` | Local HTTPS checks passed for 200, 503, 302 without following the redirect, and a timeout. Four requests reached the test server |
| `npm run test:browser` | Rebuilt the frontend and passed the complete isolated Edge workflow without an uncaught page error |
| Vite proxy smoke check | A local Vite server proxied registration, profile and dashboard reads to Express. Unauthenticated and cross-origin requests returned 401 and 403 respectively |
| Dependency checks | `npm ls --all` reported no dependency problems. `npm audit` reported zero known vulnerabilities at the time of this run |
| Submission review | Checked candidate file paths, credential patterns, local secret values and built text assets. No exposed credentials found. The server template contains no secrets. Local environment, database, caches and compiled output are ignored |
| Extension preservation | SHA-256 before and after matched `D04A3DAB2875C8835A0D4A3E426B52664A0AE639D95C6F6DB1835F5F55B09514` |

The browser, TLS, persistence and production checks run separately from the 161-test count. To reproduce, run `npm ci` on a fresh checkout and use the [operations checklist](OPERATIONS.md#pre-submission-check). The browser suite needs Edge or an installed Chrome with `BROWSER_CHANNEL=chrome`. The TLS suite needs OpenSSL on PATH or the Git for Windows installation. The first database run needs access to the MongoDB binary download.

## Browser walkthrough

1. A guest opening a protected project route was redirected to sign-in. The test registered a disposable account and checked its empty dashboard.
2. It created and renamed a project, reloaded a nested URL, changed an environment from development to staging, removed a service and environment, and created a production service. Renaming the service preserved its assigned monitor.
3. It recorded a manual release, progressed it from queued through running to success, and filtered the history by failed and successful releases.
4. The test transport measured a controlled local HTTP endpoint. A manual check received 503 and opened an incident. Invoking the scheduler's sweep received 200, closed the incident and updated both analytics and global health. One available observation out of two produced the displayed 50%. The test invoked the sweep directly. It did not wait five minutes or monitor a public service.
5. The provider catalog displayed all five providers. With isolated GitHub API responses the test connected, detected failed verification, replaced the test token and disconnected. No provider account was contacted.
6. Logout blocked direct re-entry. A second user received HTTP 404 for the first user's project. The original user signed in again, deleted that project and verified the workspace stayed empty after another login.
7. The document width matched the viewport at all captured sizes, covering 320, 375, 768, 1024, 1366 and 1440 pixels. These checks cover Edge at simulated widths. Physical devices and other browser engines were outside the run.

The [nine screenshots](../README.md#screenshots) are direct captures of this browser run using a disposable test identity. The script writes fresh images under ignored `.cache/`. Only reviewed captures are copied to `docs/screenshots/`. Reruns can produce different timestamps, identifiers and measured durations.

## Security and regression coverage

- Authentication tests cover Argon2id verification, legacy hash migration, expired or invalid JWTs, issuer and audience validation, session revocation and replay, request size, exact origins, Helmet, cookie flags and rate limiting.
- Workspace tests use separate accounts for project, nested service, deployment, health, incident, analytics and integration isolation. They cover invalid field types, impossible calendar dates, illegal release transitions and deletion during an active check.
- Outbound tests reject disallowed URLs, private addresses and mixed public/private DNS results. Test-only local transports leave the production destination checks in place. Provider fixtures verify encrypted storage, owner binding, tamper rejection and deletion.
- The final fixes prevent scheduled checks being skipped under manual load, preserve monitoring when editing a service without its target list, reject malformed deployment inputs and remove local development paths from production scripts. See [technical examples](INTERVIEW.md#debugging-examples-from-implementation).

## Remaining external checks

Live Atlas connectivity, provider credentials, public HTTPS monitoring and a hosted deployment have not been verified. The working local application requires none of these. A live check needs authorized configuration. The local verification suite cannot establish external provider availability or a production uptime guarantee.

The [Code0 review record](FRIGGA.md) summarizes five read-only reviews and links each finding to the relevant source and tests. Publishing requires explicit approval.

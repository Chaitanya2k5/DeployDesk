# DeployDesk technical interview guide

## A short explanation

DeployDesk is a MERN project workspace. A developer organizes services by project and environment, records releases and can monitor approved HTTPS endpoints. The dashboard distinguishes a failed release from a running service outage. It shows missing observations explicitly so availability percentages have context.

## Walk through one request

1. React Router opens a project URL. App restores the HTTP-only session through /api/v1/auth/me. Workspace renders only after verification.
2. The shared fetch helper sends same-origin cookies. The useData hook aborts outdated reads, supports retries and can refresh a visible page every minute.
3. Express applies Helmet, the 12 KiB JSON limit and an exact origin check for mutations. The authentication guard checks the token signature, issuer, audience and expiry, then looks up the session ID on the user.
4. The router looks up both the requested ID and authenticated owner. Guessing another project ID produces the same 404 as an absent project. A nested service must belong to its specified environment.
5. Mongoose reads the project and its bounded environments and services. A separate query groups observations by service so the dashboard can calculate fresh health without copying status into multiple collections.

## Why the data is structured this way

| Record | Design reason |
| --- | --- |
| User | Retains Phase 1 Argon2id hashes and a bounded list of revocable session IDs |
| Project | Embeds up to 10 environments with up to 10 services each. Configuration is usually read together |
| Deployment | Separate history grows over time. A transition condition on the previous status prevents concurrent updates from rewriting a completed release |
| HealthCheck | Independent observations expire after 30 days. The opening sample carries the incident metadata and is exempt from expiry while open |
| Integration | Dedicated credential records keep encrypted tokens out of normal user and project queries. This fourth new collection supports actual token management |

Project writes are serialized briefly per project. A network request releases the application thread and does not hold the project lock. The monitor verifies that the project, service and target are still valid before recording its result. Deletion marks the project first. The application can resume unfinished cleanup at startup without depending on replica-set transactions.

## Explain availability accurately

- A service is healthy for a successful fast response, degraded for a successful slow response and down for a failed observation. Results older than 15 minutes become stale.
- Environment status prioritizes down, then degraded, then missing or stale observations. An environment without an enabled target is unmonitored. Service coverage is shown separately.
- Production environments determine project health when present. Otherwise all active environments contribute. A staging outage can remain visible without marking a healthy production app down.
- Observed uptime equals available observations divided by all completed observations. A degraded response is available. An average response time uses successful samples only. No completed observations means no percentage.
- The 24-hour, 7-day and 30-day charts use 24 hourly, 28 six-hour and 30 daily buckets respectively. The graph leaves gaps between missing samples. Interval coverage reports how many buckets contain observations. Manual checks also contribute. These measurements describe sample-based availability.
- A failed observation opens an incident. Further failures update the same opening record. A successful check records recovery. Duration is elapsed time between the first failed and first successful observations. Monitoring gaps are marked. Retiring a service records no recovery.

## How to demonstrate it

Start with an empty local workspace. Create a project and a production environment. Register a service. Record a queued release and progress it to running and success. Refresh a nested page and show the history. If an approved target exists, run a manual check and inspect the timestamp and coverage. Otherwise show the unconfigured state and explain the isolated TLS test. Show the integration status and its last verification time. Sign out and revisit a protected route.

## Engineering tradeoffs to discuss

- The single-process design keeps scheduling and locking easy to trace. Multiple replicas would need shared scheduling ownership, distributed rate limiting and stronger coordination of writes.
- Separate health and incident updates can be interrupted between writes on standalone MongoDB. A production system with stricter auditing requirements could use transactions or a reconciliation job.
- A target allowlist trades self-service onboarding for control of outbound destinations. DNS address checks, socket pinning and disabled redirects reduce exposure to server-side request forgery.
- JWT sessions still require a database check because immediate logout revocation is more important here than stateless validation.
- The provider page verifies connectivity with a read-only request. Synchronization, automated release execution and remote resource changes remain outside the approved phase.

## Debugging examples from implementation

- **Durability.** A local restart test exposed acknowledged data loss after rapid Windows shutdown. Persistent mode waits for a journaled write before returning success. The test stops MongoDB, reopens the same isolated directory and looks up the project by ID.
- **Monitoring concurrency.** A manual check could occupy one of three slots and cause a scheduled worker to discard queued services. Workers now wait for a free slot. A regression test keeps one request open, checks five more services, and asserts both the concurrency bound and all six stored observations.
- **Safe edits.** A form opened before the target list arrived could default to Off. The UI preserves the assigned value while loading and omits unchanged settings from PATCH. Tests cover pending, failed, removed and available targets.
- **Production assets.** Vite's environment loader picked up the server's development mode while resolving the proxy port. The build now skips that loader. The production test reads every emitted JavaScript chunk and rejects development JSX or a local checkout path.

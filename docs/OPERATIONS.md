# Running and deploying DeployDesk

## Choose a database

For a personal workspace on a trusted development machine, run `npm run local`. This starts one loopback-only web server and a managed local mongod with journaled writes. The build and database binary are regenerated or cached as needed. The data lives under the ignored `.local/mongodb`. Stop the process before copying this directory. The local database has no access control beyond the machine boundary. Do not store sensitive production data on a shared computer.

For development with a dedicated server or Atlas, see the [README setup](../README.md#connect-development-to-atlas). The normal API refuses to start if MongoDB setup or unique index creation fails. Use a database account scoped to the application database, with permission to create application indexes. Restrict network access to the server. Use separate databases for development and production. The automated tests, demo and local modes never select the Atlas URI.

## Configuration

Use `server/.env.example` for names. Keep values in an ignored local server file or inject them through a secret manager. Do not expose server secrets through Vite, source control, logs or screenshots.

| Name | Usage |
| --- | --- |
| MONGODB_URI | Required for dev and normal start. Include the database name |
| JWT_SECRET | Independent random signing secret of at least 32 characters. Changing it signs out existing users |
| INTEGRATION_KEY | Independent random 32 bytes encoded as 64 hex characters. Absent means connection storage is disabled |
| CLIENT_ORIGIN | Exact browser origin without trailing slash. Use the Vite origin in dev and the public HTTPS origin in production |
| PORT | Express port, default 5000 |
| NODE_ENV | Use production for secure cookies and HTTPS headers |
| TRUST_LOOPBACK_PROXY | Default false. Set true only for a trusted same-host reverse proxy. This binds the production API to 127.0.0.1 |
| MONITOR_TARGETS | Optional JSON array of server-approved targets. An empty list disables scheduled checks |

Local and demo modes always use http://127.0.0.1:5000. Demo generates temporary keys, uses no external monitor targets, and loses all data at exit. Persistent local mode keeps accounts and projects even without a configured JWT secret. In that case it generates a new signing key on each start, requiring sign-in after a restart. Without an integration key, saved connection management is limited to listing and disconnecting.

Use a password manager or platform secret generator for production keys. Preserve the encryption key independently of the database. Changing or losing it makes existing ciphertext unreadable. Disconnect and reconnect with newly issued credentials if a key must change. Revoke compromised tokens at the provider.

## Enable a service health check

1. Use persistent local mode or the configured server. Sign in and open Integrations. Copy the account ID from HTTP monitoring.
2. Approve only an endpoint you control or have permission to monitor. Supply the account ID and a unique stable target ID in the server configuration. Replace the placeholders below before use. The endpoint must be public HTTPS on the default port. It must not need credentials, query parameters or redirects.

```dotenv
MONITOR_TARGETS='[{"owner":"<account ID>","id":"web-production","label":"Production web","url":"https://<approved hostname>/health","expected":[200]}]'
```

3. Restart the server. In Projects, open the environment and edit or add a service. Select the approved target and save. Monitoring starts on the next scheduled cycle. Use Check now for the first observation.
4. Confirm the timestamp and response in Monitoring. Ensure fresh measurements appear every five minutes while the backend is running. A slow or unavailable endpoint may produce real outage records.

Without expected, all 2xx responses count as available. Checks measure elapsed time to the response headers. More than 1,000 ms counts as degraded. The timeout is five seconds. Redirects count as failed responses and are never followed. The backend validates all resolved addresses and pins one approved IP while preserving TLS hostname validation. Blocked destinations do not generate a downtime observation. Apply network-level egress restrictions as a second control. See the [OWASP SSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).

Do not reuse target IDs for different systems. Disable an existing service before removing its target from configuration. Removing a target without first disabling the service stops checks but does not imply recovery. Closing a service retires its open incident. The process limits checks to three simultaneous requests. Timers and cooldowns are local to one server. High load, shutdown or downtime can leave gaps.

## Provider access

The Integrations page performs explicit read-only verification, replacement, revalidation and local deletion. It shows the result and time of the last check. An expired or revoked token may still display its last successful state until Verify is used. No background provider synchronization, webhook ingestion, remote provisioning, automatic deployment or rollback is enabled.

Use a dedicated token with only the permissions necessary for the selected check.

| Provider | Connection check |
| --- | --- |
| [Vercel](https://vercel.com/docs/sign-in-with-vercel/tokens) | Read the authenticated user through GET /v2/user |
| [Supabase](https://supabase.com/docs/reference/api/v1-list-all-organizations) | Management token with organization read access, GET /v1/organizations |
| [Redis via Upstash](https://upstash.com/docs/redis/features/restapi) | Upstash REST hostname and token with PING permission. Requires a PONG result. Native Redis connection strings are unsupported |
| [GitHub](https://docs.github.com/en/rest/users/users#get-the-authenticated-user) | GET /user with an account token |
| [Render](https://api-docs.render.com/reference/list-services) | GET /v1/services with a limit of one to verify service list access |

Store tokens only through the Integrations dialog on a trusted machine over HTTPS or local loopback. The server encrypts verified tokens with AES-256-GCM using a fresh nonce. The authenticated context binds the record to its owner, provider and host. The list API does not serialize the ciphertext. Provider response bodies are discarded after verification. See the [OWASP storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html).

## Production checklist

1. Provision one continuously running Node 24.16 server or compatible Node 24 release. Provision the database and backups. This release assumes one application process for scheduling, write coordination and rate limits.
2. In a clean build workspace run `npm ci`, `npm test`, `npm run test:production`. Development dependencies are required during the build. The deployable files include root and workspace manifests, the lockfile, server source and the built client/dist assets.
3. Install runtime dependencies with `npm ci --omit=dev` on the deployment platform and preserve the client build. Native Argon2 binaries must match the runtime OS. Keep all local databases, caches, environment files and tests out of the deployment artifact.
4. Set production environment values. Use a TLS-terminating proxy. With TRUST_LOOPBACK_PROXY=true, proxy requests from the same host to 127.0.0.1 and overwrite client-supplied forwarded headers with trusted values. With the default false the production process listens on all interfaces. Restrict ingress to the trusted proxy and account for the proxy IP sharing the authentication rate limit. Do not expose the plain HTTP backend publicly.
5. Run `npm run db:check` and `npm start`. Use HTTPS at CLIENT_ORIGIN for the UI and API. Check a direct nested project URL, sign-in, logout, session rejection, ownership, application logs and one authorized monitoring target. Test real integrations with approved accounts before declaring them operational.
6. Monitor CPU, memory, free database space, repeated scheduling warnings and observation freshness. Each continuously monitored service generates roughly 8,640 scheduled observations per 30 days. TTL cleanup runs asynchronously. Open incidents keep their opening observation until resolution or retirement.
7. Back up data and encryption keys separately before rollout. To roll back, stop the new process, restore the previous compatible build and configuration and verify authentication. Retain backups for any required data restoration. Do not run two schedulers against one database.

## Pre-submission check

Run `npm test`, `npm run test:production`, `npm run test:persistence`, `npm run test:tls` and `npm run test:browser` from the root. Run the two build-based checks sequentially because each replaces `client/dist`. Use development dependencies during verification. Run `npm audit` and review the results separately. The [verification record](VERIFICATION.md) lists the prerequisites and coverage. These tests make no cloud deployment or external account changes.

Use `git diff --cached --name-only` to inspect the exact submission. Only the blank server environment template belongs in Git. Keep local keys, editor session exports, databases, caches, test logs and build output private. Review screenshots independently. The [Frigga checklist](FRIGGA.md) describes how to separate verified tool usage from proposed activities and publish only after approval.

# DeployDesk HTTP contract

Base path is `/api/v1`. The React client uses same-origin cookies. The server derives ownership from the verified session. For writes, send an exact matching Origin and JSON for POST or PATCH. DELETE needs no body. Max JSON size is 12 KiB. All protected records use MongoDB ObjectId strings. Timestamps are ISO 8601 in JSON.

## Sessions

| Method and resource | Request and response |
| --- | --- |
| POST /auth/register | Name, email and password in fields `name`, `email`, `password`. Returns 201 with `user` and a session cookie |
| POST /auth/login | `email` and `password`. Returns 200 with `user` and a session cookie |
| GET /auth/me | Returns 200 with `user` or 401 |
| POST /auth/logout | Send `{}`. Revokes this session and clears the cookie. Returns 204 |

Only `id`, `name` and `email` appear on the public user object. Registration and login share 20 attempts per IP per 15 minutes. See the [authentication contract](../README.md#authentication-contract) for password requirements and cookie attributes. All other resources require a verified session. Cross-account requests for a specific record return 404.

## Projects

| Method and resource | Input and result |
| --- | --- |
| GET /dashboard | Owner totals, project health counts, monitored service count, latest observations, recent releases, 24-hour failures and availability, active incident count |
| GET /projects | Optional search, page and limit. Returns projects with health and service coverage |
| POST /projects | Required name of 2–80 characters. Optional description up to 500 characters, framework and repositoryUrl. Returns 201 with project |
| GET /projects/:id | Project with environments, services, health and latest observations |
| PATCH /projects/:id | Subset of editable creation fields |
| DELETE /projects/:id | Marks deleting, removes releases, checks and incidents, then removes project. Returns 204 |
| GET /projects/:id/targets | Approved target IDs and labels for this owner. No endpoint URLs or credentials |

For each environment or service collection below, POST creates a member. PATCH and DELETE append the member ID. Creation and update return the containing project. Removal returns 204.

- `/projects/:id/environments` accepts name, type, optional branch and url. Types are development, staging, production and custom.
- `/projects/:id/environments/:envId/services` accepts name, type, optional monitoringEnabled and monitorTargetId. Types are frontend, backend, database, cache and other. Enabling a check requires an authorized target. Disable with monitoringEnabled false. Create a new service for a different target so unrelated time series stay separate.

Names are unique within the parent ignoring case. Environment and service names accept 1–80 characters. A project holds up to 10 environments and an environment holds up to 10 services. Deleting environments and services retains historical labels and retires affected unresolved incidents. Deleting the project removes all associated observations and releases. URLs accept HTTPS links with a domain name and no credentials, query, fragment or custom port. Display links never authorize probes.

For example, send `{"name":"Billing","framework":"React"}` to `POST /api/v1/projects`. Use the returned `project._id` in `POST /api/v1/projects/:id/environments` with `{"name":"Production","type":"production","branch":"main"}`. Use the new environment's `_id` in the services path. A minimal service body is `{"name":"API","type":"backend"}`. A PATCH that omits monitoring fields preserves the current assignment.

## Deployments

| Method and resource | Input and result |
| --- | --- |
| GET /deployments | Owner-wide deployment list. Filter by status, environmentId and optional range=24h for completed releases |
| GET /projects/:id/deployments | Same filters within the owned project |
| POST /projects/:id/deployments | Required environmentId. Optional version, branch, commitHash, deploymentUrl, status, startedAt, finishedAt. Returns 201 with deployment |
| GET /deployments/:id | Individual release with status history |
| PATCH /deployments/:id/status | Only status. Queued → running or cancelled. Running → success, failed or cancelled |

The server assigns the manual source. Do not send a provider identity, owner or generated history. A supplied commit identifier must be 7–64 hexadecimal characters. The default status is queued. Allowed values are queued, running, success, failed and cancelled. Initial status can be a historical terminal result. Times accept a valid calendar date (`YYYY-MM-DD` in UTC) or an ISO timestamp with a UTC marker or numeric offset. Future times, a start while queued, a finish while nonterminal and a finish before the start return 400. Blank time fields behave like omitted values. Stored event times describe when the user recorded each transition.

## Monitoring

| Method and resource | Result |
| --- | --- |
| GET /monitoring | All owned projects with environment and service health |
| GET /projects/:id/health | Same structure for one project |
| POST /projects/:id/health/check | JSON containing only serviceId. Returns the recorded observation |
| GET /projects/:id/analytics | Optional range of 24h, 7d or 30d and optional serviceId. Includes availability, latency, bucket coverage, recent recoveries and all-time project release success counts |
| GET /incidents | Owner history. Optional projectId and status of open, resolved or retired |
| GET /projects/:id/incidents | Project history with optional status |
| GET /incidents/:id | Opening health observation and embedded incident metadata |

Monitoring uses the service's configured target. The request for a manual check accepts only `{"serviceId":"<service ObjectId>"}`. A completed HTTP failure is a recorded check. An unavailable or blocked target returns 409 without inserting an outage. Availability and latency are null when there are no applicable samples. The analytics range applies to observations. Release counts and recent recoveries have their own historical scope.

## Integrations

| Method and resource | Result |
| --- | --- |
| GET /integrations | Five provider statuses, last verification dates, approved target count and whether credential storage is configured |
| POST /integrations/:provider | Verify and save or replace token. Redis also requires host. Returns 204 only after a successful check |
| POST /integrations/:provider/verify | Send an empty JSON object. Updates the stored connection status. Read GET /integrations after the 204 response |
| DELETE /integrations/:provider | Remove locally stored credential, 204. Provider access itself is unchanged |

Provider keys are vercel, supabase, redis, github and render. Credentials are accepted only through the request body. Never place them in URLs, examples, issue reports or logs.

## Errors and pagination

Paginated project, incident and deployment endpoints return items, total, page and limit. Page starts at 1 and the default limit is 12. The maximum limit is 50. Standard errors contain a message. Status codes include 400 invalid input, 401 expired or missing session, 403 rejected origin, 404 missing or inaccessible record, 409 conflict, 413 oversized JSON, 415 unsupported media, 422 provider verification failure, 429 rate limit and 503 missing integration key.

Protected requests share a per-user limit of 180 per minute. Provider verification allows 10 attempts per user per minute. Manual checks have a 60-second per-service cooldown. These counters are process-local.

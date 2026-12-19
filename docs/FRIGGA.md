# DeployDesk · Frigga Cloud Labs assessment

## Five Code0 reviews

The DeployDesk Code0 conversation contains five read-only review requests. This record follows their order and pairs each request with findings checked against the local source during submission preparation on 19 December 2026. The links let an evaluator reproduce the checks. Test execution is recorded separately.

| Review request | What Code0 found | How to check the finding |
| --- | --- | --- |
| 1. Trace the existing MERN architecture | React calls the same-origin API through Fetch. Express serves the built client and starts the monitor after MongoDB initialization. The scheduler runs in the API process, so a stopped server leaves gaps. | Follow [the request helper](../client/src/api.js), [startup](../server/src/index.js) and [the monitor](../server/src/services/monitoring.js). The [production check](../server/scripts/production-check.mjs) exercises deep links and the protected dashboard. |
| 2. Review backend security and APIs | Logout removes the current session ID from MongoDB. Another session for the same account stays valid. Duplicate registration returns an explicit 409 response. Rate limits apply per process. | Compare [session handling](../server/src/auth.js) with the [auth tests](../server/test/auth.test.js). The independent-session test expects 401 for the revoked cookie and 200 for the other session. |
| 3. Review MongoDB architecture and data integrity | Projects embed environments and services. The opening failed observation carries the incident. A partial unique index limits open incidents per service. Saving another observation and updating the incident are separate writes. | Inspect [Project](../server/src/models/Project.js), [HealthCheck](../server/src/models/HealthCheck.js) and [incident updates](../server/src/services/incidents.js). The [workspace suite](../server/test/workspace.test.js) checks two failures, one incident, recovery and cleanup after interrupted project deletion. |
| 4. Review the React implementation | The interface preserves the assigned monitoring target during unrelated edits. A failed background refresh could still interrupt an edit. This risk has no dedicated regression test. | Compare [environment editing](../client/src/Environments.jsx) and [refresh behavior](../client/src/ui.jsx) with the [React tests](../client/src/Workspace.test.jsx). Four target-list cases check the PATCH body. They do not establish that a form survives a failed background refresh. |
| 5. Review automated testing and QA | The six test files cover both client and server. One dashboard assertion depends on a project created for the second user in an earlier test, which makes isolated runs unreliable. | Compare [workspace setup and assertions](../server/test/workspace.test.js) at lines 62–75 and 161–168. The [verification record](VERIFICATION.md) separates unit and integration counts from browser, persistence, TLS and production checks. |

## Submission verification

A separate local run on 19 December returned 104 passing backend tests and 57 passing frontend tests with `npm test`. The production build and 16 route checks passed with `npm run test:production`. The restart test found the saved project after reopening temporary MongoDB storage. These checks used isolated data. They do not establish live provider access or a hosted deployment.

The [nine screenshots](../README.md#screenshots) show the product with disposable fixtures. The original review requests are in the private Code0 conversation. The repository contains this source-backed summary only.

## Public release checklist

- [x] Review the staged paths and ZIP for private configuration, local databases, caches, test logs, dependency folders and raw conversation exports.
- [ ] Check the commit author and public-safe author email. Confirm the GitHub account, repository name and public visibility before publishing.
- [ ] Obtain explicit approval before creating a remote, making the repository public or pushing.
- [ ] Open the published repository signed out. Check the commit, setup instructions, [API](API.md), [operations guide](OPERATIONS.md), [interview notes](INTERVIEW.md), evidence links and all nine images.
- [ ] Reply to the original assessment email with the verified repository URL and any requested attachments. Keep the submission receipt. The stated deadline is 20 December 2026 at 11:45 AM IST.

# DEV-Book API

## Local setup

Use Node.js 24 and a running MongoDB instance. Copy `.env.example` to `.env` and set the values for your local environment.

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port. Defaults to `3030`. |
| `MONGO_DB_CONNECTION_STRING` | MongoDB URI, including the development database name. |
| `JWT_SECRET` | Private signing secret for login tokens. |
| `GCS_BUCKET` | Dedicated bucket for book covers. |
| `GCS_COVER_WRITES_ENABLED` | Production uploads and cover replacements require the exact value `true`. Leave disabled during rollout checks. Existing managed covers can still be read. |
| `GOOGLE_APPLICATION_CREDENTIALS` | Path to a credentials file when using that form of Google Application Default Credentials. |

### Private cover storage on Render

- Keep Uniform bucket-level access and Public access prevention enabled. Set `GCS_BUCKET` to the private bucket name. The API uses Google Application Default Credentials.
- With [Render Managed OIDC](https://render.com/docs/oidc), restrict Google Workload Identity Federation to the backend service's exact subject. Set `GCP_WORKLOAD_IDENTITY_PROVIDER` to the provider resource name and set `GCP_SERVICE_ACCOUNT_EMAIL` only if impersonating a service account. Render supplies `GOOGLE_APPLICATION_CREDENTIALS`.
- If Managed OIDC is unavailable, use a dedicated service account and a Render Secret File. Set `GOOGLE_APPLICATION_CREDENTIALS` to that file's mounted path (for example `/etc/secrets/gcs-key.json`). Keep keys out of Git and logs, and rotate or revoke them through your credential-management process.
- Grant only `storage.objects.create`, `storage.objects.get`, and `storage.objects.delete` on the cover bucket. The proxy uses no object listing, public ACLs, or URL signing.
- For managed objects the API returns `managedCover: true` and `image: null`, while retaining the stored `image` reference in MongoDB. `GET /book/:id/cover` serves approved covers publicly and checks ownership or admin access for other statuses. Responses use `Cache-Control: no-store`. Local and external cover URLs remain unchanged.
- In the Render frontend CSP, add `blob:` to `img-src` for authenticated previews. Keep the Backend origin allowed by `connect-src` and `img-src`. Verify public and authenticated previews in Report-Only before enforcing the updated policy.

#### Cover protection and operational limits

- Each Backend instance allows 240 cover requests per source IP per fixed minute and 32 concurrent cover handlers across all sources. The counter retains at most 4,096 sources per window. Requests above the limit receive `429`, or `503` at saturation, with `Retry-After` and no queue. Streams time out after 15 seconds. The burst allowance accommodates parallel requests and repeat Catalog visits, while the instance cap bounds open work. Login and upload limits are independent.
- The source is Express `req.ip` with the existing trust configuration. If Render exposes a shared proxy IP, users will share that quota. Measure bursts, concurrent reads, `429`/`503` responses and client IP behavior on Render before enabling uploads. Counters are per instance and fixed windows permit bursts around a boundary.
- A new object uses a random name and a create-only generation precondition. Cleanup checks for remaining MongoDB references before deletion. This check is not atomic across MongoDB and GCS. An out-of-band writer can create a reference between the check and deletion. Keep object references application-managed and coordinate any later data imports or restores. On an uncertain database check, the object is retained for later reconciliation. Keep bucket credentials out of the frontend and Git.

#### Coordinated release and rollback

1. Confirm backup and rollback artifacts, prepare Render Frontend CSP with `blob:` in `img-src`, and prepare Backend ADC and private bucket settings. Keep `GCS_COVER_WRITES_ENABLED=false` on the new Backend. Keep the legacy deployment's bucket settings separate.
2. Roll out the new Frontend first in a coordinated window. Its public Catalog and Details still render legacy `image` URLs. The live `f862e95` Backend has no `/book/mine` or `/book/mine/:id`, so My Submissions and Edit require the new Backend. Minimize the mixed-version window and pause editorial work until both are live.
3. Roll out the new Backend with uploads closed. Verify `/ready`, CORS and CSP, login, legacy covers and managed cover access in an authorized isolated environment. Verify that the production upload gate is closed. Retain the compatible release and its configuration as a rollback target. Enable uploads only after both deployed versions and the isolated GCS checks are accepted.
4. Before the first private upload, both artifacts can be rolled back to the previous compatible pair with the legacy bucket configuration. After it, disable new cover uploads on incident and roll back only to a compatible proxy pair with the same private bucket and ADC. If that artifact is unavailable, fix forward with uploads disabled. Keep MongoDB references and GCS objects in place. Application rollback does not restore deleted data or objects. Use the separate MongoDB and GCS recovery procedures if data recovery is needed.

Run `npm ci` followed by `npm start`. Tests run with `npm test` and use test versions of database and object storage calls.

## Routes

Authenticated requests send the token through `X-Authorization`.

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /user/register` | Guest | Create an account. |
| `POST /user/login` | Guest | Sign in and receive a token. |
| `GET /book` | Public | List approved books. |
| `GET /book/:id` | Public | Read one approved book. |
| `GET /book/mine` | Signed in | List the caller’s submissions and their statuses. |
| `GET /book/mine/:id` | Owner | Load a submission for editing in any review state. |
| `POST /book/add` | Signed in | Create a pending submission. |
| `PUT /book/:id` | Owner | Edit a submission and return it to pending review. |
| `DELETE /book/:id` | Owner | Remove a submission and attempt to delete its managed cover. |
| `GET /book/admin/pending` | Admin | List submissions awaiting review. |
| `PATCH /book/admin/:id/approve` | Admin | Publish a pending submission. |
| `PATCH /book/admin/:id/reject` | Admin | Reject a pending submission. |

The create and edit forms send `multipart/form-data` with `title`, `url`, `additionalInfo` and `image`. Covers are required when creating a submission, optional when editing, and limited to 2 MB in JPEG, PNG or WebP format.

## Runtime and deployment

- Set `CORS_ORIGINS` to the exact comma-separated HTTPS frontend origins in production. Local development defaults to the Vite origins on port 5173. An origin has no trailing slash.
- Leave `TRUSTED_PROXY_CIDRS` empty until the reverse proxy ranges are verified. With an empty setting the application rate-limits by the socket peer. Verify independent client IPs before exposing authentication or uploads through a proxy.
- Use Node.js 24, `npm ci` with optional platform packages enabled, and `npm start`. New covers must be single-image JPEG, PNG or WebP, up to 2 MiB, 4096 pixels per side and 8 megapixels.
- Startup validates required configuration and creates an expiry index on the `rate_limits` collection. The startup identity needs permission to create the index. The runtime identity needs access to the collection. A production signing secret must be at least 32 bytes. Plan any existing secret rotation explicitly.
- Use `GET /health` for process liveness and `GET /ready` for a bounded MongoDB readiness check. During counter store outages protected write and account endpoints return 503.
- Vercel uses `dev-book/client` as the root. Its CSP connect source and build-time `VITE_API_URL` must refer to the same API origin.

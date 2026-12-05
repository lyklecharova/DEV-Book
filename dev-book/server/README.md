# DEV-Book API

## Local setup

Use Node.js 24 and a running MongoDB instance. Copy `.env.example` to `.env` and set the values for your local environment.

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP port. Defaults to `3030`. |
| `MONGO_DB_CONNECTION_STRING` | MongoDB URI, including the development database name. |
| `JWT_SECRET` | Private signing secret for login tokens. |
| `GCS_BUCKET` | Dedicated bucket for book covers. |
| `GOOGLE_APPLICATION_CREDENTIALS` | Path to a credentials file when using that form of Google Application Default Credentials. |

The server identity needs permission to create and delete cover objects. The catalog references those covers by direct URL, so visitors need read access to the cover objects. Keep credentials out of the frontend and out of Git.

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

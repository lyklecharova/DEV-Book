# DEV-Book

DEV-Book is a moderated catalog of programming books and learning resources. Readers can browse approved resources, contributors can submit and track their own entries, and moderators review what goes public.

[Live demo](https://dev-book-client-sqdd.onrender.com) · The live site shows the currently deployed version.

**Stack** · React, Vite and CSS Modules · Node.js and Express · MongoDB and Mongoose · Google Cloud Storage

## Walk through the app

1. **Submit and track.** Sign in and suggest a resource with a cover, a link and a description. **My submissions** shows whether each entry is awaiting review, approved or rejected. Authors can edit their entries and send them back for review.
2. **Review.** An administrator opens the pending queue, checks the description and resource link, then approves or rejects the entry.
3. **Browse.** The public catalog displays approved entries. Visitors can open a resource without signing in.

### My submissions

![Light theme showing a user's pending, approved and rejected submissions](docs/screenshots/my-submissions.webp)

### Moderation

![Admin queue showing two pending resources with cover images, descriptions and review actions](docs/screenshots/moderation.webp)

### Public catalog

![Dark theme showing approved programming resources and links to their details](docs/screenshots/catalog.webp)

Screenshots use sample data.

## Run locally

Install Node.js 24, npm and MongoDB. Use a dedicated Google Cloud Storage bucket for local development if you want to try cover uploads.

1. In `dev-book/server`, copy `.env.example` to `.env`. Set a private `JWT_SECRET`, a MongoDB connection string, and your development bucket and Google credentials. Keep the credentials file outside the repository. The cover URLs must be readable by site visitors. See the [server setup notes](dev-book/server/README.md).
2. Install and start the server.

   ```sh
   cd dev-book/server
   npm ci
   npm start
   ```

3. In a second terminal, start the client.

   ```sh
   cd dev-book/client
   npm ci
   npm run dev
   ```

Open [the local app](http://localhost:5173). The client uses port 3030 for the API by default. To use a different API, set `VITE_API_URL` for the client.

To try moderation, register a second account and give that account the `admin` role **in your development database only**. For example, connect `mongosh` to the database in your local server configuration and run:

```js
db.users.updateOne({ email: "moderator@example.com" }, { $set: { role: "admin" } })
```

Sign out and sign back in as the moderator so the client picks up the new role.

## Engineering decisions

- The API checks ownership and administrator permissions. Public book responses use an explicit field list that excludes the submitter’s email.
- A new or edited submission returns to the review queue. Editing without a new file keeps the current cover. When a database write fails after uploading a replacement, the API attempts to clean up the unused file.
- The interface supports light and dark themes, touch-friendly navigation and reduced-motion preferences.

## Checks

Run `npm run lint` and `npm run build` in `dev-book/client`, and `npm test` in `dev-book/server`. The API tests exercise the real HTTP routes and authorization middleware with test implementations of MongoDB and Google Cloud Storage. GitHub Actions runs the same checks on pull requests and pushes to `main`.

## Author & Contributors

- **[Lilyana Klecharova](https://github.com/lyklecharova)** — Creator, lead developer and maintainer of DEV-Book.
- **[Anton Almishev](https://github.com/Almishev)** — Contributed the initial Google Cloud Storage cover-upload integration in [PR #5](https://github.com/lyklecharova/DEV-Book/pull/5).

[MIT License](LICENSE)

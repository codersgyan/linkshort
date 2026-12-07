# Link expiry

## Goal
LinkShort users sometimes share links that should work only for a limited time (promotions, temporary documents, events). A user can optionally set an expiry date and time when creating a short link, and later change or remove it. After expiry the link no longer redirects; the service responds 410 Gone so visitors know the link existed but is no longer available.

## Out of scope
- Authentication, authorization or link ownership (see Constraints).
- Persistence: links stay in memory and are lost on restart.
- A `GET /links/:code` metadata endpoint or any server-side list of links.
- Purging expired links, cleanup jobs, or reusing expired codes.
- Reviving an expired link, or changing a link's destination URL.
- Any change to links without an expiry (301 redirect, `{code}` response), to unknown codes (404 JSON), or to the Copy and Open buttons.
- Live countdowns or automatic "Expired" status in the UI; keeping the recent-links list across reloads.
- A timezone picker (the browser's timezone is used).
- Client-side enforcement of the expiry window (the server is the source of truth).
- New dependencies (date libraries, frontend test framework) and changes to existing tests.

## Definitions
- **now**: the server's current time, from the clock in R15.
- **Valid expiresAt**: a string `YYYY-MM-DDTHH:mm[:ss[.sss]]` followed by `Z` or `±HH:mm` that denotes a real calendar date and time (no Feb 30, hour ≥ 24 or minute ≥ 60). Precision is milliseconds.
- **Expiry window**: `now + 1 minute ≤ expiresAt ≤ now + 365 × 24 hours`, both ends inclusive.
- **Expired**: `now ≥ expiresAt`.
- **Expiry error**: `400 {"error": "Provide a valid \"expiresAt\": an ISO 8601 date-time with a timezone offset, between 1 minute and 365 days from now."}`
- **Expired error**: `{"error": "Short link has expired."}`
- **Rejected body**: a body sent as `application/json` that the JSON parser does not accept: malformed JSON, a top-level value other than an object or array (e.g. `null`, `"x"`), or a body over the parser's size limit.

## Requirements (EARS)

### Create (POST /links)
- R1: When POST /links has a valid `url` and `expiresAt` is absent or `null`, the API shall create a link without expiry and respond `201 {code}` with no `expiresAt` field.
- R2: When POST /links has a valid `url` and a valid `expiresAt` within the expiry window, the API shall create the link with that expiry and respond `201 {code, expiresAt}`, where `expiresAt` is the same instant as UTC ISO 8601 with milliseconds (e.g. `2026-06-02T00:00:00.000Z`).
- R3: If `expiresAt` is present, not `null`, and either not a valid expiresAt or outside the expiry window, then the API shall respond with the expiry error and create no link.
- R21: If both `url` and `expiresAt` are invalid, then the API shall respond with the existing `url` error (URL validated first), so the error for a bad URL is unchanged.

### Resolve (GET /:code)
- R4: When GET /:code matches a link whose expiry has not passed, the API shall redirect with `302` to the original URL with `Cache-Control: no-store`.
- R5: When GET /:code matches an expired link, the API shall respond `410` and shall not redirect.
- R6: Where the client prefers `text/html` over `application/json`, the 410 response shall be an HTML page saying the link has expired, with a link to `/`, revealing neither the original URL nor the expiry time; otherwise it shall be the expired error as JSON.
- R7: While a link is expired, the API shall keep responding `410` for its code.

### Update (PATCH /links/:code)
- R8: When PATCH /links/:code targets an existing, non-expired link with a valid `expiresAt` within the expiry window, the API shall replace the expiry and respond `200 {code, expiresAt}` (UTC ISO as in R2).
- R9: When PATCH /links/:code targets an existing, non-expired link with `expiresAt: null`, the API shall remove the expiry and respond `200 {code}`.
- R10: If the PATCH body is not a rejected body (R23) and it has no `expiresAt` key, or `expiresAt` is invalid or outside the expiry window, then the API shall respond with the expiry error and leave the link unchanged.
- R11: If PATCH /links/:code, without a rejected body (R23), targets an unknown code, then the API shall respond `404 {"error": "Short link not found."}`.
- R12: If PATCH /links/:code, without a rejected body (R23), targets an expired link, then the API shall respond `410` with the expired error as JSON and leave the link unchanged.
- R13: The API shall ignore PATCH body fields other than `expiresAt`.
- R14: The API shall match PATCH codes exactly as received, including codes containing hyphens.
- R22: When a PATCH request has more than one problem, the API shall report only the first in this order: unknown code (404), expired link (410), invalid body (400). A rejected body (R23) comes before all of these.
- R23: If a PATCH request has a rejected body, then the API shall respond `{"error": "Invalid request."}` with the parser's 4xx status (`400`, or `413` when too large), without checking the code or its expiry, and leave the link unchanged.

### Clock
- R15: The API shall take the current time from an optional `now` function passed to `createApp`, defaulting to the system clock.

### Frontend
- R16: The creation form shall offer an expiry choice: Never (default), 1 hour, 1 day, 7 days, 30 days, Custom…; Custom… shall show a date-time input in the browser's local timezone.
- R17: When the form is submitted, the frontend shall send no `expiresAt` for Never; otherwise it shall send the chosen instant as ISO 8601 with offset (presets measured from the time of submit).
- R18: If creating a link fails with 400, then the frontend shall show the server's message in the existing form error area.
- R19: Each recent-link row shall show "Expires <date time>" in the browser's locale and timezone, or "No expiry"; the label does not change over time.
- R20: When the user clicks "Edit expiry" on a row, the frontend shall show the same expiry choice inline with Save and Cancel. Save sends PATCH (`null` for Never) and updates the row's label on success, or shows the server's message in that row on failure. Cancel sends nothing.

## Acceptance criteria (Given/When/Then)
API criteria use `now = () => T`, T = `2026-06-01T00:00:00.000Z`, unless stated otherwise. Frontend criteria (AC17–AC19) are verified manually.

- AC1 (R1): Given a fresh app, When POST `{url}` or `{url, expiresAt: null}`, Then 201 and the body has `code` and no `expiresAt` key.
- AC2 (R2): When POST with `expiresAt: "2026-06-02T05:30:00.123+05:30"`, Then 201 and `expiresAt` is `"2026-06-02T00:00:00.123Z"`.
- AC3 (R3): When POST with `expiresAt` set to any of `123`, `true`, `{}`, `""`, `"tomorrow"`, `"2026-06-02"`, `"2026-06-02T00:00:00"`, `"2026-06-02 00:00:00Z"`, `"2026-02-30T00:00:00Z"` or `"2026-06-02T25:00:00Z"`, Then the expiry error is returned and no link is created.
- AC4 (R2, R3): When POST with `expiresAt` equal to T, T + 59 999 ms or T + 365 days + 1 ms, Then the expiry error is returned; When T + 60 000 ms or T + 365 days, Then 201.
- AC5 (R4): Given a link expiring at T + 1h, When GET /:code at T + 1h − 1 ms, Then 302 to the original URL with `Cache-Control: no-store`.
- AC6 (R5, R6): Given the same link, When GET /:code at exactly T + 1h with no `Accept` header, Then 410 with the expired error as JSON and no `location` header.
- AC7 (R6): Given an expired link, When GET /:code with `Accept: text/html`, Then 410 HTML containing an "expired" message and a link to `/`, and not the original URL; When `Accept: application/json`, Then 410 JSON.
- AC8 (R7): Given an expired link, When GET /:code again 30 days later, Then still 410.
- AC9 (R8): Given a link without expiry, When PATCH `{expiresAt: "2026-06-03T00:00:00Z"}`, Then 200 `{code, expiresAt: "2026-06-03T00:00:00.000Z"}`, and GET /:code is 302 with `no-store`.
- AC10 (R9): Given a link expiring at T + 1h, When PATCH `{expiresAt: null}`, Then 200 `{code}` with no `expiresAt`, and GET /:code at T + 2h is 301.
- AC11 (R10): Given a link, When PATCH with `{}`, any AC3 value, or any value AC4 rejects, Then the expiry error is returned and the link's GET behavior is unchanged.
- AC12 (R11): When PATCH /links/zzzzzz `{expiresAt: null}`, Then 404.
- AC13 (R12): Given an expired link, When PATCH `{expiresAt: null}` or a valid future value, Then 410 with the expired error as JSON, and GET /:code is still 410.
- AC20 (R21): When POST `{url: "not a url", expiresAt: "tomorrow"}`, Then 400 with the existing URL error, not the expiry error.
- AC21 (R22): When PATCH /links/zzzzzz `{}`, Then 404. Given an expired link, When PATCH `{}`, Then 410.
- AC14 (R13): Given a link to URL A, When PATCH `{expiresAt: null, url: "https://example.org"}`, Then 200 and GET /:code still redirects to A.
- AC15 (R14): Given a seeded link `abc-123` expiring at T + 1h, When PATCH /links/abc-123 `{expiresAt: null}`, Then 200; When PATCH /links/abc123, Then 404.
- AC16 (R15): Given an app whose `now` returns T and later T + 1h, When GET a link expiring at T + 1h at each time, Then 302 and then 410. Given an app created without `now`, When POST with `expiresAt` 1 hour from the real current time, Then 201.
- AC17 (R16, R17, R19): Given the form, Then Never is preselected. When submitted with Never, Then the request has no `expiresAt` and the row shows "No expiry". When submitted with "1 day", Then `expiresAt` is about 24h ahead with an offset and the row shows "Expires …". When submitted with a Custom… local time, Then that time is sent with the browser's offset.
- AC18 (R18): Given Custom… set 30 seconds ahead, When submitted, Then the server's message appears in the form error area and no row is added.
- AC19 (R20): Given a row, When the user picks "7 days" in "Edit expiry" and saves, Then a PATCH is sent and the label updates. When the user saves Never, Then `expiresAt: null` is sent and the row shows "No expiry". When the user cancels, Then no request is sent. When the PATCH returns 400 or 410, Then the message shows in that row and the label is unchanged.

## Interfaces and files
- Existing (reuse; do not reimplement):
  - `apps/api/src/app.ts`: `createApp`, `isHttpUrl`, `{error}` JSON responses, error handler.
  - `apps/api/src/store.ts`: `LinkStore`, `createMemoryStore(seed)`, code generation with collision handling.
  - `apps/api/src/short-code.ts`: `generateCode` (unchanged).
  - `apps/api/tests/app.test.ts`: the `freshApp(seed?)` + Supertest pattern.
  - `apps/web/src/App.tsx`: form, `#form-error`, `links` state, `LinkEntry`, Copy/Open; `apps/web/src/styles.css`.
- New/changed:
  - `POST /links`: `{url, expiresAt?: string | null}` → `201 {code, expiresAt?}` | `400 {error}`.
  - `PATCH /links/:code`: `{expiresAt: string | null}` → `200 {code, expiresAt?}` | `400` | `404` | `410` | `413` (all errors are `{error}` JSON).
  - `GET /:code`: `301` (no expiry) | `302` + `no-store` (active expiry) | `410` (HTML or JSON) | `404`.
  - `createApp({ store, frontend?, now?: () => number })`.
  - `LinkStore` and its seed support links with an expiry; existing `Record<string, string>` seeds keep working.
  - Web `LinkEntry` gains an optional `expiresAt`.

## Constraints
- All CLAUDE.md TypeScript and architecture rules apply.
- No new runtime or dev dependencies.
- Existing tests are not modified and keep passing.
- Security: PATCH is unauthenticated, so anyone who knows a code can change its expiry. This is an accepted, documented limitation.
- A link with an active expiry is never served with a cacheable redirect.
- Known limitation: a link created without expiry is served with a cacheable 301. If an expiry is added later via PATCH, browsers that already cached that 301 keep redirecting after expiry. This is accepted, and links without expiry keep their 301.
- The 410 HTML page contains no user-supplied content.

## Verification
- Commands: `npm test`, `npm run typecheck`, `npm run build`.
- End-to-end: `npm run dev`, create a link with Custom… about 2 minutes ahead and see "Expires …" in its row; Open redirects to the original URL; after the time passes, Open shows the "link has expired" page (410) with a link home.

## Open questions
- None.

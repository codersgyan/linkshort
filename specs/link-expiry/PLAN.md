# Plan: link-expiry
Derived from: specs/link-expiry/SPEC.md

## Context
Users need short links that work only for a limited time. The approved spec adds an optional `expiresAt` on create (`POST /links`), a new `PATCH /links/:code` to change or remove it, `410 Gone` (HTML or JSON) for expired codes, a `302 + no-store` redirect for links that have an expiry, an injectable clock (`now`) in `createApp`, and frontend controls to set, show and edit expiry. Links without expiry keep their 301 and `{code}` response.

## Approach
The store keeps a record per code, `{ url, expiresAt?: number }` (epoch ms). It gains one new method, `setExpiry`. Seeds accept either the existing `code → url` strings or full records, so existing tests and `freshApp(seed)` keep working. All time logic lives in `app.ts`. A small, dependency-free `expiry.ts` module does strict string parsing (regex plus calendar range checks, then `Date.UTC` with the offset applied) and checks the expiry window against the injected `now()`. Routes use it in the order the spec requires: URL first on POST, then 404 → 410 → 400 on PATCH. `GET /:code` branches into four cases: 404, 410 (negotiated with `req.accepts(["application/json", "text/html"])`, so a request with no Accept header gets JSON), 302 with no-store, and 301. The frontend gets one reusable `ExpiryPicker` and a local-time-with-offset ISO formatter. It reuses the existing `fetch`/error pattern for create and for the new inline row editor.

## Changes
- `apps/api/src/expiry.ts` (new)
  - `parseExpiresAt(value: unknown): number | undefined` returns epoch ms for a valid expiresAt string and `undefined` for anything else. It uses the regex `^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{3}))?)?(Z|[+-]\d{2}:\d{2})$` and checks month 1–12, day 1–days-in-month (leap-aware), hour < 24, min < 60, sec < 60, offset hour < 24 and offset min < 60.
  - `inExpiryWindow(ms, now)`: `now + 60_000 ≤ ms ≤ now + 365 × 86_400_000`.
  - `isExpired(link, now)`: `link.expiresAt !== undefined && now >= link.expiresAt`.
  - Exported constants `EXPIRY_ERROR` and `EXPIRED_ERROR` (exact spec strings) and `EXPIRED_HTML`, a static page with no user content: an "This short link has expired" message and `<a href="/">`.
- `apps/api/src/store.ts`
  - Export `interface StoredLink { url: string; expiresAt?: number }`.
  - `LinkStore.create(url, expiresAt?)` keeps its existing code generation and collision loop.
  - `LinkStore.get(code)` now returns `StoredLink | undefined`.
  - New `LinkStore.setExpiry(code, expiresAt: number | null)`.
  - `createMemoryStore(seed: Record<string, string | StoredLink> = {})` normalises string values to `{ url }`.
- `apps/api/src/app.ts`
  - `AppOptions` gains `now?: () => number`, defaulting to `Date.now`.
  - The POST handler validates the URL first and keeps its error unchanged. It then reads `expiresAt`: `undefined` or `null` means no expiry; anything else must pass `parseExpiresAt` and `inExpiryWindow`, or the handler returns `400 EXPIRY_ERROR`. It responds `{code}` or `{code, expiresAt: new Date(ms).toISOString()}`.
  - New `app.patch("/links/:code")` in section 3, so it is registered before `GET /:code`. It checks, in order: unknown code → 404; expired → `410 EXPIRED_ERROR` JSON; body is not an object or has no own `expiresAt` key → 400; `null` → `setExpiry(code, null)` and `200 {code}`; invalid or out-of-window → 400; otherwise `setExpiry` and `200 {code, expiresAt}`. It reads only `expiresAt`.
  - `GET /:code`: unknown → 404 (unchanged); expired → 410 (HTML when `req.accepts([...])` picks `text/html`, otherwise JSON); has expiry → `Cache-Control: no-store` and `redirect(302)`; otherwise `redirect(301)` (unchanged).
  - `isHttpUrl` and the error handler are reused unchanged.
- `apps/api/tests/expiry.test.ts` (new; `app.test.ts` is untouched)
  - A `freshApp`-style helper: `appAt(clock: { t: number }, seed?)` → `createApp({ store: createMemoryStore(seed), now: () => clock.t })`, with `T = Date.parse("2026-06-01T00:00:00.000Z")`.
- `apps/web/src/App.tsx`
  - `LinkEntry` gains `expiresAt?: string`.
  - New `type ExpiryChoice = "never" | "1h" | "1d" | "7d" | "30d" | "custom"`.
  - Helpers: `toLocalIsoWithOffset(date)` formats `YYYY-MM-DDTHH:mm:ss.sss±HH:mm` from local fields and `getTimezoneOffset()`. `resolveExpiry(choice, custom)` returns `null` for Never, `now + preset` (computed at submit) for presets, and `new Date(customValue)` formatted with the offset for Custom (an empty or invalid custom value is sent as is so the server can reject it).
  - `ExpiryPicker`: a `<select>` with Never preselected, plus `<input type="datetime-local">` when Custom… is chosen.
  - The create form adds the picker and leaves `expiresAt` out of the body when the choice is Never. The existing error path already shows `data.error` in `#form-error`.
  - Each row shows "Expires {toLocaleString()}" or "No expiry", and gets an "Edit expiry" button that opens an inline picker with Save and Cancel. It uses per-row state (`editingCode`, edit choice, custom value, `rowError`). Save sends `PATCH /links/${encodeURIComponent(code)}`; on success it sets `entry.expiresAt = data.expiresAt` and closes the editor; on failure it shows `data.error` in that row. Cancel closes the editor without sending a request.
- `apps/web/src/styles.css`: new styles for `.expiry-select`, `.expiry-label`, `.expiry-editor` and `.row-error` (reusing the `.error` look), using the existing CSS variables.

## Data/API schemas, migrations, endpoint contracts
- Store record: `StoredLink { url: string; expiresAt?: number /* epoch ms */ }`. There is no migration because storage is in memory. Seed type: `Record<string, string | StoredLink>`.
- `createApp({ store?, frontend?, now?: () => number })`.
- `POST /links` `{url, expiresAt?: string | null}` → `201 {code}` | `201 {code, expiresAt: "<UTC ISO ms>"}` | `400 {error}` (URL error takes precedence).
- `PATCH /links/:code` `{expiresAt: string | null}` → `200 {code}` | `200 {code, expiresAt}` | `404 {"error":"Short link not found."}` | `410 {"error":"Short link has expired."}` | `400 {error: EXPIRY_ERROR}`.
- `GET /:code` → `301` (no expiry) | `302` + `Cache-Control: no-store` | `410` HTML/JSON | `404`.

## Risks
- **Strict parsing:** `Date.parse` is too lenient (it accepts `"2026-06-02"` and space separators, and rolls over Feb 30), so it is not used for validation. The AC3 and AC4 cases cover this.
- **Accept negotiation:** a missing Accept header must yield JSON (AC6). Listing `application/json` first in `req.accepts` guarantees that, and AC6 and AC7 cover it.
- **Store API change:** `get()` now returns a record, so every caller must change. `npm run typecheck` catches missed call sites, and the existing tests (unchanged) prove that string seeds and 301 behaviour still hold.
- **Route order:** PATCH must be in section 3. It is a different method, so it cannot collide with `GET /:code`, but keeping it with the other API routes follows CLAUDE.md.
- **Frontend timezone formatting:** this is verified manually (AC17–AC19) because the spec excludes a frontend test framework.

## Tasks
- [x] T1 (R15, R1 groundwork) Add `now?: () => number` to `AppOptions` (default `Date.now`). Extend `StoredLink`/`LinkStore`/`createMemoryStore` (records, `setExpiry`, mixed seeds), and update `GET /:code` and POST to the new `get()`/`create()` shapes with no behaviour change. Verify: `npm run typecheck && npm test` (existing suite green).
- [x] T2 (Definitions: valid expiresAt, window, R3, AC3, AC4) Create `expiry.ts` with `parseExpiresAt`, `inExpiryWindow`, `isExpired` and the error/HTML constants. Verify: `npm run typecheck`.
- [x] T3 (R1, R2, R3, R21; AC1, AC2, AC3, AC4, AC20) Add `expiresAt` handling to POST /links, with the URL checked first. Write tests in `expiry.test.ts`. Verify: `npm test -w apps/api -- -t "POST /links expiry"`.
- [ ] T4 (R4, R5, R6, R7; AC5, AC6, AC7, AC8) Add the 302 + no-store, 410 JSON and 410 HTML branches to `GET /:code`, with tests for the boundary at T+1h−1ms vs T+1h, the Accept variants, the missing `location` header, the HTML not containing the URL, and the 30-days-later case. Verify: `npm test -w apps/api -- -t "GET /:code expiry"`.
- [ ] T5 (R8, R9, R10, R11, R12, R13, R14, R22; AC9–AC15, AC21) Add the `PATCH /links/:code` route with the 404 → 410 → 400 order, and tests for replace, remove (then 301 at T+2h), `{}`, the AC3/AC4 values (unchanged GET), unknown code, expired link (still 410 afterwards), ignored `url`, hyphenated `abc-123` vs `abc123`, and the multi-problem order. Verify: `npm test -w apps/api -- -t "PATCH /links"`.
- [ ] T6 (R15; AC16) Add a clock test: a mutable clock moved from T to T+1h gives 302 then 410, and an app with no `now` accepts `expiresAt` set to real now + 1h. Verify: `npm test -w apps/api -- -t "clock"`.
- [ ] T7 (R16, R17; AC17) Add `ExpiryPicker`, `toLocalIsoWithOffset` and `resolveExpiry`, wire them into the create form (Never sends no `expiresAt`), and add styles. Verify: `npm run typecheck`, then manual check in `npm run dev` (DevTools Network shows the request body).
- [ ] T8 (R18; AC18) Confirm that a 400 from create shows the server message in `#form-error` and adds no row. Choose Custom… 30 s ahead. Verify: manual check in `npm run dev`.
- [ ] T9 (R19; AC17) Add the row label "Expires <toLocaleString>" or "No expiry", set once from `entry.expiresAt`. Verify: manual check in `npm run dev`.
- [ ] T10 (R20; AC19) Add the inline "Edit expiry" editor with Save (PATCH; `null` for Never; label update or row error) and Cancel (no request). Verify: `npm run typecheck`, then manual check: 7 days, Never, Cancel, and a forced 400 (Custom in the past) or 410 (an expired link).
- [ ] T11 (Constraints, Verification) Run the full check and the end-to-end flow from the spec: Custom… about 2 min ahead → "Expires …" → Open redirects → after expiry, Open shows the 410 page with a link home. Verify: `npm test && npm run typecheck && npm run build`, then the manual flow in `npm run dev`.

Constraints : (no new deps, existing tests untouched, no-store for active expiry, static 410 HTML) are enforced in T1, T4 and T11.

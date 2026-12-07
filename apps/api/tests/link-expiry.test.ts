import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { createMemoryStore } from "../src/store.ts";

// Acceptance tests for specs/link-expiry/SPEC.md (AC1–AC16, AC20, AC21).
// AC17–AC19 are frontend criteria, verified manually per the spec.

const LONG_URL = "https://example.com/products/laptops";

const T = Date.parse("2026-06-01T00:00:00.000Z");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const EXPIRY_ERROR =
  'Provide a valid "expiresAt": an ISO 8601 date-time with a timezone offset, between 1 minute and 365 days from now.';
const EXPIRED_ERROR = "Short link has expired.";
const NOT_FOUND_ERROR = "Short link not found.";

// Values AC3 requires to be rejected as malformed.
const MALFORMED_EXPIRES_AT: unknown[] = [
  123,
  true,
  {},
  "",
  "tomorrow",
  "2026-06-02",
  "2026-06-02T00:00:00",
  "2026-06-02 00:00:00Z",
  "2026-02-30T00:00:00Z",
  "2026-06-02T25:00:00Z",
];

/** ISO 8601 UTC string for T + offset milliseconds. */
function at(offsetMs: number): string {
  return new Date(T + offsetMs).toISOString();
}

// Well-formed values outside the expiry window (AC4 rejections).
const OUT_OF_WINDOW_EXPIRES_AT = [at(0), at(59_999), at(365 * DAY + 1)];

// `now` is a new createApp option (R15); the cast keeps the test file
// type-checking against the current createApp signature.
type AppOptions = Parameters<typeof createApp>[0];

/** App whose clock reads T until the test moves it via `clock.now`. */
function clockedApp(seed?: Record<string, string>) {
  const clock = { now: T };
  const app = createApp({
    store: createMemoryStore(seed),
    now: () => clock.now,
  } as AppOptions);
  return { app, clock };
}

type App = ReturnType<typeof createApp>;

async function createLink(app: App, body: Record<string, unknown>): Promise<string> {
  const res = await request(app).post("/links").send(body);
  expect(res.status, `creating link with ${JSON.stringify(body)}`).toBe(201);
  return res.body.code;
}

describe("link expiry: POST /links", () => {
  it("AC1: creates a link without expiry when expiresAt is absent or null", async () => {
    for (const body of [{ url: LONG_URL }, { url: LONG_URL, expiresAt: null }]) {
      const { app } = clockedApp();
      const res = await request(app).post("/links").send(body);

      expect(res.status, JSON.stringify(body)).toBe(201);
      expect(typeof res.body.code, JSON.stringify(body)).toBe("string");
      expect(res.body, JSON.stringify(body)).not.toHaveProperty("expiresAt");
    }
  });

  it("AC2: returns expiresAt normalised to UTC ISO 8601 with milliseconds", async () => {
    const { app } = clockedApp();
    const res = await request(app)
      .post("/links")
      .send({ url: LONG_URL, expiresAt: "2026-06-02T05:30:00.123+05:30" });

    expect(res.status).toBe(201);
    expect(typeof res.body.code).toBe("string");
    expect(res.body.expiresAt).toBe("2026-06-02T00:00:00.123Z");
  });

  it("AC3: rejects malformed expiresAt values with the expiry error and creates no link", async () => {
    for (const expiresAt of MALFORMED_EXPIRES_AT) {
      const label = `expiresAt=${JSON.stringify(expiresAt)}`;
      const { app } = clockedApp();
      const res = await request(app).post("/links").send({ url: LONG_URL, expiresAt });

      expect(res.status, label).toBe(400);
      expect(res.body, label).toEqual({ error: EXPIRY_ERROR });
      // No link created: no code is handed back.
      expect(res.body, label).not.toHaveProperty("code");
    }
  });

  it("AC4: enforces the inclusive expiry window [T + 1 min, T + 365 days]", async () => {
    for (const expiresAt of OUT_OF_WINDOW_EXPIRES_AT) {
      const { app } = clockedApp();
      const res = await request(app).post("/links").send({ url: LONG_URL, expiresAt });

      expect(res.status, `rejects ${expiresAt}`).toBe(400);
      expect(res.body, `rejects ${expiresAt}`).toEqual({ error: EXPIRY_ERROR });
    }

    for (const expiresAt of [at(MINUTE), at(365 * DAY)]) {
      const { app } = clockedApp();
      const res = await request(app).post("/links").send({ url: LONG_URL, expiresAt });

      expect(res.status, `accepts ${expiresAt}`).toBe(201);
      expect(res.body.expiresAt, `accepts ${expiresAt}`).toBe(expiresAt);
    }
  });

  it("AC20: reports the existing URL error when both url and expiresAt are invalid", async () => {
    const { app } = clockedApp();
    const urlOnly = await request(app).post("/links").send({ url: "not a url" });
    const both = await request(app)
      .post("/links")
      .send({ url: "not a url", expiresAt: "tomorrow" });

    expect(both.status).toBe(400);
    expect(both.body.error).toEqual(expect.any(String));
    expect(both.body.error).not.toBe(EXPIRY_ERROR);
    expect(both.body).toEqual(urlOnly.body);
  });
});

describe("link expiry: GET /:code", () => {
  it("AC5: redirects with 302 and no-store just before expiry", async () => {
    const { app, clock } = clockedApp();
    const code = await createLink(app, { url: LONG_URL, expiresAt: at(HOUR) });

    clock.now = T + HOUR - 1;
    const res = await request(app).get(`/${code}`);

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(LONG_URL);
    expect(res.headers["cache-control"]).toContain("no-store");
  });

  it("AC6: responds 410 JSON without redirecting at exactly the expiry time", async () => {
    const { app, clock } = clockedApp();
    const code = await createLink(app, { url: LONG_URL, expiresAt: at(HOUR) });

    clock.now = T + HOUR;
    const res = await request(app).get(`/${code}`);

    expect(res.status).toBe(410);
    expect(res.headers["content-type"]).toMatch(/application\/json/);
    expect(res.body).toEqual({ error: EXPIRED_ERROR });
    expect(res.headers.location).toBeUndefined();
  });

  it("AC7: serves an HTML 410 page to browsers and JSON to API clients", async () => {
    const { app, clock } = clockedApp();
    const expiresAt = at(HOUR);
    const code = await createLink(app, { url: LONG_URL, expiresAt });
    clock.now = T + 2 * HOUR;

    const html = await request(app).get(`/${code}`).set("Accept", "text/html");
    expect(html.status).toBe(410);
    expect(html.headers["content-type"]).toMatch(/text\/html/);
    expect(html.headers.location).toBeUndefined();
    expect(html.text).toMatch(/expired/i);
    expect(html.text).toMatch(/href=["']\/["']/);
    // Reveals neither the original URL nor the expiry time (R6).
    expect(html.text).not.toContain(LONG_URL);
    expect(html.text).not.toContain("example.com");
    expect(html.text).not.toContain(expiresAt);

    const json = await request(app).get(`/${code}`).set("Accept", "application/json");
    expect(json.status).toBe(410);
    expect(json.headers["content-type"]).toMatch(/application\/json/);
    expect(json.body).toEqual({ error: EXPIRED_ERROR });
  });

  it("AC8: keeps responding 410 for an expired link 30 days later", async () => {
    const { app, clock } = clockedApp();
    const code = await createLink(app, { url: LONG_URL, expiresAt: at(HOUR) });

    clock.now = T + HOUR;
    expect((await request(app).get(`/${code}`)).status).toBe(410);

    clock.now = T + HOUR + 30 * DAY;
    const later = await request(app).get(`/${code}`);
    expect(later.status).toBe(410);
    expect(later.headers.location).toBeUndefined();
  });
});

describe("link expiry: PATCH /links/:code", () => {
  it("AC9: adds an expiry to a link that had none", async () => {
    const { app } = clockedApp();
    const code = await createLink(app, { url: LONG_URL });

    const res = await request(app)
      .patch(`/links/${code}`)
      .send({ expiresAt: "2026-06-03T00:00:00Z" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code, expiresAt: "2026-06-03T00:00:00.000Z" });

    const get = await request(app).get(`/${code}`);
    expect(get.status).toBe(302);
    expect(get.headers.location).toBe(LONG_URL);
    expect(get.headers["cache-control"]).toContain("no-store");
  });

  it("AC10: removes the expiry with expiresAt: null", async () => {
    const { app, clock } = clockedApp();
    const code = await createLink(app, { url: LONG_URL, expiresAt: at(HOUR) });

    const res = await request(app).patch(`/links/${code}`).send({ expiresAt: null });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code });

    clock.now = T + 2 * HOUR;
    const get = await request(app).get(`/${code}`);
    expect(get.status).toBe(301);
    expect(get.headers.location).toBe(LONG_URL);
  });

  it("AC11: rejects a missing, malformed or out-of-window expiresAt and leaves the link unchanged", async () => {
    const { app, clock } = clockedApp();
    const code = await createLink(app, { url: LONG_URL, expiresAt: at(HOUR) });

    const bodies: Record<string, unknown>[] = [
      {},
      ...MALFORMED_EXPIRES_AT.map((expiresAt) => ({ expiresAt })),
      ...OUT_OF_WINDOW_EXPIRES_AT.map((expiresAt) => ({ expiresAt })),
    ];

    for (const body of bodies) {
      const label = `PATCH ${JSON.stringify(body)}`;
      const res = await request(app).patch(`/links/${code}`).send(body);

      expect(res.status, label).toBe(400);
      expect(res.body, label).toEqual({ error: EXPIRY_ERROR });
    }

    // Still active with the original expiry...
    const before = await request(app).get(`/${code}`);
    expect(before.status).toBe(302);
    expect(before.headers.location).toBe(LONG_URL);
    expect(before.headers["cache-control"]).toContain("no-store");

    // ...and still expires at the original time.
    clock.now = T + HOUR;
    expect((await request(app).get(`/${code}`)).status).toBe(410);
  });

  it("AC12: responds 404 for an unknown code", async () => {
    const { app } = clockedApp();
    const res = await request(app).patch("/links/zzzzzz").send({ expiresAt: null });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: NOT_FOUND_ERROR });
  });

  it("AC13: responds 410 for an expired link and does not revive it", async () => {
    const { app, clock } = clockedApp();
    const code = await createLink(app, { url: LONG_URL, expiresAt: at(HOUR) });
    clock.now = T + HOUR;

    for (const expiresAt of [null, new Date(clock.now + DAY).toISOString()]) {
      const label = `PATCH expiresAt=${JSON.stringify(expiresAt)}`;
      const res = await request(app).patch(`/links/${code}`).send({ expiresAt });

      expect(res.status, label).toBe(410);
      expect(res.headers["content-type"], label).toMatch(/application\/json/);
      expect(res.body, label).toEqual({ error: EXPIRED_ERROR });
    }

    const get = await request(app).get(`/${code}`);
    expect(get.status).toBe(410);
    expect(get.headers.location).toBeUndefined();
  });

  it("AC21: reports only the first problem: unknown code, then expired, then invalid body", async () => {
    const { app, clock } = clockedApp();

    const unknown = await request(app).patch("/links/zzzzzz").send({});
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({ error: NOT_FOUND_ERROR });

    const code = await createLink(app, { url: LONG_URL, expiresAt: at(HOUR) });
    clock.now = T + HOUR;

    const expired = await request(app).patch(`/links/${code}`).send({});
    expect(expired.status).toBe(410);
    expect(expired.body).toEqual({ error: EXPIRED_ERROR });
  });

  it("AC14: ignores body fields other than expiresAt", async () => {
    const { app } = clockedApp();
    const code = await createLink(app, { url: LONG_URL });

    const res = await request(app)
      .patch(`/links/${code}`)
      .send({ expiresAt: null, url: "https://example.org" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code });

    const get = await request(app).get(`/${code}`);
    expect(get.headers.location).toBe(LONG_URL);
  });

  it("AC15: matches hyphenated codes exactly as received", async () => {
    // The spec does not define the seed shape for links with an expiry, so the
    // seeded link gets its T + 1h expiry through PATCH (R8).
    const { app } = clockedApp({ "abc-123": LONG_URL });
    const setExpiry = await request(app)
      .patch("/links/abc-123")
      .send({ expiresAt: at(HOUR) });
    expect(setExpiry.status).toBe(200);

    const res = await request(app).patch("/links/abc-123").send({ expiresAt: null });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code: "abc-123" });

    const withoutHyphen = await request(app)
      .patch("/links/abc123")
      .send({ expiresAt: null });
    expect(withoutHyphen.status).toBe(404);
    expect(withoutHyphen.body).toEqual({ error: NOT_FOUND_ERROR });
  });
});

describe("link expiry: clock", () => {
  it("AC16: reads the time from the injected now(), defaulting to the system clock", async () => {
    // Injected clock: same link, 302 at T, 410 at T + 1h.
    const { app, clock } = clockedApp();
    const code = await createLink(app, { url: LONG_URL, expiresAt: at(HOUR) });

    const first = await request(app).get(`/${code}`);
    expect(first.status).toBe(302);
    expect(first.headers.location).toBe(LONG_URL);

    clock.now = T + HOUR;
    expect((await request(app).get(`/${code}`)).status).toBe(410);

    // Default clock: an app created without `now` uses the real current time.
    const realApp = createApp({ store: createMemoryStore() });
    const expiresAt = new Date(Date.now() + HOUR).toISOString();
    const res = await request(realApp).post("/links").send({ url: LONG_URL, expiresAt });

    expect(res.status).toBe(201);
    expect(res.body.expiresAt).toBe(expiresAt);
  });
});

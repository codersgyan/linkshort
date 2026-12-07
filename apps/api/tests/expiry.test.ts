import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { EXPIRED_ERROR, EXPIRY_ERROR } from "../src/expiry.ts";
import { createMemoryStore, type StoredLink } from "../src/store.ts";

const LONG_URL = "https://example.com/products/laptops";
const T = Date.parse("2026-06-01T00:00:00.000Z");
const HOUR = 3_600_000;

function appAt(clock: { t: number }, seed?: Record<string, string | StoredLink>) {
  return createApp({ store: createMemoryStore(seed), now: () => clock.t });
}

function post(expiresAt: unknown, url = LONG_URL) {
  return request(appAt({ t: T })).post("/links").send({ url, expiresAt });
}

describe("POST /links expiry", () => {
  it("omits expiresAt for a link without expiry", async () => {
    const res = await post(null);

    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty("expiresAt");
  });

  it.each([
    ["2026-06-02T05:30:00.123+05:30", "2026-06-02T00:00:00.123Z"],
    ["2026-06-01T19:00-05:00", "2026-06-02T00:00:00.000Z"],
    ["2026-06-01T00:01:00Z", "2026-06-01T00:01:00.000Z"],
    ["2027-06-01T00:00:00Z", "2027-06-01T00:00:00.000Z"],
  ])("accepts %s as %s", async (input, expected) => {
    const res = await post(input);

    expect(res.status).toBe(201);
    expect(res.body.expiresAt).toBe(expected);
  });

  it.each([
    123,
    true,
    {},
    "",
    "tomorrow",
    "2026-06-02",
    "2026-06-02T00:00:00",
    "2026-06-02 00:00:00Z",
    "2026-02-30T00:00:00Z",
    "2027-02-29T00:00:00Z",
    "2026-06-02T25:00:00Z",
    "2026-06-02T00:60:00Z",
    "2026-06-02T00:00:00+24:00",
    "2026-06-01T00:00:59.999Z",
    "2027-06-01T00:00:00.001Z",
  ])("rejects %j", async (input) => {
    const res = await post(input);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: EXPIRY_ERROR });
  });

  it("reports the URL error first", async () => {
    const res = await post("tomorrow", "not a url");

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('"url"');
  });
});

describe("GET /:code expiry", () => {
  const seed = { "abc-123": { url: LONG_URL, expiresAt: T + HOUR } };

  it("redirects with 302 and no-store until the last millisecond", async () => {
    const res = await request(appAt({ t: T + HOUR - 1 }, seed)).get("/abc-123");

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe(LONG_URL);
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it.each([undefined, "*/*", "application/json"])("responds 410 JSON for Accept %s", async (accept) => {
    const req = request(appAt({ t: T + HOUR }, seed)).get("/abc-123");
    const res = await (accept ? req.set("Accept", accept) : req);

    expect(res.status).toBe(410);
    expect(res.body).toEqual({ error: EXPIRED_ERROR });
    expect(res.headers.location).toBeUndefined();
  });

  it("serves a browser an HTML page without the original URL", async () => {
    const res = await request(appAt({ t: T + HOUR }, seed))
      .get("/abc-123")
      .set("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");

    expect(res.status).toBe(410);
    expect(res.headers["content-type"]).toMatch(/text\/html/);
    expect(res.text).toContain('href="/"');
    expect(res.text).not.toContain("example.com");
  });

  it("stays 410 30 days later", async () => {
    const res = await request(appAt({ t: T + HOUR + 30 * 24 * HOUR }, seed)).get("/abc-123");

    expect(res.status).toBe(410);
  });
});

describe("PATCH /links/:code", () => {
  const seed = { "abc-123": { url: LONG_URL, expiresAt: T + HOUR } };
  const patch = (app: ReturnType<typeof createApp>, body: object, code = "abc-123") =>
    request(app).patch(`/links/${code}`).send(body);

  it("replaces the expiry", async () => {
    const clock = { t: T };
    const app = appAt(clock, seed);
    const res = await patch(app, { expiresAt: "2026-06-03T00:00:00Z" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ code: "abc-123", expiresAt: "2026-06-03T00:00:00.000Z" });
    clock.t = T + 2 * HOUR;
    expect((await request(app).get("/abc-123")).status).toBe(302);
  });

  it("removes the expiry and ignores other fields", async () => {
    const clock = { t: T };
    const app = appAt(clock, seed);
    const res = await patch(app, { expiresAt: null, url: "https://example.org" });

    expect(res.body).toEqual({ code: "abc-123" });
    clock.t = T + 2 * HOUR;
    const get = await request(app).get("/abc-123");
    expect(get.status).toBe(301);
    expect(get.headers.location).toBe(LONG_URL);
  });

  it.each([{}, [], { expiresAt: "tomorrow" }, { expiresAt: "2026-06-01T00:00:00Z" }])(
    "rejects %j and leaves the link unchanged",
    async (body) => {
      const clock = { t: T };
      const app = appAt(clock, seed);
      const res = await patch(app, body);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: EXPIRY_ERROR });
      expect((await request(app).get("/abc-123")).status).toBe(302);
      clock.t = T + HOUR;
      expect((await request(app).get("/abc-123")).status).toBe(410);
    },
  );

  it("matches the code exactly, reporting unknown before invalid body", async () => {
    const res = await patch(appAt({ t: T }, seed), {}, "abc123");

    expect(res.status).toBe(404);
  });

  it.each([{}, { expiresAt: null }])("does not revive an expired link with %j", async (body) => {
    const app = appAt({ t: T + HOUR }, seed);
    const res = await patch(app, body);

    expect(res.status).toBe(410);
    expect(res.body).toEqual({ error: EXPIRED_ERROR });
    expect((await request(app).get("/abc-123")).status).toBe(410);
  });
});

describe("clock", () => {
  it("reads the injected now() on each request", async () => {
    const clock = { t: T };
    const app = appAt(clock, { abc: { url: LONG_URL, expiresAt: T + HOUR } });

    expect((await request(app).get("/abc")).status).toBe(302);
    clock.t = T + HOUR;
    expect((await request(app).get("/abc")).status).toBe(410);
  });

  it("defaults to the system clock", async () => {
    const expiresAt = new Date(Date.now() + HOUR).toISOString();
    const res = await request(createApp()).post("/links").send({ url: LONG_URL, expiresAt });

    expect(res.status).toBe(201);
  });
});

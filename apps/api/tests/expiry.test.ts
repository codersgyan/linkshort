import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { EXPIRY_ERROR } from "../src/expiry.ts";
import { createMemoryStore, type StoredLink } from "../src/store.ts";

const LONG_URL = "https://example.com/products/laptops";
const T = Date.parse("2026-06-01T00:00:00.000Z");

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

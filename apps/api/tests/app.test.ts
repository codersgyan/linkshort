import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { createMemoryStore } from "../src/store.ts";
import { CODE_LENGTH, generateCode } from "../src/short-code.ts";

const BASE62_CODE = /^[0-9a-zA-Z]{6}$/;
const LONG_URL = "https://example.com/products/laptops";

function freshApp(seed?: Record<string, string>) {
  return createApp({ store: createMemoryStore(seed) });
}

describe("POST /links", () => {
  it("creates a short link for a valid URL and returns its code", async () => {
    const res = await request(freshApp()).post("/links").send({ url: LONG_URL });

    expect(res.status).toBe(201);
    expect(typeof res.body.code).toBe("string");
  });

  it("returns a code of exactly six Base62 characters", async () => {
    const res = await request(freshApp()).post("/links").send({ url: LONG_URL });

    expect(res.body.code).toHaveLength(CODE_LENGTH);
    expect(res.body.code).toMatch(BASE62_CODE);
  });

  it.each([
    ["missing url", {}],
    ["non-string url", { url: 42 }],
    ["not a URL", { url: "not a url" }],
    ["non-http protocol", { url: "ftp://example.com/file" }],
  ])("returns 400 for invalid input (%s)", async (_name, body) => {
    const res = await request(freshApp()).post("/links").send(body);

    expect(res.status).toBe(400);
    expect(res.body.error).toEqual(expect.any(String));
  });
});

describe("generateCode", () => {
  it("only ever produces six Base62 characters, without hyphens", () => {
    for (let i = 0; i < 1000; i++) {
      const code = generateCode();
      expect(code).toMatch(BASE62_CODE);
      expect(code).not.toContain("-");
    }
  });
});

describe("GET /:code", () => {
  it("redirects a generated code with 301 to the original URL", async () => {
    const app = freshApp();
    const { body } = await request(app).post("/links").send({ url: LONG_URL });

    const res = await request(app).get(`/${body.code}`);

    expect(res.status).toBe(301);
    expect(res.headers.location).toBe(LONG_URL);
  });

  it("returns 404 for an unknown code", async () => {
    const res = await request(freshApp()).get("/zzzzzz");

    expect(res.status).toBe(404);
    expect(res.body.error).toEqual(expect.any(String));
  });

  it("resolves a stored hyphenated code, preserving the hyphen", async () => {
    const app = freshApp({ "abc-123": LONG_URL });

    const res = await request(app).get("/abc-123");

    expect(res.status).toBe(301);
    expect(res.headers.location).toBe(LONG_URL);
    // The hyphen is significant: the code without it is a different code.
    expect((await request(app).get("/abc123")).status).toBe(404);
  });
});

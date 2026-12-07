import express from "express";
import type { ErrorRequestHandler, RequestHandler } from "express";
import { createMemoryStore, type LinkStore } from "./store.ts";
import {
  EXPIRED_ERROR,
  EXPIRED_HTML,
  EXPIRY_ERROR,
  inExpiryWindow,
  isExpired,
  parseExpiresAt,
} from "./expiry.ts";

export interface Frontend {
  /** Serves frontend assets (Vite middleware in dev, static files in prod). */
  middleware: RequestHandler;
  /** Serves the frontend's index.html. */
  serveIndex: RequestHandler;
}

interface AppOptions {
  store?: LinkStore;
  frontend?: Frontend;
  /** Current time in epoch milliseconds. */
  now?: () => number;
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** Epoch milliseconds if the value is a valid expiresAt inside the window. */
function acceptedExpiry(value: unknown, now: number): number | undefined {
  const ms = parseExpiresAt(value);
  return ms !== undefined && inExpiryWindow(ms, now) ? ms : undefined;
}

export function createApp({ store = createMemoryStore(), frontend, now = Date.now }: AppOptions = {}) {
  const app = express();

  // 1. JSON body parsing
  app.use(express.json());

  // 2. Frontend assets (Vite dev middleware / static build), before any route
  //    so that asset and HMR requests are never treated as short codes.
  if (frontend) app.use(frontend.middleware);

  // 3. API routes
  app.post("/links", (req, res) => {
    const url: unknown = req.body?.url;
    if (!isHttpUrl(url)) {
      res.status(400).json({ error: "Provide a valid http or https URL in the \"url\" field." });
      return;
    }
    const requested: unknown = req.body.expiresAt;
    if (requested === undefined || requested === null) {
      res.status(201).json({ code: store.create(url) });
      return;
    }
    const expiresAt = acceptedExpiry(requested, now());
    if (expiresAt === undefined) {
      res.status(400).json({ error: EXPIRY_ERROR });
      return;
    }
    res.status(201).json({ code: store.create(url, expiresAt), expiresAt: new Date(expiresAt).toISOString() });
  });

  // Checks run in a fixed order: unknown code, expired link, invalid body.
  app.patch("/links/:code", (req, res) => {
    const { code } = req.params;
    const link = store.get(code);
    if (!link) {
      res.status(404).json({ error: "Short link not found." });
      return;
    }
    const time = now();
    if (isExpired(link, time)) {
      res.status(410).json({ error: EXPIRED_ERROR });
      return;
    }
    const body: unknown = req.body;
    if (typeof body !== "object" || body === null || !Object.hasOwn(body, "expiresAt")) {
      res.status(400).json({ error: EXPIRY_ERROR });
      return;
    }
    const requested = (body as { expiresAt: unknown }).expiresAt;
    if (requested === null) {
      store.setExpiry(code, null);
      res.json({ code });
      return;
    }
    const expiresAt = acceptedExpiry(requested, time);
    if (expiresAt === undefined) {
      res.status(400).json({ error: EXPIRY_ERROR });
      return;
    }
    store.setExpiry(code, expiresAt);
    res.json({ code, expiresAt: new Date(expiresAt).toISOString() });
  });

  // 4. Short-code redirect. The code is used exactly as received (hyphens included).
  app.get("/:code", (req, res) => {
    const link = store.get(req.params.code);
    if (!link) {
      res.status(404).json({ error: "Short link not found." });
      return;
    }
    if (isExpired(link, now())) {
      res.status(410).vary("Accept");
      // JSON is listed first so that a missing or "*/*" Accept header gets JSON.
      if (req.accepts(["application/json", "text/html"]) === "text/html") res.type("html").send(EXPIRED_HTML);
      else res.json({ error: EXPIRED_ERROR });
      return;
    }
    if (link.expiresAt !== undefined) {
      res.set("Cache-Control", "no-store").redirect(302, link.url);
      return;
    }
    res.redirect(301, link.url);
  });

  // 5. Frontend HTML
  if (frontend) app.get("/", frontend.serveIndex);

  // 6. Not found
  app.use((_req, res) => {
    res.status(404).json({ error: "Not found." });
  });

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    const status = typeof err?.status === "number" && err.status < 500 ? err.status : 500;
    res.status(status).json({ error: status === 500 ? "Internal server error." : "Invalid request." });
  };
  app.use(errorHandler);

  return app;
}

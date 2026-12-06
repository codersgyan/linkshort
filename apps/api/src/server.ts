import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import express from "express";
import { createApp, type Frontend } from "./app.ts";

const PORT = 3000;
const isProduction = process.env.NODE_ENV === "production";
// src/ (dev) and dist/ (prod) sit at the same depth inside apps/api.
const webRoot = path.resolve(import.meta.dirname, "../../web");

const httpServer = createServer();

async function devFrontend(): Promise<Frontend> {
  const { createServer: createViteServer } = await import("vite");
  const vite = await createViteServer({
    root: webRoot,
    appType: "custom",
    // Reuse our HTTP server for the HMR WebSocket: no second port.
    server: { middlewareMode: true, hmr: { server: httpServer } },
  });

  return {
    middleware: vite.middlewares,
    serveIndex: async (req, res, next) => {
      try {
        const template = await readFile(path.join(webRoot, "index.html"), "utf8");
        const html = await vite.transformIndexHtml(req.originalUrl, template);
        res.type("html").send(html);
      } catch (err) {
        next(err);
      }
    },
  };
}

function prodFrontend(): Frontend {
  const distDir = path.join(webRoot, "dist");
  return {
    middleware: express.static(distDir, { index: false }),
    serveIndex: (_req, res) => res.sendFile(path.join(distDir, "index.html")),
  };
}

const frontend = isProduction ? prodFrontend() : await devFrontend();
httpServer.on("request", createApp({ frontend }));

httpServer.listen(PORT, () => {
  console.log(`LinkShort (${isProduction ? "production" : "development"}) on http://localhost:${PORT}`);
});

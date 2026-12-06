# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## About 

This is a project called `LinkShort` which is a URL shortener. 

## Commands

npm workspaces monorepo (`apps/api`, `apps/web`); run from the root. Node >= 22.18.

```bash
npm run dev         # API + frontend on http://localhost:3000 (Vite HMR, restarts on apps/api/src changes)
npm test            # API tests (Vitest, single run)
npm run typecheck   # both workspaces
npm run build       # apps/web/dist, then apps/api/dist
npm start           # production build on :3000

npm test -w apps/api -- -t "test name"   # single test
```

No linter is configured.

## Architecture

- **One server, one port.** Express in `apps/api` serves the API and the React app (`apps/web`) on port 3000 in dev and prod. Never add a separate Vite dev server or a second port; the web app calls the API with relative URLs.
- `apps/api/src/app.ts` — `createApp({ store, frontend })`: pure Express app, no network or Vite. Both dependencies are injected.
- `apps/api/src/server.ts` — the only entry point that listens. Builds the `Frontend` (Vite middleware mode with HMR on the same HTTP server in dev; `express.static` over `apps/web/dist` in prod). It locates `apps/web` relative to its own directory, relying on `src/` and `dist/` being at the same depth.
- `apps/api/src/store.ts` — `LinkStore` interface; in-memory implementation only.
- **Route order is load-bearing.** Frontend asset middleware runs before all routes, and `GET /:code` catches every single-segment path, so any new top-level route must be registered before it.
- Short codes are used exactly as received. Stored codes may contain characters the generator never emits (e.g. hyphens), and this must keep working.

## Testing

Tests live in `apps/api/tests/` and call `createApp({ store: createMemoryStore(seed) })` directly with Supertest. Each test gets a fresh app, there is no frontend and nothing listens on a port. Use `seed` to preload specific codes.

## TypeScript constraints

Node runs the API's `.ts` files directly (built-in type stripping, no tsx/ts-node):

- Relative imports use the `.ts` extension (`./store.ts`).
- `erasableSyntaxOnly`: no `enum`, `namespace`, or parameter properties.
- `verbatimModuleSyntax`: type-only imports need `import type`.

## Spec and Plans

- Feature specs live in specs/<feature>/SPEC.md
- Implementation plan live in specs/<feature>/PLAN.md
- Before implementing a feature, read the approved SPED.md and PLAN.md
- If implementation is conflicting with an approved spec, stop and suggest the changes first.
- DO NOT MODIFY A SPEC WITHOUT ASKING


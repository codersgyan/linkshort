# LinkShort

A minimal URL shortener practice project for the SDD course at CG. Paste a long URL and get a six-character short code that redirects to it.

The frontend and API are served by **one Express server at http://localhost:3000**, in development and in production. There is no separate frontend port.

<table>
  <tr>
    <td>
      <img width="480" height="270" alt="image" src="https://github.com/user-attachments/assets/7dd09c5c-2311-4e29-b372-99b619fc3262" />
    </td>
    <td>
      <img width="480" height="270" alt="image" src="https://github.com/user-attachments/assets/8600a93f-94c1-4e0f-abc8-85d0c206ecd3" />
    </td>
  </tr>
</table>


## Stack

- Node.js and TypeScript (npm workspaces monorepo)
- API: Express 5, tested with Vitest and Supertest
- Web: React 19 and Vite, styled with plain CSS

## Structure

```text
apps/
├── api/                 Express server and API
│   ├── src/
│   │   ├── app.ts           Express app: middleware and route order (no network, no Vite)
│   │   ├── server.ts        HTTP server on port 3000; Vite middleware (dev) or static build (prod)
│   │   ├── store.ts         LinkStore interface and in-memory implementation
│   │   �─ short-code.ts    Random six-character Base62 code generator
│   └── tests/             Vitest and Supertest API tests
└── web/                 React frontend
    ├── src/               App.tsx, main.tsx, styles.css
    ├── public/            Static files (favicon)
    ├── index.html
    └── vite.config.ts  
```

## Prerequisites

- Node.js 22.18 or newer. The API runs TypeScript directly with Node's built-in type stripping, so there's no extra runner.
- npm 10 or newer

## Install

```bash
npm install
```

## Development

```bash
npm run dev
```

Open http://localhost:3000. Vite runs inside Express in middleware mode, so frontend changes hot-reload through the same port. Changes to `apps/api/src` restart the server.

## Production

```bash
npm run build   # builds the React app (apps/web/dist) and compiles the API (apps/api/dist)
npm start       # serves the built frontend and the API on http://localhost:3000
```

`npm start` sets `NODE_ENV=production` inline, which works on macOS, Linux and Git Bash/WSL on Windows.

## Tests and type checking

```bash
npm test            # API tests (Vitest, single run)
npm run typecheck   # type-checks both workspaces
```

## API

### `POST /links`

```bash
curl -X POST http://localhost:3000/links \
  -H "Content-Type: application/json" \
  -d '{"url": "https://example.com/products/laptops"}'
```

- `201 {"code": "A7zk91"}`: the link was created.
- `400 {"error": "..."}`: the `url` field is missing or isn't a valid http/https URL.

### `GET /:code`

```bash
curl -i http://localhost:3000/A7zk91
```

- `301` with a `Location` header pointing to the original URL.
- `404 {"error": "Short link not found."}`: the code is unknown.

Generated codes are six random characters.

## Notes

- Links are stored **in memory** and disappear when the server restarts.
- Short links only work on your machine (`localhost`). They aren't publicly accessible.


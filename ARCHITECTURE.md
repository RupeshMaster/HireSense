# HireSense — Architecture

> Written for a capable friend developer who has never seen this codebase.
> Scope: `main` after the first contributor backlog landed (server validation, health
> check, rate limit, structured output, both test suites, the client features).
> Everything below was checked against the code, the test suites and a running server.

## What HireSense is

HireSense is a small AI recruitment helper. A user uploads a resume (PDF), types a job
title and optionally pastes a job description, and gets back AI-generated feedback on how
well the resume matches the role: a match score out of 100, an executive summary,
detailed feedback, and suggestions. The feedback can be copied or downloaded as a PDF.
That is the whole product. There is no login, no database, no history — one form, one
analysis, one result.

## Repo map

```
HireSense/
├── .github/workflows/ci.yml   Lint, tests and build on every push and pull request
├── hiresense-client/          React 19 + Vite 7 frontend (port 5173)
│   ├── src/
│   │   ├── App.jsx            The entire UI — one component
│   │   ├── App.test.jsx       Vitest + React Testing Library suite
│   │   ├── setupTests.js      jest-dom matchers, cleanup after each test
│   │   ├── main.jsx           React entry (StrictMode)
│   │   ├── App.css            Custom styles (glass card, gradient, dark theme)
│   │   └── index.css          Vite boilerplate CSS (Tailwind directives COMMENTED OUT)
│   ├── public/favicon.svg
│   ├── index.html
│   ├── .env.example           VITE_API_URL
│   ├── vite.config.js         Dev server on :5173, Vitest config
│   ├── tailwind.config.js     DEAD — Tailwind is not wired up (see Gotchas)
│   └── package.json           dev, build, lint, test, preview
├── hiresense-server/          Node + Express 5 backend (port 5000)
│   ├── index.js               Routes, upload handling, prompt, Gemini call
│   ├── analysis.js            Parses and validates the model's JSON reply
│   ├── config.js              Every setting, read from the environment
│   ├── .env.example           All settings with their defaults
│   ├── tests/                 Jest + Supertest suite (Gemini mocked)
│   └── package.json           start, dev, test
└── skills/hiresense/          The same feature packaged as an agent skill
```

## Stack

| Layer | Tech | Notes |
|---|---|---|
| Frontend | React 19, Vite 7, Axios | Single-page, no routing, no state library |
| Styling | Bootstrap 5.3 + custom CSS | Light and dark theme via `data-bs-theme`. `react-bootstrap` and Tailwind 4 are installed but **not used** |
| Markdown | react-markdown 10 | Renders the feedback |
| PDF export | html2pdf.js 0.14 | Imported on demand when "Download PDF" is clicked |
| Backend | Node 24, Express 5, Multer, pdf-parse, express-rate-limit | `index.js` plus two small modules |
| AI | Google Gemini 2.5 Flash via `@google/genai` | Key from `GEMINI_API_KEY` in server `.env`; model from `GEMINI_MODEL` |
| Tests | Jest + Supertest (server), Vitest + React Testing Library (client) | No test calls Gemini or needs a key |
| Lint | ESLint 9 (client only) | Must pass with zero errors |
| CI | GitHub Actions | Server tests; client lint, tests and build |

## How it works end-to-end

1. **User fills the form** (`hiresense-client/src/App.jsx`).
   Job Title is required, Job Description optional. The resume must be a PDF of at most
   5 MB; the client checks the type and size on file select and shows an inline error
   for anything else. The server repeats every check and stays authoritative.
2. **Submit** clears the previous result, builds a `FormData` (`resume`, `jobTitle`,
   `jobDesc`) and POSTs it with Axios to `${VITE_API_URL}/api/analyze`
   (default `http://localhost:5000`).
3. **Rate limit**: `express-rate-limit` allows 10 requests per 15 minutes per IP on
   `/api/analyze` only. Extra requests get `429` with `Retry-After`, before the upload
   is read.
4. **Upload**: Multer uses `memoryStorage()`, so the file lives only in
   `req.file.buffer`. Uploads over `MAX_UPLOAD_MB` and files sent under a field other
   than `resume` get a JSON `400`.
5. **Validation**, in this order, each with its own `400` message: `jobTitle` (required,
   at most 200 characters), `jobDesc` (optional, at most 20,000), a file is present, the
   file starts with the `%PDF-` magic bytes.
6. **PDF text extraction**: `pdf-parse` turns the buffer into plain text. A file that
   cannot be parsed, or a PDF with no text in it (a scan), gets a `400`.
7. **Prompt building**: the resume text, job title and job description are interpolated
   into a prompt asking Gemini for (a) a 3-bullet executive summary, (b) detailed
   bullet-point feedback, (c) suggestions and (d) a score from 0 to 100 — returned as
   one JSON object.
8. **Gemini call**: `ai.models.generateContent(...)`, raced against
   `ANALYZE_TIMEOUT_MS` (default 60 s). Past the deadline the call is aborted and the
   client gets `504`. Any other failure is a `500`.
9. **Response**: `analysis.js` parses and validates the reply and returns
   `{ feedback, score, sections }`. `feedback` is always Markdown. If the model's reply
   is not the expected JSON, `score` is `null`, `sections` is empty and `feedback` holds
   the model's prose — a good analysis is never failed because of its format.
10. **Result**: the client shows the score as a gauge (when there is one) and renders
    `feedback` with `<ReactMarkdown>`. Nothing is saved — refresh and the result is gone.

Other endpoints: `GET /api/health` returns `{ "status": "ok" }` and never calls Gemini.
`GET /api/test` sends "Say hi!" to Gemini and returns the reply; it is a manual smoke
test that costs a real Gemini call.

## Key files

| File | What it does | Worth knowing |
|---|---|---|
| `hiresense-server/index.js` | Routes and the request pipeline | Read this file first. The order of the middleware on `/api/analyze` matters: limiter, upload, validation. |
| `hiresense-server/analysis.js` | Model reply → API response | Pure functions; all the fallback rules live here. |
| `hiresense-server/config.js` | Settings | Invalid numbers fall back to the default. |
| `hiresense-server/tests/helpers/pdf.js` | Builds a small PDF in memory | Tests never need a committed PDF. |
| `hiresense-client/src/App.jsx` | All UI logic | One component: form state, validation, submit, score, feedback, copy, PDF export, theme. |
| `hiresense-client/src/App.css` | All custom styling | `.glass-card`, `.gradient-bg`, `.score-card`, `.feedback-card`, and their dark variants. |
| `hiresense-client/vite.config.js` | Dev server and Vitest | Port 5173, React plugin. No proxy — the client calls the server by absolute URL. |
| `.jules/bolt.md` | Agent notes | One learning note about the memoryStorage change (PR #2). |

## How to run it locally

Prerequisites: Node 22+ (developed on Node 24), npm, a Google Gemini API key.

```bash
# 1. Server
cd hiresense-server
npm install
cp .env.example .env   # then set GEMINI_API_KEY
npm start              # http://localhost:5000 (npm run dev restarts on changes)
npm test               # Jest + Supertest, no key needed

# 2. Client (second terminal)
cd hiresense-client
npm install            # or `npm ci`
npm run dev            # http://localhost:5173
npm test               # Vitest + React Testing Library
npm run lint
npm run build
```

The server refuses to start without `GEMINI_API_KEY` and says so. A full analysis needs
a real key; everything up to the Gemini call can be exercised without one through the
test suites.

## Gotchas — read before you touch anything

1. **Licence.** The repo is licensed under MIT — see `LICENSE`.
2. **Stale bot PRs.** The repo once had 44 open PRs titled "⚡ Bolt: …" from an
   automation that opened duplicate after duplicate. If new Bolt duplicates appear,
   ignore them — they are not real work.
3. **Small PDFs and `pdf-parse`.** `pdf-parse` 1.1.1 misreads a `Buffer` that Node
   allocated from its shared pool, so `index.js` passes it a `Uint8Array` copy. Do not
   "simplify" that back to `req.file.buffer`; the test that uploads several small PDFs
   in a row will fail.
4. **Rate limit behind a proxy.** The limiter keys on `req.ip`. Behind a reverse proxy
   every visitor shares the proxy's address until Express's `trust proxy` setting is
   configured for that deployment.
5. **The score is not calibrated.** It is whatever the model returns. Treat it as a
   rough signal, not a measurement.
6. **Dead dependencies and dead config.** `react-bootstrap` is installed but never
   imported. Tailwind is installed, has a config file, and is commented out of
   `index.css`.
7. **CORS.** Only origins in `ALLOWED_ORIGINS` (default `http://localhost:5173`) are
   allowed. A deployed client needs its origin added there, and its `VITE_API_URL`
   pointed at the server.
8. **No history.** Results are not saved anywhere.

## Where to start

Browse the open issues on GitHub for the current list and `CONTRIBUTING.md` for how to
work. Every change ships with tests: `npm test` in the package you touched must pass,
and `npm run lint` in the client.

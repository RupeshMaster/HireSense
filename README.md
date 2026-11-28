# HireSense

> **Looking for contributors:** HireSense is open to new contributors. There are 15 open issues, several marked [`good first issue`](https://github.com/khizzcr7/HireSense/labels/good%20first%20issue), each with a written spec and acceptance criteria. Two of them carry the [`first-timers-only`](https://github.com/khizzcr7/HireSense/labels/first-timers-only) label for a first ever contribution. See [Contributing](#contributing) below.
>
> [![first-timers-only](https://img.shields.io/badge/first--timers--only-friendly-blue.svg?style=flat-square)](https://www.firsttimersonly.com/)
> [![CodeTriage](https://www.codetriage.com/khizzcr7/hiresense/badges/users.svg)](https://www.codetriage.com/khizzcr7/hiresense)

AI recruitment helper: upload a resume (PDF), enter a job title and an optional job description, and get AI-generated feedback on how well the resume matches the role.

## What it does

- Upload a resume as a PDF
- Enter a job title (required) and a job description (optional)
- Get back a match score out of 100, an executive summary, detailed feedback, and suggestions from Google Gemini 2.5 Flash
- Copy the feedback or download it as a PDF
- Light and dark theme

There is no login, no database, and no history. One form, one analysis, one result.

## Stack

- **Client:** React 19 + Vite 7, Axios, react-markdown, Bootstrap 5 + custom CSS
- **Server:** Node + Express 5, Multer, pdf-parse, express-rate-limit, Google Gemini (`@google/genai`)
- **Tests:** Jest + Supertest (server), Vitest + React Testing Library (client)
- **AI:** Google Gemini 2.5 Flash

## Run it locally

You need Node 22+ and a Google Gemini API key.

```bash
# Server (terminal 1)
cd hiresense-server
npm install
cp .env.example .env   # then set GEMINI_API_KEY=<your-key>
npm start              # http://localhost:5000

# Client (terminal 2)
cd hiresense-client
npm install
npm run dev            # http://localhost:5173
```

The client calls the server at `http://localhost:5000` by default. To point it somewhere else, copy `hiresense-client/.env.example` to `hiresense-client/.env` and set `VITE_API_URL`.

`npm run build` builds the client for production. The server will not start without `GEMINI_API_KEY` set.

Run the tests with `npm test` in either package. They need no API key and no running server.

## Project structure

```
HireSense/
├── hiresense-client/     React frontend (port 5173)
│   └── src/App.jsx       The entire UI — one component
├── hiresense-server/     Express backend (port 5000)
│   └── index.js          The backend — three endpoints
│       ├── POST /api/analyze   Resume + job → score and AI feedback
│       ├── GET  /api/health    Health check, never calls Gemini
│       └── GET  /api/test      Manual Gemini smoke test
```

See [ARCHITECTURE.md](ARCHITECTURE.md) for a full walkthrough of how the app works.

## Contributing

Contributions are welcome. Good first issues are labelled [`good first issue`](https://github.com/khizzcr7/HireSense/labels/good%20first%20issue) — each one is a real, self-contained task with a spec and acceptance criteria.

Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request: one issue per PR, new behaviour ships with tests, and every contributor works under their own account and understands their changes.

## License

MIT — see [LICENSE](LICENSE).

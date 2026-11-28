# HireSense client

The React frontend for HireSense: one form that uploads a resume PDF with a job title and an optional job description, and shows the AI feedback the server returns.

See the [root README](../README.md) for what the project does and [ARCHITECTURE.md](../ARCHITECTURE.md) for how the pieces fit together.

## Run it

You need Node 22+ and the server running (see `../hiresense-server`).

```bash
npm install
npm run dev        # http://localhost:5173
```

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the Vite dev server on port 5173 |
| `npm run build` | Build for production into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | Run ESLint; it must pass with zero errors |
| `npm test` | Run the Vitest + React Testing Library suite (no server or API key needed) |

## Configuration

The client calls the server at `http://localhost:5000` by default. To use another server, copy `.env.example` to `.env` and set `VITE_API_URL`.

## Where things are

- `src/App.jsx`: the whole UI (form, validation, feedback, score, theme toggle)
- `src/App.css`: custom styles on top of Bootstrap 5
- `src/App.test.jsx`: the tests, with Axios and `html2pdf.js` mocked
- `src/main.jsx`: the React entry point

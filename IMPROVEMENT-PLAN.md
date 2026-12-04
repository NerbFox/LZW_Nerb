# LZW Nerb — improvement plan

Status: **v2 implemented on branch `v2`** (4 Dec 2026) — client-only app, see README. Remaining manual steps: delete the Vercel project `lzw-nerb-be`, delete/rotate the MongoDB Atlas user and cluster.

Original review (4 Dec 2026): the live app worked only half: the page loaded, but the backend timed out.
Goal: turn this into a small, polished, fast portfolio piece (it shows the author's name, so it should look good).

## 1. What is wrong today (checked 4 Dec 2026)

| Area | Problem | Evidence |
|---|---|---|
| Backend / DB | `https://lzw-nerb-be.vercel.app/LZW` → **504 Gateway Timeout after ~11 s** | Mongoose waits for MongoDB Atlas that never answers. Most likely: free M0 cluster paused or deleted after long inactivity, or the Atlas IP allow-list blocks Vercel. `connectDb()` is not awaited and errors are swallowed, so requests hang until Vercel kills them |
| Security | `config/dbConnection.js` **logs the full connection string (with password)** to the server logs on every cold start | `console.log("connect...: " + process.env.CONNECTION_STRING)` |
| Security | Public API without auth: anyone can `DELETE /LZW` (wipe all history); error handler returns stack traces; CORS `*` | `routes/LZW_Routes.js`, `middleware/errorHandler.js` |
| Bugs | `createHistory` sends a response and keeps going → "headers already sent" errors; `deleteHistory` calls `res.json` twice | controller |
| Bugs | Characters outside 0–255 (emoji, many non-English letters) are not in the dictionary → output contains `undefined`; empty input breaks compress/decompress | `src/algo.js` |
| Algorithm | Output is a text string of `0`/`1` (8× bigger than real bits), every code padded to the widest code; dictionary has no size limit (`MAX_BIT = 12` unused); `Object.keys(dictionary)` inside the loop → O(n²) and very slow on long text; logs every character | `src/algo.js` |
| Architecture | LZW is pure computation — it doesn't need a server or a database at all. Server + DB add cost, cold starts and the current outage | — |
| Frontend | Create React App (`react-scripts`, deprecated); placeholder `<h1>Space</h1>` used as spacing; invalid `<p2>` tag; `window.confirm`; status messages set then cleared instantly; hard-coded backend URL; default CRA meta description; no responsive layout; no tests | `lzw_fe/src/App.js`, `public/index.html` |
| Repo | Two copies of the server entry (`index.js` and `src/api.js`); unused deps in runtime (`vercel`, `serverless`, `netlify`, `netlify-lambda`, `axios`, `kareem`); leftover Netlify config; README says "complete" | `LZW_BE/` |

No secrets found in git history (searched for `mongodb+srv` and `.env`).

## 2. Recommended direction

**Make it a client-side app: no backend, no MongoDB.**
The algorithm runs in the browser (instant, works offline, $0, nothing to break). History is saved in the browser
(`localStorage`), with export/import as JSON. This removes the outage, the security issues and the cold starts in one step.

Then make it worth showing: an **interactive LZW explainer**, not only a converter.

### Features (v2)
- Compress / decompress **text and files** (UTF-8 bytes, so every language and emoji works).
- **Step-by-step visualizer**: current string, next char, dictionary table growing, emitted codes — play / pause / step.
- Real binary output: variable-width codes (9→12 bits, reset or freeze when full), download as `.lzw`, upload to decompress.
- Stats: input bytes, output bits/bytes, **compression ratio**, dictionary size, time.
- Views: codes as decimal / binary / hex.
- History in the browser, with search, delete, clear (with an undo toast instead of `window.confirm`), export/import.
- Light / dark theme, responsive (phone friendly), keyboard accessible, shareable link for short inputs (input in the URL hash).
- Short "How LZW works" section (keeps the good algorithm explanation from the old README).
- Footer: "Made by Nigel Sahl" linking to the personal site (once nigelsahl.com is live).

### Stack
| Part | Choice | Why |
|---|---|---|
| Build | **Vite + React + TypeScript** (or an Astro page with a React island inside the personal site) | CRA is deprecated; Vite is the standard |
| Styling | Tailwind CSS (or plain CSS variables) + `prefers-color-scheme` | quick, consistent theme |
| Algorithm | `src/lzw/` pure TypeScript module, no DOM | easy to test, reusable (also for file-toolkit) |
| Big inputs | Web Worker | UI never freezes |
| Tests | **Vitest** + **fast-check** round-trip property test (`decompress(compress(x)) === x` for random strings/bytes), edge cases (empty, 1 char, `KwKwK` case, emoji, dictionary full) | proves correctness |
| Lint/format | ESLint + Prettier, `tsc --noEmit` | — |

### Hosting and CI/CD
- **Option A (simplest):** keep Vercel, point the project at the new static build; Vercel's Git integration deploys every push and gives preview URLs for PRs.
- **Option B (fits the personal-site plan):** Cloudflare Workers static assets, later at `nigelsahl.com/tools/lzw` (helps the main site's SEO).
- **GitHub Actions** on every push/PR: install → lint → typecheck → test → build; Lighthouse CI on the preview (target 100/100/100/100); Dependabot for updates.
- Turn off the old backend project `lzw-nerb-be` on Vercel after v2 is live. Delete (or keep paused) the Atlas cluster and **rotate/delete that database user**, because its password was printed in old Vercel logs.

### If a database is still wanted (not recommended for this app)
- Fail fast: `await` the connection, `bufferCommands: false`, `serverSelectionTimeoutMS: 5000`, reuse one cached connection across serverless calls, `/health` endpoint.
- Never log secrets; require auth for deletes; no stack traces in responses; restrict CORS to the frontend domain.
- Free alternatives that don't pause like Atlas M0: Cloudflare D1, Turso, Supabase (pauses after 7 days idle on free tier — check).

## 3. Steps (when started)

1. New branch `v2`. Keep the old code in `legacy/` until v2 is live (or tag `v1` and remove it).
2. Port and fix the algorithm in TypeScript (`src/lzw/`), write the tests first.
3. Build the UI: converter → stats → visualizer → history → files.
4. CI workflow + Lighthouse CI; deploy preview; check on phone.
5. Switch the production domain to v2; remove backend + Atlas user; update README (screenshots, live link, how it works, tests badge).
6. Optional: add it to the personal site's projects page and `/tools`.

Rough effort: 2–4 focused evenings with Claude Code.

## 4. How to ask Claude to do it

> "Implement IMPROVEMENT-PLAN.md in NerbFox/LZW_Nerb on a `v2` branch: Vite + React + TS client-only app, fixed LZW in
> `src/lzw` with Vitest + fast-check tests, visualizer, history in localStorage, light/dark, GitHub Actions CI. Open a PR, don't merge."

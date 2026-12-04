# LZW Nerb

**LZW compression, visualized.** Compress and decompress text or files with the Lempel–Ziv–Welch algorithm and watch the
dictionary grow, step by step. Everything runs in your browser — nothing is uploaded.

**Live:** https://lzw-nerb.vercel.app

[![CI](https://github.com/NerbFox/LZW_Nerb/actions/workflows/ci.yml/badge.svg)](https://github.com/NerbFox/LZW_Nerb/actions/workflows/ci.yml)

![LZW Nerb, dark theme](./img/screenshot-dark.png)

## Features

- **Compress** text (any language and emoji, via UTF-8) or any file up to 10 MB; results update as you type.
- **Decompress** binary codes, decimal codes, or Base64 / `.lzw` files — the input format is detected automatically.
- **Step-by-step visualizer**: play, pause, step, speed; the current string and next byte are highlighted, the algorithm line
  lights up, and output codes and new dictionary entries appear as they are created.
- **Real compression**: variable-width codes (9 → up to 16 bits), packed into a `.lzw` file you can download and open again.
- **Stats**: input/output size, space saved, number of codes, dictionary entries, current code width.
- **History** saved only in your browser (search, restore, remove, clear with undo).
- Light / dark / system theme, keyboard accessible, responsive.

## How LZW works

1. The dictionary starts with all 256 single bytes (codes 0–255).
2. Read the input and keep extending the current string `w` while `w + c` is in the dictionary.
3. When `w + c` is new: output the code for `w`, add `w + c` as the next code (256, 257, …), and continue from `c`.
4. The decoder rebuilds the same dictionary from the codes alone. Special case: a code that is not yet in the dictionary
   must be `previous + first byte of previous` (the "KwKwK" case).

Codes start at 9 bits; the width for the i-th code depends only on i (`bitLength(min(256 + i, 2^maxBits) - 1)`, at least 9),
so encoder and decoder always agree. When the dictionary is full it is frozen.

### `.lzw` file format

| Bytes | Content |
|---|---|
| 0–2 | `LZW` magic |
| 3 | format version (`2`) |
| 4 | max code width in bits (9–16) |
| 5 | flags (bit 0 = input was UTF-8 text) |
| 6–9 | original length in bytes (uint32, big-endian) |
| 10–13 | number of codes (uint32, big-endian) |
| 14… | codes, packed most-significant-bit first |

## Project structure

```
lzw_fe/
  src/lzw/core.ts        LZW encoder/decoder, bit packing, .lzw container, visualizer trace (no UI code — reusable)
  src/lzw/formats.ts     binary / decimal / hex / Base64 text formats and input parsing
  src/lzw/core.test.ts   unit + property-based tests (fast-check: random bytes, unicode, repetitive data)
  src/components/        UI building blocks (Button, Card, Segmented tabs, Stat, CopyButton) and the Visualizer
  src/App.tsx            the app: compress, decompress, history, how-it-works
  src/App.test.tsx       UI tests (Testing Library)
```

The algorithm module and the UI kit (theme tokens in `src/index.css`, components in `src/components/ui.tsx`) are written to be
reused in other projects.

## Run locally

```bash
cd lzw_fe
npm ci
npm run dev        # http://localhost:5173
npm test           # unit + property + UI tests
npm run lint && npm run typecheck && npm run build
```

## Tech

React 19 · TypeScript · Vite · Tailwind CSS v4 · lucide icons · Vitest + fast-check + Testing Library · ESLint.

## CI/CD

- **GitHub Actions** (`.github/workflows/ci.yml`): lint, typecheck, tests and build on every push and pull request.
- **Vercel** (Git integration): every branch/PR gets a preview URL; merging to `main` deploys production.
  A failed build never replaces the live site, and Vercel's Instant Rollback can restore the previous version.
- **Dependabot**: monthly dependency updates.

## History of the project

v1 (2023) was a React + Express + MongoDB app that sent every request to a server and stored history in MongoDB Atlas.
v2 (Dec 2026) is a rewrite that runs fully in the browser: faster, private, free to host and nothing to go down.
See [IMPROVEMENT-PLAN.md](./IMPROVEMENT-PLAN.md) for the review of v1 and the reasons for each change.

## License

MIT © Nigel Sahl

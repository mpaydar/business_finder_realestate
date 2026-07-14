# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## About this project

This is a Next.js application (App Router) named "my-app", currently at the initial `create-next-app` scaffold stage — no custom routes, components, or business logic have been added yet beyond the default template (`app/layout.tsx`, `app/page.tsx`).

## Commands

Use `pnpm` (this repo has `pnpm-lock.yaml` and `pnpm-workspace.yaml`).

- `pnpm dev` — start the dev server (http://localhost:3000)
- `pnpm build` — production build
- `pnpm start` — run the production build
- `pnpm lint` — run ESLint (flat config in `eslint.config.mjs`, extends `eslint-config-next` core-web-vitals + typescript rules)

There is no test runner configured yet.

## Architecture

- **App Router**: pages/layouts live under `app/`. `app/layout.tsx` defines the root HTML shell and loads the Geist Sans/Mono fonts via `next/font/google`. `app/globals.css` holds global/Tailwind styles.
- **Styling**: Tailwind CSS v4 via `@tailwindcss/postcss` (see `postcss.config.mjs`); no `tailwind.config` file is needed for v4's CSS-based config.
- **Path alias**: `@/*` maps to the project root (`tsconfig.json`).
- **TypeScript**: `strict` mode is on.

## Important: Next.js version

`package.json` pins `next@16.2.10`, a version newer than most training data. Per `AGENTS.md`, breaking changes vs. the Next.js you may be familiar with are possible — consult `node_modules/next/dist/docs/` (mirrors the official docs, organized into `01-app`, `02-pages`, `03-architecture`, `04-community`) before relying on remembered APIs or conventions, and watch for deprecation notices.

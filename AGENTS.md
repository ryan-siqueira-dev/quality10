# AGENTS.md

npm-workspaces monorepo (pt-BR domain: car wash management). `README.md` covers quickstart;
`docs/` has the real detail (architecture, whatsapp, ocr, reports, security, deploy).

## Commands

- **Build `packages/shared` first, always**: it publishes `dist/` and `apps/web/lib/shared.ts`
  imports `packages/shared/dist/*.js` directly — nothing else typechecks, tests, or builds without it.
  Re-run after any change in `packages/shared`:
  ```bash
  npm install && npm run build:shared
  ```
- Verification order matches CI (`.github/workflows/ci.yml`):
  `npm run build:shared && npm run lint && npm run typecheck && npm test && npm run build`
- Run a single test file (verified):
  ```bash
  npm test --workspace=packages/shared -- test/plate.test.ts
  npm test --workspace=apps/whatsapp-worker -- test/ingest.test.ts
  ```
  Each workspace has its own Vitest. Tests do not use a database, external network or real
  WhatsApp sends; existing HTTP tests bind to loopback. Never write a test that touches the network.
- DB tests are pgTAP, separate from Vitest (needs Docker):
  ```bash
  npx supabase start && npx supabase db reset && npx supabase test db   # supabase/tests/*.test.sql
  ```
- `npm run setup:local` generates per-app env files from `npx supabase status -o env`; run it only
  after `npx supabase start`. Dev servers: `npm run dev:web` / `dev:worker` / `dev:ocr`
  (see README for ports and the ingestion simulator).

## Structure

- `apps/web` — Next.js 16 App Router + Tailwind 4. Auth/role gating lives in `apps/web/proxy.ts`
  (Next 16's name for middleware) and `lib/access.ts`.
- `apps/whatsapp-worker` — persistent Node process: outbox sender, message ingestion (simulator and
  Baileys share `ingest.ts`), OCR and optional Gemini interpretation jobs. Not serverless.
- `apps/ocr-service` — Fastify wrapper around the OCR engine (stable `POST /ocr/plate` contract).
- `packages/shared` — pure domain (plates, delivery-time extraction, message association, reports,
  dates) plus the OCR engine (`src/ocr`). Logic used by more than one app goes here.
- `supabase/migrations` — schema source of truth. State transitions and writes go through
  `SECURITY DEFINER` RPCs (`mark_vehicle_ready`, `transition_vehicle`, ...) so state change + outbox
  enqueue stay atomic; outbox rows are protected by a unique `idempotency_key`. Photos live in
  Storage buckets, never in columns.

## Gotchas

- `@quality10/shared` entrypoints matter: `.` is browser-safe (pure); `./node` pulls in
  sharp/tesseract.js and `node:crypto`; `./ocr` is the engine. Web code must never import
  `./node` or `./ocr` — native modules break the Next bundle.
- Env loading differs per app: worker and ocr-service load `.env` from their own directory, then the
  repo root (`src/load-env.ts`); web uses `apps/web/.env.local` via Next. `setup:local` writes all three.
- Lint: `@typescript-eslint/no-explicit-any` is an **error**. Web lints only `app components lib`
  (a new top-level dir is silently unlinted) and ignores `apps/web/components/ui/**` (shadcn).
- WhatsApp defaults to simulation. Real sends require **both** `WHATSAPP_MODE=real` and
  `WHATSAPP_ALLOW_REAL_SEND=true`; session state is in `WHATSAPP_AUTH_DIR` (`.wa-auth*`).
- OCR must return `plate: null` when it can't read a plate — never invent one. Low confidence sets
  `needs_review` for manual confirmation. Worker `OCR_MODE`: `internal` | `service` | `gemini`.
- All period math uses `America/Sao_Paulo` via `date-fns-tz`; pt-BR inputs include time formats like
  `16h30` and plate formats Mercosul `ABC1D23` / old `ABC1234`.
- With `MESSAGE_INTERPRETATION_ENABLED=true`, Gemini first interprets text and only receives the
  image unless every text proposal has a valid plate, full VIN, or VIN suffix of 4–8 characters
  present in the current text. Treat results as proposals: validate source keys and identifiers; never
  invent them. New upserts create separate wash entries, including without identification or with
  only a partial suffix (`needs_review`); `ready` targets existing entries and ambiguous matches require review. See
  `docs/whatsapp.md` and `supabase/migrations/20261105210854_text_first_interpretation.sql`.
- `vehicles.vin_suffix` permits 4–8 characters; repeated full VINs may belong to separate wash
  entries. Do not assume VIN or suffix uniquely identifies an entry. The VIN correction RPC has its
  own duplicate check; manual creation from the panel is disabled.
- Deploys: web on Vercel (root `apps/web`, builds `packages/shared` first), DB on Supabase, and
  the active worker on this PC as systemd user service `quality10-worker-local.service`, running
  continuously while the PC is on. It uses this checkout and built `apps/whatsapp-worker/dist`;
  rebuilding and restarting changes the live worker. The checked-in OCI units are legacy examples.
  See `docs/deploy.md`; do not `supabase config push` — it can overwrite production Auth settings.

## Conventions

- Commits follow conventional-commit style with scope (`fix(worker): ...`, `feat(viewer): ...`).
- CI runs on PRs and pushes to `master`; it fails on any lint/typecheck/test/build/pgTAP error.
- Never commit real env values (`.env*` is gitignored; only `*.env.example` files are tracked).

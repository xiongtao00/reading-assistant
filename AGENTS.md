# AGENTS.md

## Purpose

Deliver Reading Assistant features against
`docs/implementation/reading-multiplatform-plan-2026-10-31.md` and its acceptance
criteria. Keep implementation status factual; a scaffold or browser test is
not evidence of native support.

## Scope

- `apps/next-app`: Web reader, account UI, cloud APIs and payments.
- `apps/reader-client`: independently bundled React reader for installed apps.
- `apps/mobile`: Capacitor iPhone/iPad project.
- `apps/desktop`: Tauri macOS project.
- `libs/reading`: shared models, parsing, persistence and synchronization.
- `libs/reading-ui`: shared React workspace, viewers, cards and styles.
- Nuxt/TanStack remain compatibility applications. Do not build duplicate
  readers there. Shared infrastructure changes must preserve their typechecks.

## Product Rules

1. Guests may browse files/URLs, their directory and zoom. Reading results,
   AI and sync require login, checked in both UI/domain and APIs.
2. Original files and all reading data stay on device by default. Explicit
   per-document sync modes control uploads. Cloud AI transmission is separate.
3. Never show cards/marks/progress for a file without its verified local
   original. Use SHA-256 bytes for identity; filenames are not identity.
4. Keep accounts and guest workspaces isolated. Do not fabricate sessions or
   store native bearer credentials in browser localStorage.
5. Stopping sync and deleting cloud data are distinct. Keep local copies;
   cloud deletion is recoverable for 30 days.
6. Preserve source version and citation identity. Conflicts must not silently
   discard drafts or attach citations to changed text.
7. Native resources must come from `reader-client/dist`, never `.next`.

## Delivery Workflow

1. Define acceptance scenarios in `tests/e2e/TEST-CATALOG.md` before coding.
2. Put domain logic in `libs/*`, defaults in `config/*`, and keep API adapters
   thin. Validate input, ownership, origin, payload size and permissions.
3. Add user-facing strings to English i18n first, mirror Chinese keys, then
   consume translation values. Follow local `libs/*/AGENTS.md` instructions.
4. Walk through the actual UI, then write meaningful tests against its DOM.
   Use Playwright when agent-browser is unavailable and record that choice.
5. Run related tests, typecheck and production builds. Verify Next and the
   standalone reader when changing shared UI. Test real Apple hosts/devices
   for native login, file access, offline start, PDF selection, sharing and IME.
6. Record exact results, warnings and external blockers in the implementation
   plan. Never claim full native acceptance from Chromium tests.

## Verification Commands

```sh
pnpm test
pnpm --filter @reading-assistant/next-app typecheck
pnpm --filter @reading-assistant/reader-client typecheck
pnpm --filter @reading-assistant/nuxt-app typecheck
pnpm --filter @reading-assistant/tanstack-app typecheck
pnpm --filter @reading-assistant/next-app exec next build --webpack
pnpm build:reader
pnpm exec playwright test --config=tests/e2e/playwright.config.ts <related-specs>
pnpm test:e2e:reader
pnpm --filter @reading-assistant/mobile sync:ios
```

Apple compilation additionally requires full Xcode and Rust/Cargo for Tauri.
The `reader-platforms.yml` workflow checks unsigned native compilation; release
signing, notarization, real-device testing and payment reconciliation are
separate acceptance requirements.

## Payments And Storage

Reuse existing auth/payment/storage abstractions before adding providers or
configuration. Validate webhook signatures, idempotency, refunds, transaction
labels and ownership. Do not create live products or enable charges without
user-confirmed products/prices. Keep secrets out of logs and client bundles.
Use `env.example` for genuinely new environment variables only.

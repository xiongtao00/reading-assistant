# Reading Assistant

A reading workspace for PDF, EPUB, DOCX, Markdown, TXT and web pages. The first release targets Web, macOS, iPhone and iPad with a shared React reader.

[中文](./README.md) · [Implementation plan](./docs/implementation/reading-multiplatform-plan-2026-10-31.md) · [Development instructions](./AGENTS.md)

Local files and reading results stay on the device by default. Signed-in users can opt individual documents into results-only or full cloud sync. A device without the original cannot display its cards, highlights or progress. Stopping sync and deleting cloud data are separate actions; deleted cloud data has a 30-day recovery window. Guests can browse files and web pages, their contents and zoom; mutations require login.

## Development

Use Node.js 22+ and pnpm 9. Copy `env.example` to `.env` and configure the database, authentication and required services. Never commit credentials.

```sh
pnpm install
pnpm dev:next
pnpm dev:reader
```

The installed frontend is built with `pnpm build:reader`. Set `VITE_READING_API_ORIGIN` to the HTTPS backend origin and configure exact `READING_NATIVE_ORIGINS` on the server when connecting native clients. iOS uses system-browser login with one-time PKCE authorization codes and Keychain credential storage.

```sh
pnpm --filter @reading-assistant/mobile sync:ios
pnpm --filter @reading-assistant/mobile open:ios
pnpm --filter @reading-assistant/desktop dev
```

iOS requires full Xcode; macOS requires Rust and Apple development tools. Device login, sharing, offline behavior, PDF selection and input-method acceptance remain separate from browser tests. Refer to the plan for implementation status and remaining limitations.

## Verification

```sh
pnpm test
pnpm typecheck:next
pnpm --filter @reading-assistant/reader-client typecheck
pnpm --filter @reading-assistant/next-app exec next build --webpack
pnpm build:reader
pnpm test:e2e:reader
```

`apps/next-app` hosts Web and cloud APIs. `apps/reader-client` bundles the standalone frontend; `apps/mobile` and `apps/desktop` contain native hosts. `libs/reading` and `libs/reading-ui` contain shared reader logic and UI. Authentication, database and object storage remain in their respective libraries. Nuxt and TanStack are retained compatibility apps without duplicate readers.

Acceptance scenarios are tracked in `tests/e2e/TEST-CATALOG.md`. Payment infrastructure is retained, but products, prices, quotas and channels require confirmation before enabling sales.

# Shared Reader Client

A standalone React/Vite build of the same reading workspace used by Next.js.
It does not bundle Next.js, a server, database access, or account credentials.
Capacitor and Tauri embed `dist/`; do not point either host at `.next`.

```sh
pnpm build:reader
pnpm --filter @reading-assistant/reader-client preview
pnpm test:e2e:reader
```

The bundle includes the PDF worker, lazy parser/viewer chunks, styles and math
fonts. When served over HTTPS (or localhost), a service worker precaches only
these public resources. It never caches API responses or account data. Native
hosts serve bundled resources directly. Local originals remain in IndexedDB;
keep separate backups because browser storage can be cleared.

Current standalone entry runs as a guest: local file import, browsing, directory
and zoom work without an API. Login, URL fetching, AI and synchronization need a
configured backend and the native authentication adapter; those integrations
remain outstanding. Do not substitute a fabricated account or persist bearer
tokens in browser storage to bypass this requirement.

Set `VITE_READING_API_ORIGIN=https://your-backend.example` at build time to route
bundled `/api/reading/*` requests to the backend. Only a bare HTTPS origin is
accepted. Requests omit browser cookies and never send the native bearer to
other origins or non-reading endpoints. Public assets and local blob URLs
remain local. The backend must explicitly allow the native origin through its
CORS policy; this setting alone does not establish native network connectivity.
Configure backend `READING_NATIVE_ORIGINS` with exact origins, for example
`capacitor://localhost,tauri://localhost,http://tauri.localhost`. The middleware
limits CORS to reading endpoints and the mobile code exchange, rejects unknown
methods/headers, and does not enable cross-origin cookies. Cross-origin reading
writes must additionally carry a bearer credential and pass the route's normal
authentication and ownership checks.

Verified in Chromium: TXT/PDF import and reload, cold reload while offline,
local original recovery, and no API requests. This does not verify WKWebView,
macOS native behavior, PDF touch selection, system sharing or IME composition.

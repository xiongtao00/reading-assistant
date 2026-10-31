# Reading Assistant Desktop

Tauri 2 host for the standalone shared React reader on macOS 15 or newer.
The Tauri configuration builds and embeds `apps/reader-client/dist`; it does
not depend on a running Next.js server or the `.next` build directory.

```sh
pnpm --filter @reading-assistant/desktop dev
pnpm --filter @reading-assistant/desktop build
```

Install Rust/Cargo and full Xcode before building. Dev starts the standalone
Vite client on port 7004. CI compiles the native binary without creating a
signed distributable; release signing and notarization need separate secrets.

The shared client build and Chromium offline/local-file tests pass locally.
Rust/Cargo and full Xcode are absent on the current development machine, so the
Tauri binary has not been compiled here. The selected-file adapter now uses the
official dialog/filesystem plugins, with main-window capabilities limited to
opening and reading selected files. Format and size are checked before reading,
and the size is checked again after reading. Four mocked-plugin tests and the
shared client production build pass; they do not prove native permission grants.
Native drag/drop events, system sharing,
secure login credentials/callback, and actual macOS PDF/IME behavior still need
implementation and native verification. The standalone entry currently runs
as a guest and cannot use account/cloud operations without the native auth and
backend adapters.

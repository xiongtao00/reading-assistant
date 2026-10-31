# Reading Assistant Mobile

Capacitor 7 host for the independently bundled React reader, targeting iPhone
and iPad on iOS/iPadOS 18 or newer. `ios/` contains the Xcode project and Swift
Package Manager dependencies. CocoaPods is not required.

```sh
pnpm install --frozen-lockfile
pnpm --filter @reading-assistant/mobile sync:ios
pnpm --filter @reading-assistant/mobile open:ios
```

`sync:ios` builds `apps/reader-client/dist` before copying resources and updating
native plugins. Open the generated App scheme in full Xcode, select a signing
team for device builds, and configure the production bundle identifier before
release. The CI workflow compiles an unsigned simulator build.

The project registers the `readingassistant://` callback scheme and forwards
both URL opens and universal-link activities to Capacitor's app delegate. The
server's mobile login flow must use an allowlisted callback such as
`readingassistant://auth/callback`; arbitrary callback URLs must be rejected.
The shared reader listens for the host `appUrlOpen` event, validates the
callback host/path and a pending OAuth `state`, then hands the short-lived
credential to the Keychain-backed adapter. The native host must dispatch that
event after receiving the URL (the Capacitor App plugin or an equivalent
bridge is required); it must never put the credential in a URL other than the
registered callback or in browser storage.

The native project is generated and `cap sync ios` passes locally. Full Xcode
is absent on the current development machine, so simulator/device builds have
not been executed here. The shared standalone entry currently supports guest
local reading; native login callback, secure credentials, sharing extension and
real touch/PDF/IME regression remain required before release.

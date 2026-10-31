# Reading Assistant Share Extension

`ShareViewController.swift` is the source for the iOS Share Extension target.
The Xcode project contains the `ReadingShareExtension` app-extension target,
its host dependency and Embed App Extensions build phase. Both targets use
the `group.com.readingassistant.app` entitlement. Configure matching signing
profiles and register that App Group in the Apple developer account before
device installation. The custom URL scheme is present in the host
`Info.plist`. The extension copies one supported local item to the shared
container and opens `readingassistant://share/?file=file://...`; the shared
Capacitor adapter validates and imports that event.

The project plist syntax and target/dependency/embed/configuration references
have been checked. The current machine only has Command Line Tools, so target
compilation and extension-to-host launching remain unverified Xcode/device
checks. In particular, do not assume `NSExtensionContext.open` is supported by
every share host; device testing must establish the supported handoff behavior.

# Reading Assistant Share Extension

`ShareViewController.swift` is the source for the iOS Share Extension target.
Create an app-extension target named `ReadingShareExtension` in Xcode with
these files, enable the `group.com.readingassistant.app` App Group on both the
host and extension, and register the custom URL scheme already present in the
host `Info.plist`. The extension copies one supported local item to the shared
container and opens `readingassistant://share/?file=file://...`; the shared
Capacitor adapter validates and imports that event.

The repository includes the source and plist so CI or a future signed Xcode
workflow can create the target deterministically. The current machine only
has Command Line Tools, so target compilation remains a device/Xcode check.

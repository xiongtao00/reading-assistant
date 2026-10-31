import MobileCoreServices
import UIKit
import UniformTypeIdentifiers

/// Minimal share extension receiver. The Xcode target should use the same
/// app-group entitlement as the host and pass the resulting file URL back to
/// the app through the registered `readingassistant://share` scheme.
final class ShareViewController: UIViewController {
    private let appGroup = "group.com.readingassistant.app"

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        handleItems()
    }

    private func handleItems() {
        guard let item = extensionContext?.inputItems.first as? NSExtensionItem,
              let provider = item.attachments?.first else { finish(); return }
        let candidates: [UTType] = [.pdf, .epub, .plainText, .utf8PlainText, .text, .data]
        guard let type = candidates.first(where: { provider.hasItemConformingToTypeIdentifier($0.identifier) }) else { finish(); return }
        provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { [weak self] url, error in
            guard let self, let url, error == nil else { self?.finish(); return }
            do {
                let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: self.appGroup)
                guard let container else { self.finish(); return }
                let directory = container.appendingPathComponent("Incoming", isDirectory: true)
                let values = try url.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
                guard values.isRegularFile == true, let size = values.fileSize, size <= 50 * 1024 * 1024 else { self.finish(); return }
                try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
                let destination = directory.appendingPathComponent(UUID().uuidString).appendingPathExtension(url.pathExtension)
                try FileManager.default.copyItem(at: url, to: destination)
                var components = URLComponents(string: "readingassistant://share/")!
                components.queryItems = [
                    URLQueryItem(name: "file", value: destination.absoluteString),
                    URLQueryItem(name: "name", value: url.lastPathComponent),
                    URLQueryItem(name: "type", value: type.preferredMIMEType),
                ]
                DispatchQueue.main.async { self.extensionContext?.open(components.url!, completionHandler: { _ in self.finish() }) }
            } catch { self.finish() }
        }
    }

    private func finish() { DispatchQueue.main.async { self.extensionContext?.completeRequest(returningItems: nil) } }
}

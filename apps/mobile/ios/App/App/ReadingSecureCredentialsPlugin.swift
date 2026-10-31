import Capacitor
import Security

@objc(ReadingSecureCredentialsPlugin)
public class ReadingSecureCredentialsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ReadingSecureCredentialsPlugin"
    public let jsName = "ReadingSecureCredentials"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readSharedFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pendingSharedInputs", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ackSharedInput", returnType: CAPPluginReturnPromise),
    ]

    private func shareInbox() -> URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.com.readingassistant.app")?
            .appendingPathComponent("PendingShares", isDirectory: true)
    }

    @objc func pendingSharedInputs(_ call: CAPPluginCall) {
        guard let directory = shareInbox() else { call.reject("share_inbox_unavailable"); return }
        do {
            guard FileManager.default.fileExists(atPath: directory.path) else { call.resolve(["items": []]); return }
            let files = try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.creationDateKey])
                .filter { $0.pathExtension == "json" && UUID(uuidString: $0.deletingPathExtension().lastPathComponent) != nil }
                .sorted { ((try? $0.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast) < ((try? $1.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast) }
            var items: [[String: String]] = []
            for file in files.prefix(16) {
                do {
                    let values = try file.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey, .isSymbolicLinkKey])
                    guard values.isRegularFile == true, values.isSymbolicLink != true, let size = values.fileSize, size <= 8192 else { try? FileManager.default.removeItem(at: file); continue }
                    let data = try Data(contentsOf: file)
                    guard data.count <= 8192, let item = try JSONSerialization.jsonObject(with: data) as? [String: String], let url = item["url"] else { try? FileManager.default.removeItem(at: file); continue }
                    items.append(["id": file.deletingPathExtension().lastPathComponent, "url": url])
                } catch { try? FileManager.default.removeItem(at: file) }
            }
            call.resolve(["items": items])
        } catch { call.reject("share_inbox_read_failed") }
    }

    @objc func ackSharedInput(_ call: CAPPluginCall) {
        guard let raw = call.getString("id"), UUID(uuidString: raw) != nil, let directory = shareInbox() else { call.reject("invalid_shared_input"); return }
        do {
            let file = directory.appendingPathComponent(raw).appendingPathExtension("json")
            if FileManager.default.fileExists(atPath: file.path) {
                // Only discard extension-owned bytes after the JS recipient has
                // received them. Never follow a manifest to an arbitrary path.
                if let data = try? Data(contentsOf: file),
                   let item = (try? JSONSerialization.jsonObject(with: data)) as? [String: String],
                   let rawUrl = item["url"], let components = URLComponents(string: rawUrl),
                   components.scheme == "readingassistant", components.host == "share",
                   let source = components.queryItems?.first(where: { $0.name == "file" })?.value,
                   let sourceUrl = URL(string: source), sourceUrl.isFileURL {
                    let incoming = directory.deletingLastPathComponent().appendingPathComponent("Incoming", isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
                    let original = sourceUrl.resolvingSymlinksInPath().standardizedFileURL
                    if original.deletingLastPathComponent() == incoming { try? FileManager.default.removeItem(at: original) }
                }
                try FileManager.default.removeItem(at: file)
            }
            call.resolve()
        } catch { call.reject("share_inbox_ack_failed") }
    }

    @objc func readSharedFile(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw), url.isFileURL,
              let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.com.readingassistant.app") else {
            call.reject("invalid_shared_file"); return
        }
        let incoming = container.appendingPathComponent("Incoming", isDirectory: true).resolvingSymlinksInPath().standardizedFileURL
        let file = url.resolvingSymlinksInPath().standardizedFileURL
        // Deep links are untrusted: only the extension's shared inbox is readable.
        guard file.deletingLastPathComponent() == incoming else { call.reject("invalid_shared_file"); return }
        do {
            let values = try file.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
            guard values.isRegularFile == true, let size = values.fileSize, size <= 50 * 1024 * 1024 else {
                call.reject("invalid_shared_file"); return
            }
            let data = try Data(contentsOf: file)
            guard data.count <= 50 * 1024 * 1024 else { call.reject("invalid_shared_file"); return }
            call.resolve(["data": data.base64EncodedString()])
        } catch { call.reject("shared_file_read_failed") }
    }

    @objc func save(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), ["mobile-reading-credential", "mobile-reading-identity"].contains(key), let value = call.getString("value"), !value.isEmpty, value.utf8.count <= 16384 else { call.reject("invalid_credentials"); return }
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "com.readingassistant.credentials", kSecAttrAccount as String: key]
        let attributes: [String: Any] = [kSecValueData as String: Data(value.utf8), kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        let status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            var item = query
            item.merge(attributes) { _, new in new }
            guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { call.reject("keychain_write_failed"); return }
        } else if status != errSecSuccess {
            call.reject("keychain_write_failed"); return
        }
        call.resolve()
    }

    @objc func load(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), ["mobile-reading-credential", "mobile-reading-identity"].contains(key) else { call.reject("invalid_credentials"); return }
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "com.readingassistant.credentials", kSecAttrAccount as String: key, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var result: AnyObject?; let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { call.resolve(["value": NSNull()]); return }
        guard status == errSecSuccess, let data = result as? Data, let value = String(data: data, encoding: .utf8) else { call.reject("keychain_read_failed"); return }
        call.resolve(["value": value])
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), ["mobile-reading-credential", "mobile-reading-identity"].contains(key) else { call.reject("invalid_credentials"); return }
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "com.readingassistant.credentials", kSecAttrAccount as String: key]
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { call.reject("keychain_delete_failed"); return }
        call.resolve()
    }
}

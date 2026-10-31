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
    ]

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
        guard let key = call.getString("key"), !key.isEmpty, let value = call.getString("value") else { call.reject("invalid_credentials"); return }
        let query: [String: Any] = [kSecClass as String: kSecClass, kSecAttrService as String: "com.readingassistant.credentials", kSecAttrAccount as String: key]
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
        guard let key = call.getString("key"), !key.isEmpty else { call.reject("invalid_credentials"); return }
        let query: [String: Any] = [kSecClass as String: kSecClass, kSecAttrService as String: "com.readingassistant.credentials", kSecAttrAccount as String: key, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var result: AnyObject?; let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { call.resolve(["value": NSNull()]); return }
        guard status == errSecSuccess, let data = result as? Data, let value = String(data: data, encoding: .utf8) else { call.reject("keychain_read_failed"); return }
        call.resolve(["value": value])
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else { call.reject("invalid_credentials"); return }
        let query: [String: Any] = [kSecClass as String: kSecClass, kSecAttrService as String: "com.readingassistant.credentials", kSecAttrAccount as String: key]
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { call.reject("keychain_delete_failed"); return }
        call.resolve()
    }
}

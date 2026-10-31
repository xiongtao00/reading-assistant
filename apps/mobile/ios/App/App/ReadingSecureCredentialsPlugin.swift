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
    ]

    @objc func save(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty, let value = call.getString("value") else { call.reject("invalid_credentials"); return }
        let query: [String: Any] = [kSecClass as String: kSecClass, kSecAttrService as String: "com.readingassistant.credentials", kSecAttrAccount as String: key]
        SecItemDelete(query as CFDictionary)
        var item = query; item[kSecValueData as String] = Data(value.utf8)
        guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { call.reject("keychain_write_failed"); return }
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

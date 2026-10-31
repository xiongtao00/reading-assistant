use tauri::Manager;
use tauri_plugin_fs::FsExt;

fn credential_entry(key: &str) -> Result<keyring::Entry, String> {
    if !matches!(key, "mobile-reading-credential" | "mobile-reading-identity") {
        return Err("invalid_credential_key".into());
    }
    keyring::Entry::new("com.readingassistant.credentials", key)
        .map_err(|_| "keychain_unavailable".into())
}

#[tauri::command]
fn save_reading_credential(key: String, value: String) -> Result<(), String> {
    if value.is_empty() || value.len() > 16384 {
        return Err("invalid_credential".into());
    }
    credential_entry(&key)?.set_password(&value).map_err(|_| "keychain_write_failed".into())
}

#[tauri::command]
fn load_reading_credential(key: String) -> Result<Option<String>, String> {
    match credential_entry(&key)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err("keychain_read_failed".into()),
    }
}

#[tauri::command]
fn remove_reading_credential(key: String) -> Result<(), String> {
    match credential_entry(&key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(_) => Err("keychain_delete_failed".into()),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![save_reading_credential, load_reading_credential, remove_reading_credential])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                let scope = window.app_handle().fs_scope();
                for path in paths {
                    if path.is_file() {
                        let _ = scope.allow_file(path);
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Reading Assistant");
}

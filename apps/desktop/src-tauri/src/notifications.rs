use serde::{Deserialize, Serialize};
use tauri::AppHandle;
use tauri_plugin_notification::NotificationExt;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NotificationClickPayload {
    pub kind: String,
    pub channel_id: Option<String>,
    pub community_id: Option<String>,
    pub message_id: Option<String>,
}

pub fn init_windows_aumid() {
    #[cfg(target_os = "windows")]
    win_toast::init_aumid();
}

pub fn show_os_notification(
    app: &AppHandle,
    title: String,
    body: String,
    payload: Option<NotificationClickPayload>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        if win_toast::show_winrt_toast(app, &title, &body, payload).is_ok() {
            return Ok(());
        }
    }

    #[cfg(not(target_os = "windows"))]
    let _ = payload;

    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| format!("Failed showing OS notification: {e}"))
}

#[cfg(target_os = "windows")]
mod win_toast {
    use std::collections::VecDeque;
    use std::sync::{Mutex, OnceLock};

    use tauri::{AppHandle, Emitter, Manager};
    use windows::{
        Data::Xml::Dom::XmlDocument,
        Foundation::TypedEventHandler,
        UI::Notifications::{ToastActivatedEventArgs, ToastNotification, ToastNotificationManager},
        Win32::System::Registry::{
            HKEY, HKEY_CURRENT_USER, KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ, RegCloseKey,
            RegCreateKeyExW, RegSetValueExW,
        },
        Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID,
    };
    use windows_core::{HSTRING, IInspectable, PCWSTR, w};

    use super::NotificationClickPayload;

    const VEKKO_AUMID: &str = "org.voxchat.desktop.experimental";
    const MAX_LIVE_TOASTS: usize = 12;

    static ACTIVE_TOASTS: OnceLock<Mutex<VecDeque<ToastNotification>>> = OnceLock::new();

    fn escape_xml(input: &str) -> String {
        let mut out = String::with_capacity(input.len());
        for ch in input.chars() {
            match ch {
                '&' => out.push_str("&amp;"),
                '<' => out.push_str("&lt;"),
                '>' => out.push_str("&gt;"),
                '"' => out.push_str("&quot;"),
                '\'' => out.push_str("&apos;"),
                _ => out.push(ch),
            }
        }
        out
    }

    pub fn init_aumid() {
        unsafe {
            let _ = SetCurrentProcessExplicitAppUserModelID(w!("org.voxchat.desktop.experimental"));
            let subkey = w!("Software\\Classes\\AppUserModelId\\org.voxchat.desktop.experimental");
            let mut hkey = HKEY::default();
            if RegCreateKeyExW(
                HKEY_CURRENT_USER,
                subkey,
                Some(0),
                PCWSTR::null(),
                REG_OPTION_NON_VOLATILE,
                KEY_WRITE,
                None,
                &mut hkey,
                None,
            )
            .is_ok()
            {
                let display_name: Vec<u16> = "Vekko Chat\0".encode_utf16().collect();
                let bytes = std::slice::from_raw_parts(
                    display_name.as_ptr().cast::<u8>(),
                    display_name.len() * 2,
                );
                let _ = RegSetValueExW(hkey, w!("DisplayName"), Some(0), REG_SZ, Some(bytes));
                let _ = RegCloseKey(hkey);
            }
        }
    }

    pub fn show_winrt_toast(
        app: &AppHandle,
        title: &str,
        body: &str,
        payload: Option<NotificationClickPayload>,
    ) -> windows_core::Result<()> {
        let xml_text = format!(
            "<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual></toast>",
            escape_xml(title),
            escape_xml(body),
        );
        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from(xml_text))?;
        let toast = ToastNotification::CreateToastNotification(&doc)?;

        let app_handle = app.clone();
        let handler = TypedEventHandler::<ToastNotification, IInspectable>::new(
            move |_sender, args: windows_core::Ref<'_, IInspectable>| {
                let _ = args
                    .as_ref()
                    .and_then(|a| windows_core::Interface::cast::<ToastActivatedEventArgs>(a).ok());
                if let Some(window) = app_handle.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
                if let Some(ref click_payload) = payload {
                    let _ = app_handle.emit("vox://notification-clicked", click_payload);
                }
                Ok(())
            },
        );
        toast.Activated(&handler)?;

        let notifier =
            ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(VEKKO_AUMID))?;
        notifier.Show(&toast)?;

        let store = ACTIVE_TOASTS.get_or_init(|| Mutex::new(VecDeque::new()));
        if let Ok(mut queue) = store.lock() {
            queue.push_back(toast);
            while queue.len() > MAX_LIVE_TOASTS {
                queue.pop_front();
            }
        }
        Ok(())
    }
}

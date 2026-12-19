use std::sync::atomic::Ordering;

use serde::Serialize;
use tauri::{
    AppHandle, Emitter, Manager,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

use crate::DesktopState;

#[derive(Debug, Clone, Serialize)]
pub struct HotkeyActionEvent {
    pub action: String,
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn init_tray(app: &AppHandle) -> Result<(), String> {
    let show_item = MenuItem::with_id(app, "tray_show", "Show Vekko", true, None::<&str>)
        .map_err(|e| format!("Failed creating tray item: {e}"))?;
    let mute_item = MenuItem::with_id(app, "tray_mute", "Toggle Mute", true, None::<&str>)
        .map_err(|e| format!("Failed creating tray item: {e}"))?;
    let deafen_item = MenuItem::with_id(app, "tray_deafen", "Toggle Deafen", true, None::<&str>)
        .map_err(|e| format!("Failed creating tray item: {e}"))?;
    let sep = PredefinedMenuItem::separator(app)
        .map_err(|e| format!("Failed creating tray separator: {e}"))?;
    let quit_item = MenuItem::with_id(app, "tray_quit", "Quit Vekko", true, None::<&str>)
        .map_err(|e| format!("Failed creating tray item: {e}"))?;

    let menu = Menu::with_items(
        app,
        &[&show_item, &mute_item, &deafen_item, &sep, &quit_item],
    )
    .map_err(|e| format!("Failed building tray menu: {e}"))?;

    let mut builder = TrayIconBuilder::with_id("vekko-tray")
        .tooltip("Vekko Chat Experimental")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "tray_show" => show_main_window(app),
            "tray_mute" => {
                let _ = app.emit(
                    "vox://hotkey-action",
                    HotkeyActionEvent {
                        action: String::from("toggle_mute"),
                    },
                );
            }
            "tray_deafen" => {
                let _ = app.emit(
                    "vox://hotkey-action",
                    HotkeyActionEvent {
                        action: String::from("toggle_deafen"),
                    },
                );
            }
            "tray_quit" => {
                let state = app.state::<DesktopState>();
                state.quitting.store(true, Ordering::SeqCst);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(window) = app.get_webview_window("main") {
                    if window.is_visible().unwrap_or(true) {
                        let _ = window.set_focus();
                    } else {
                        show_main_window(app);
                    }
                }
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder
        .build(app)
        .map_err(|e| format!("Failed initializing system tray: {e}"))?;

    Ok(())
}

#[cfg(target_os = "windows")]
pub fn set_launch_on_boot(enabled: bool) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

    if enabled {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Failed resolving Vekko executable path: {e}"))?;
        let quoted = format!("\"{}\"", exe.display());
        let output = std::process::Command::new("reg")
            .args([
                "add",
                RUN_KEY,
                "/v",
                "Vekko Chat Experimental",
                "/t",
                "REG_SZ",
                "/d",
                &quoted,
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Failed running reg.exe: {e}"))?;
        if !output.status.success() {
            return Err(format!(
                "Failed enabling launch on boot: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            ));
        }
    } else {
        let _ = std::process::Command::new("reg")
            .args(["delete", RUN_KEY, "/v", "Vekko Chat Experimental", "/f"])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
    Ok(())
}

#[cfg(target_os = "linux")]
pub fn set_launch_on_boot(enabled: bool) -> Result<(), String> {
    let config_dir = std::env::var_os("XDG_CONFIG_HOME")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".config")))
        .ok_or_else(|| String::from("Could not resolve user config directory."))?;
    let autostart_dir = config_dir.join("autostart");
    let desktop_file = autostart_dir.join("vox-experimental.desktop");

    if enabled {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Failed resolving Vekko executable path: {e}"))?;
        std::fs::create_dir_all(&autostart_dir)
            .map_err(|e| format!("Failed creating autostart directory: {e}"))?;
        let contents = format!(
            "[Desktop Entry]\nType=Application\nName=Vekko Chat\nExec=\"{}\"\nX-GNOME-Autostart-enabled=true\n",
            exe.display()
        );
        std::fs::write(&desktop_file, contents)
            .map_err(|e| format!("Failed writing autostart entry: {e}"))?;
    } else if desktop_file.exists() {
        let _ = std::fs::remove_file(&desktop_file);
    }
    Ok(())
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
pub fn set_launch_on_boot(_enabled: bool) -> Result<(), String> {
    Err(String::from(
        "Launch on startup is currently managed via System Settings on macOS.",
    ))
}

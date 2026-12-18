use std::{collections::HashSet, time::Duration};

use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};

static PTT_GENERATION: AtomicU64 = AtomicU64::new(0);

fn release_current(generation: &AtomicU64, expected: u64) -> bool {
    generation.load(Ordering::SeqCst) == expected
}

#[test]
fn repeated_press_invalidates_delayed_release() {
    let counter = AtomicU64::new(1);
    assert!(release_current(&counter, 1));
    counter.fetch_add(1, Ordering::SeqCst);
    assert!(!release_current(&counter, 1));
}
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::{DesktopState, tray::HotkeyActionEvent};

#[derive(Debug, Clone, Serialize)]
struct PttStateEvent {
    active: bool,
}

fn normalize_shortcut(raw: Option<&str>) -> Option<String> {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

pub struct ValidatedShortcuts {
    pub ptt: Option<Shortcut>,
    pub mute: Option<Shortcut>,
    pub deafen: Option<Shortcut>,
}

pub fn validate_shortcut_set(
    ptt: Option<&str>,
    mute: Option<&str>,
    deafen: Option<&str>,
) -> Result<ValidatedShortcuts, String> {
    let mut seen = HashSet::new();

    let parse_one = |label: &str,
                     raw: Option<&str>,
                     seen: &mut HashSet<String>|
     -> Result<Option<Shortcut>, String> {
        let Some(text) = normalize_shortcut(raw) else {
            return Ok(None);
        };
        let key = text.to_ascii_lowercase();
        if !seen.insert(key) {
            return Err(format!(
                "Shortcut '{text}' for {label} duplicates another global hotkey."
            ));
        }
        let parsed: Shortcut = text
            .parse()
            .map_err(|e| format!("Invalid {label} shortcut '{text}': {e}"))?;
        Ok(Some(parsed))
    };

    let ptt_sc = parse_one("Push-to-Talk", ptt, &mut seen)?;
    let mute_sc = parse_one("Toggle Mute", mute, &mut seen)?;
    let deafen_sc = parse_one("Toggle Deafen", deafen, &mut seen)?;
    Ok(ValidatedShortcuts {
        ptt: ptt_sc,
        mute: mute_sc,
        deafen: deafen_sc,
    })
}

pub fn sync_global_shortcuts(
    app: &AppHandle,
    ptt: Option<&str>,
    mute: Option<&str>,
    deafen: Option<&str>,
) -> Result<(), String> {
    let validated = validate_shortcut_set(ptt, mute, deafen)?;
    PTT_GENERATION.fetch_add(1, Ordering::SeqCst);
    app.state::<DesktopState>().media.set_ptt_active(false);
    app.emit("vox://ptt-state", PttStateEvent { active: false })
        .map_err(|e| e.to_string())?;
    let mgr = app.global_shortcut();
    let _ = mgr.unregister_all();

    if let Some(shortcut) = validated.ptt {
        mgr.on_shortcut(shortcut, move |app_handle, _shortcut, event| {
            let state = app_handle.state::<DesktopState>();
            let media = state.media.clone();
            let generation = PTT_GENERATION
                .fetch_add(1, Ordering::SeqCst)
                .wrapping_add(1);
            match event.state {
                ShortcutState::Pressed => {
                    media.set_ptt_active(true);
                    let _ = app_handle.emit("vox://ptt-state", PttStateEvent { active: true });
                }
                ShortcutState::Released => {
                    let release_delay_ms = media
                        .settings
                        .try_read()
                        .map(|s| s.ptt_release_delay_ms)
                        .unwrap_or(180);
                    if release_delay_ms == 0 {
                        media.set_ptt_active(false);
                        let _ = app_handle.emit("vox://ptt-state", PttStateEvent { active: false });
                    } else {
                        let app_clone = app_handle.clone();
                        tauri::async_runtime::spawn(async move {
                            tokio::time::sleep(Duration::from_millis(u64::from(release_delay_ms)))
                                .await;
                            if !release_current(&PTT_GENERATION, generation) {
                                return;
                            }
                            media.set_ptt_active(false);
                            let _ =
                                app_clone.emit("vox://ptt-state", PttStateEvent { active: false });
                        });
                    }
                }
            }
        })
        .map_err(|e| format!("Failed registering Push-to-Talk shortcut: {e}"))?;
    }

    if let Some(shortcut) = validated.mute {
        mgr.on_shortcut(shortcut, move |app_handle, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                let _ = app_handle.emit(
                    "vox://hotkey-action",
                    HotkeyActionEvent {
                        action: String::from("toggle_mute"),
                    },
                );
            }
        })
        .map_err(|e| format!("Failed registering Toggle Mute shortcut: {e}"))?;
    }

    if let Some(shortcut) = validated.deafen {
        mgr.on_shortcut(shortcut, move |app_handle, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                let _ = app_handle.emit(
                    "vox://hotkey-action",
                    HotkeyActionEvent {
                        action: String::from("toggle_deafen"),
                    },
                );
            }
        })
        .map_err(|e| format!("Failed registering Toggle Deafen shortcut: {e}"))?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_duplicate_and_invalid_shortcuts() {
        assert!(validate_shortcut_set(Some("F9"), Some("F10"), Some("F11")).is_ok());
        assert!(validate_shortcut_set(Some("F9"), Some("f9"), None).is_err());
        assert!(validate_shortcut_set(None, Some("NotARealKey123"), None).is_err());
    }
}

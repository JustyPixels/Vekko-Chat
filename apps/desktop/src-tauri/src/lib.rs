mod auth_client;
mod calls_client;
mod commands;
mod community_client;
mod friends_client;
mod gateway_client;
mod logging;
mod media;
mod messaging_client;
mod notifications;
mod ptt;
mod secrets;
mod storage;
mod taskbar;
mod tray;
mod updater;

use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

use tauri::Manager;
use tokio::sync::RwLock;
use tracing_appender::non_blocking::WorkerGuard;
use vox_protocol::UserProfile;

use crate::{
    auth_client::AuthHttpClient,
    gateway_client::GatewayHandle,
    media::{NativeMediaEngine, screen_capture::ScreenCaptureManager},
    storage::{ClientStorage, DesktopSettingsDto},
};

#[derive(Debug, Clone)]
pub struct ActiveSession {
    pub server_url: String,
    pub access_token: String,
    pub expires_at: std::time::SystemTime,
    pub refresh_margin_secs: u64,
    pub user: UserProfile,
}

pub struct DesktopState {
    pub log_directory: String,
    pub storage: ClientStorage,
    pub http: AuthHttpClient,
    pub session: RwLock<Option<ActiveSession>>,
    pub refresh_lock: tokio::sync::Mutex<()>,
    pub gateway: RwLock<Option<GatewayHandle>>,
    pub media: Arc<NativeMediaEngine>,
    pub screen_capture: Arc<ScreenCaptureManager>,
    pub desktop_settings: RwLock<DesktopSettingsDto>,
    pub quitting: AtomicBool,
    _log_guard: Option<WorkerGuard>,
}

pub fn wait_for_parent_pid_arg() {
    updater::wait_for_parent_pid_arg();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let log_dir = app
                .path()
                .app_log_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("vox-logs"));
            let log_directory = log_dir.to_string_lossy().to_string();

            let guard = match logging::init_logging(&log_dir) {
                Ok(guard) => Some(guard),
                Err(err) => {
                    eprintln!("Failed to initialize file logging: {err}");
                    None
                }
            };

            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("vox-data"));
            let db_path = data_dir.join("vox_client.db");

            let storage = tauri::async_runtime::block_on(ClientStorage::open(&db_path))
                .map_err(|e| std::io::Error::other(format!("SQLite init failed: {e}")))?;

            let http = AuthHttpClient::new()
                .map_err(|e| std::io::Error::other(format!("HTTP client init failed: {e}")))?;

            let initial_desktop_settings =
                tauri::async_runtime::block_on(storage.load_desktop_settings()).unwrap_or_default();

            tracing::info!(%log_directory, "vox-desktop initialized");

            let initial_voice = tauri::async_runtime::block_on(storage.voice_settings())?;
            let media = Arc::new(NativeMediaEngine::new());
            tauri::async_runtime::block_on(media.update_settings(initial_voice.clone()));
            app.manage(DesktopState {
                log_directory,
                storage,
                http,
                session: RwLock::new(None),
                refresh_lock: tokio::sync::Mutex::new(()),
                gateway: RwLock::new(None),
                media,
                screen_capture: Arc::new(ScreenCaptureManager::new()),
                desktop_settings: RwLock::new(initial_desktop_settings.clone()),
                quitting: AtomicBool::new(false),
                _log_guard: guard,
            });

            if let Err(err) = tray::init_tray(app.handle()) {
                tracing::warn!(%err, "system tray initialization skipped");
            }
            notifications::init_windows_aumid();
            taskbar::init_taskbar(app.handle());
            updater::cleanup_previous_binary();
            let keepalive_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut ticker = tokio::time::interval(std::time::Duration::from_secs(30));
                loop {
                    ticker.tick().await;
                    let state = keepalive_handle.state::<DesktopState>();
                    if state.session.read().await.is_some() {
                        let _ = commands::refresh_active_session_if_needed(&state, false).await;
                    }
                }
            });
            if let Err(e) = ptt::sync_global_shortcuts(
                app.handle(),
                if initial_voice.input_mode == "ptt" {
                    initial_voice.ptt_shortcut.as_deref()
                } else {
                    None
                },
                initial_desktop_settings.mute_shortcut.as_deref(),
                initial_desktop_settings.deafen_shortcut.as_deref(),
            ) {
                tracing::warn!(%e,"Global shortcut unavailable");
            }

            #[cfg(target_os = "windows")]
            if let Some(main_window) = app.get_webview_window("main") {
                let _ = main_window.with_webview(|platform_webview| {
                    use webview2_com::{
                        Microsoft::Web::WebView2::Win32::{
                            COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY,
                            COREWEBVIEW2_PERMISSION_KIND_CAMERA,
                            COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ,
                            COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                            COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                        },
                        PermissionRequestedEventHandler,
                    };
                    unsafe {
                        if let Ok(core) = platform_webview.controller().CoreWebView2() {
                            if let Ok(settings) = core.Settings() {
                                let _ = settings.SetAreDefaultContextMenusEnabled(false);
                                let _ = settings.SetIsStatusBarEnabled(false);
                                let _ = settings.SetIsZoomControlEnabled(false);
                            }
                            let mut token = 0i64;
                            let handler = PermissionRequestedEventHandler::create(Box::new(
                                |_sender, args| {
                                    if let Some(args) = args {
                                        let mut kind = Default::default();
                                        if args.PermissionKind(&mut kind).is_ok()
                                            && matches!(
                                                kind,
                                                COREWEBVIEW2_PERMISSION_KIND_MICROPHONE
                                                    | COREWEBVIEW2_PERMISSION_KIND_CAMERA
                                                    | COREWEBVIEW2_PERMISSION_KIND_AUTOPLAY
                                                    | COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ
                                            )
                                        {
                                            let _ =
                                                args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW);
                                        }
                                    }
                                    Ok(())
                                },
                            ));
                            let _ = core.add_PermissionRequested(&handler, &mut token);
                        }
                    }
                });
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = window.app_handle().state::<DesktopState>();
                if !state.quitting.load(Ordering::SeqCst) {
                    let minimize = state
                        .desktop_settings
                        .try_read()
                        .map(|s| s.minimize_to_tray)
                        .unwrap_or(true);
                    if minimize {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::ping_core,
            commands::wizard_get_state,
            commands::wizard_save_state,
            commands::wizard_complete,
            commands::wizard_reset,
            commands::auth_probe_server,
            commands::auth_register,
            commands::auth_verify_email,
            commands::auth_resend_verification,
            commands::auth_login,
            commands::auth_restore_session,
            commands::auth_logout,
            commands::auth_forgot_password,
            commands::auth_reset_password,
            commands::profile_update,
            commands::profile_upload_media,
            commands::profile_delete_media,
            commands::profile_fetch_media,
            commands::profile_get_public,
            commands::sessions_list,
            commands::sessions_revoke,
            commands::sessions_revoke_others,
            commands::communities_list,
            commands::communities_create,
            commands::communities_get,
            commands::communities_update,
            commands::communities_delete,
            commands::communities_leave,
            commands::channels_create,
            commands::channels_delete,
            commands::roles_create,
            commands::roles_update,
            commands::roles_delete,
            commands::members_assign_role,
            commands::members_remove_role,
            commands::members_kick,
            commands::invites_list,
            commands::invites_create,
            commands::invites_join,
            commands::gateway_connect,
            commands::gateway_disconnect,
            commands::messages_list,
            commands::messages_send,
            commands::messages_edit,
            commands::messages_delete,
            commands::messages_add_reaction,
            commands::messages_remove_reaction,
            commands::messages_send_typing,
            commands::messages_list_pins,
            commands::messages_pin,
            commands::messages_unpin,
            commands::messages_get_thread,
            commands::messages_search,
            commands::emojis_list,
            commands::emojis_upload,
            commands::emojis_delete,
            commands::emojis_fetch_image,
            commands::embeds_fetch_preview,
            commands::embeds_fetch_image,
            commands::channels_mark_read,
            commands::read_states_list,
            commands::outbox_retry,
            commands::outbox_list,
            commands::outbox_remove,
            commands::dms_list,
            commands::dms_open,
            commands::friends_list,
            commands::friends_send_request,
            commands::friends_accept_request,
            commands::friends_delete_request,
            commands::friends_remove,
            commands::blocks_add,
            commands::blocks_remove,
            commands::voice_list_devices,
            commands::voice_get_settings,
            commands::voice_update_settings,
            commands::voice_start_audio_test,
            commands::voice_stop_audio_test,
            commands::voice_set_ptt_shortcut,
            commands::voice_fetch_ice_servers,
            commands::call_start,
            commands::call_accept,
            commands::call_reject,
            commands::call_hangup,
            commands::call_set_mute,
            commands::call_set_deafen,
            commands::call_set_video_state,
            commands::call_send_offer,
            commands::call_send_answer,
            commands::call_send_ice_candidate,
            commands::voice_get_diagnostics,
            commands::voice_join_channel,
            commands::voice_leave_channel,
            commands::sfu_send_signal,
            commands::voice_set_channel_media_state,
            commands::voice_list_community_states,
            commands::call_mint_sfu_token,
            commands::voice_teardown_p2p,
            commands::attachment_upload,
            commands::attachment_fetch_inline,
            commands::attachment_fetch_media_bytes,
            commands::attachment_download,
            commands::gifs_search,
            commands::notifications_get_preferences,
            commands::notifications_update_preferences,
            commands::notifications_send_os,
            commands::window_request_attention,
            commands::screen_list_sources,
            commands::screen_start_capture,
            commands::screen_stop_capture,
            commands::desktop_get_settings,
            commands::desktop_update_settings,
            commands::desktop_update_taskbar_controls,
            commands::desktop_quit,
            commands::updater_check,
            commands::updater_install,
            commands::communities_upload_media,
            commands::communities_delete_media,
            commands::communities_fetch_media,
            commands::categories_create,
            commands::categories_update,
            commands::categories_delete,
            commands::channels_update,
            commands::channels_reorder,
            commands::bans_list,
            commands::members_ban,
            commands::members_unban,
            commands::members_timeout,
            commands::audit_logs_list,
            commands::admin_get_overview,
            commands::admin_list_audit_logs,
            commands::admin_test_smtp,
            commands::clipboard_read_files,
        ])
        .run(tauri::generate_context!())
        .unwrap_or_else(|err| {
            tracing::error!(?err, "error while running vox-desktop");
        });
}

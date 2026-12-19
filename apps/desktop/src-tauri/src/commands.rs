use base64::Engine as _;
use serde::Serialize;
use tauri::Manager;
use uuid::Uuid;
use vox_protocol::{
    AppRuntimeInfo, AttachmentDataDto, AttachmentDto, AudioDeviceListDto, AuthTokensResponse,
    BlockedUserDto, CallIceCandidateData, CallIdData, CallInviteData, CallMediaStateData,
    CallSdpData, ChannelDto, CommunityDetails, CommunityEmojiDto, CommunitySummary,
    CreateChannelRequest, CreateCommunityRequest, CreateInviteRequest, CreateMessageRequest,
    CreateRoleRequest, DmThreadDto, EditMessageRequest, ForgotPasswordRequest, FriendUserDto,
    FriendsOverviewResponse, GatewayClientFrame, GenericMessageResponse, IceServersResponse,
    InviteDto, LinkEmbedDto, LoginRequest, MarkReadRequest, MessageDto, MessagePageResponse,
    MessageSearchResponse, NotificationPreferencesDto, OpenDmRequest, OutboxMessageDto,
    PROTOCOL_VERSION, ReadStateDto, RegisterRequest, RegisterResponse, ResendVerificationRequest,
    ResetPasswordRequest, RoleDto, SendFriendRequestResponse, ServerInfoResponse, SessionSummary,
    SfuTokenResponse, ThreadResponse, UpdateCommunityRequest, UpdateProfileRequest,
    UpdateRoleRequest, UserProfile, VerifyEmailRequest, VoiceChannelActionData,
    VoiceChannelMediaStateData, VoiceChannelStateDto, VoiceDiagnosticsDto, VoiceSettingsDto,
    WizardStepState,
};

use crate::{
    ActiveSession, DesktopState, gateway_client,
    media::screen_capture::ScreenSourceDto,
    ptt,
    secrets::KeyringSecretStore,
    storage::DesktopSettingsDto,
    tray,
    updater::{self, UpdateCheckResult},
};

#[derive(Debug, Clone, Serialize)]
pub struct ServerProbeResult {
    pub server_url: String,
    pub info: ServerInfoResponse,
}

#[derive(Debug, Clone, Serialize)]
pub struct AuthSessionResult {
    pub server_url: String,
    pub user: UserProfile,
    pub session_id: Uuid,
    pub server_info: Option<ServerInfoResponse>,
}

#[must_use]
pub fn build_runtime_info(log_directory: &str) -> AppRuntimeInfo {
    AppRuntimeInfo {
        app_name: String::from("Vekko"),
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        protocol_version: PROTOCOL_VERSION,
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        media_engine_target: String::from("Native Rust Media Engine (Planned Phase 8)"),
        log_directory: log_directory.to_string(),
    }
}

#[tauri::command]
pub fn get_app_info(state: tauri::State<'_, DesktopState>) -> AppRuntimeInfo {
    build_runtime_info(&state.log_directory)
}

#[tauri::command]
pub fn ping_core() -> String {
    String::from("pong")
}

#[tauri::command]
pub async fn wizard_get_state(
    state: tauri::State<'_, DesktopState>,
) -> Result<WizardStepState, String> {
    state
        .storage
        .load_wizard_state()
        .await
        .map_err(|e| format!("Failed to load onboarding state: {e}"))
}

#[tauri::command]
pub async fn wizard_save_state(
    state: tauri::State<'_, DesktopState>,
    wizard: WizardStepState,
) -> Result<(), String> {
    state
        .storage
        .save_wizard_state(&wizard)
        .await
        .map_err(|e| format!("Failed to save onboarding state: {e}"))
}

#[tauri::command]
pub async fn wizard_complete(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    let current = state
        .storage
        .load_wizard_state()
        .await
        .map_err(|e| format!("Failed to load onboarding state: {e}"))?;

    state
        .storage
        .save_wizard_state(&WizardStepState {
            step: 7,
            completed: true,
            ..current
        })
        .await
        .map_err(|e| format!("Failed to complete onboarding: {e}"))
}

#[tauri::command]
pub async fn wizard_reset(
    state: tauri::State<'_, DesktopState>,
) -> Result<WizardStepState, String> {
    let reset = WizardStepState {
        step: 1,
        completed: false,
        server_url: None,
        pending_email: None,
    };
    state
        .storage
        .save_wizard_state(&reset)
        .await
        .map_err(|e| format!("Failed to reset onboarding: {e}"))?;
    Ok(reset)
}

#[tauri::command]
pub async fn auth_probe_server(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
) -> Result<ServerProbeResult, String> {
    let (normalized_url, info) = state.http.probe_server(&server_url).await?;
    if info.protocol_version != PROTOCOL_VERSION {
        return Err(format!(
            "Incompatible server protocol v{} (client expects v{}).",
            info.protocol_version, PROTOCOL_VERSION
        ));
    }

    state
        .storage
        .save_server_profile(&normalized_url, &info.server_name, None)
        .await
        .map_err(|e| format!("Failed to save server profile: {e}"))?;

    Ok(ServerProbeResult {
        server_url: normalized_url,
        info,
    })
}

#[tauri::command]
pub async fn auth_register(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
    request: RegisterRequest,
) -> Result<RegisterResponse, String> {
    state.http.register(&server_url, &request).await
}

async fn store_active_session(
    state: &DesktopState,
    server_url: &str,
    tokens: AuthTokensResponse,
) -> Result<AuthSessionResult, String> {
    let _guard = state.refresh_lock.lock().await;
    KeyringSecretStore::save_refresh_token(server_url, &tokens.refresh_token)?;
    let probed = state
        .http
        .probe_server(server_url)
        .await
        .ok()
        .map(|(_, info)| info);
    let server_name = probed
        .as_ref()
        .map(|i| i.server_name.as_str())
        .unwrap_or(server_url);
    let user_id_str = tokens.user.id.to_string();
    let _ = state
        .storage
        .save_server_profile(server_url, server_name, Some(&user_id_str))
        .await;

    let ttl_secs = tokens.expires_in_seconds.max(60);
    let refresh_margin_secs = (ttl_secs / 4).clamp(120, 3600);
    let expires_at = std::time::SystemTime::now() + std::time::Duration::from_secs(ttl_secs);

    let mut guard = state.session.write().await;
    *guard = Some(ActiveSession {
        server_url: server_url.to_string(),
        access_token: tokens.access_token,
        expires_at,
        refresh_margin_secs,
        user: tokens.user.clone(),
    });

    Ok(AuthSessionResult {
        server_url: server_url.to_string(),
        user: tokens.user,
        session_id: tokens.session_id,
        server_info: probed,
    })
}

#[tauri::command]
pub async fn auth_verify_email(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
    request: VerifyEmailRequest,
) -> Result<AuthSessionResult, String> {
    let tokens = state.http.verify_email(&server_url, &request).await?;
    store_active_session(&state, &server_url, tokens).await
}

#[tauri::command]
pub async fn auth_resend_verification(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
    email: String,
) -> Result<GenericMessageResponse, String> {
    state
        .http
        .resend_verification(&server_url, &ResendVerificationRequest { email })
        .await
}

#[tauri::command]
pub async fn auth_login(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
    request: LoginRequest,
) -> Result<AuthSessionResult, String> {
    let tokens = state.http.login(&server_url, &request).await?;
    store_active_session(&state, &server_url, tokens).await
}

#[tauri::command]
pub async fn auth_restore_session(
    state: tauri::State<'_, DesktopState>,
) -> Result<Option<AuthSessionResult>, String> {
    let Some(profile) = state
        .storage
        .load_active_server_profile()
        .await
        .map_err(|e| format!("Failed to load server profile: {e}"))?
    else {
        return Ok(None);
    };

    let Some(refresh_token) = KeyringSecretStore::load_refresh_token(&profile.server_url)? else {
        return Ok(None);
    };

    match state
        .http
        .refresh_with_status(&profile.server_url, &refresh_token)
        .await
    {
        Ok(tokens) => {
            let session = store_active_session(&state, &profile.server_url, tokens).await?;
            Ok(Some(session))
        }
        Err((status, _err)) => {
            if matches!(status, Some(401 | 403)) {
                let _ = KeyringSecretStore::delete_refresh_token(&profile.server_url);
            }
            Ok(None)
        }
    }
}

#[tauri::command]
pub async fn auth_logout(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    let _guard = state.refresh_lock.lock().await;
    state.media.stop_all().await;
    if let Some(handle) = state.gateway.write().await.take() {
        handle.disconnect();
    }
    let active = {
        let mut guard = state.session.write().await;
        guard.take()
    };

    if let Some(session) = active {
        let refresh = KeyringSecretStore::load_refresh_token(&session.server_url)
            .ok()
            .flatten();
        let _ = state.http.logout(&session.server_url, refresh).await;
        let _ = KeyringSecretStore::delete_refresh_token(&session.server_url);
    }

    Ok(())
}

#[tauri::command]
pub async fn auth_forgot_password(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
    email: String,
) -> Result<GenericMessageResponse, String> {
    state
        .http
        .forgot_password(&server_url, &ForgotPasswordRequest { email })
        .await
}

#[tauri::command]
pub async fn auth_reset_password(
    state: tauri::State<'_, DesktopState>,
    server_url: String,
    request: ResetPasswordRequest,
) -> Result<GenericMessageResponse, String> {
    state.http.reset_password(&server_url, &request).await
}

pub(crate) async fn refresh_active_session_if_needed(
    state: &DesktopState,
    force: bool,
) -> Result<ActiveSession, String> {
    let current = state
        .session
        .read()
        .await
        .clone()
        .ok_or_else(|| String::from("Not signed in to a Vekko server."))?;

    let refresh_margin = std::time::Duration::from_secs(current.refresh_margin_secs);
    let now = std::time::SystemTime::now();
    if !force && now + refresh_margin < current.expires_at {
        return Ok(current);
    }

    let _refresh_guard = state.refresh_lock.lock().await;
    let latest = state
        .session
        .read()
        .await
        .clone()
        .ok_or_else(|| String::from("Not signed in to a Vekko server."))?;
    let latest_margin = std::time::Duration::from_secs(latest.refresh_margin_secs);
    let now_after_lock = std::time::SystemTime::now();
    if !force && now_after_lock + latest_margin < latest.expires_at {
        return Ok(latest);
    }
    if force && latest.access_token != current.access_token {
        return Ok(latest);
    }

    let refresh_token = match KeyringSecretStore::load_refresh_token(&latest.server_url)? {
        Some(rt) => rt,
        None => {
            if now_after_lock < latest.expires_at {
                return Ok(latest);
            }
            return Err(String::from(
                "Session expired and no refresh token is available. Please sign in again.",
            ));
        }
    };

    match state
        .http
        .refresh_with_status(&latest.server_url, &refresh_token)
        .await
    {
        Ok(tokens) => {
            let _ =
                KeyringSecretStore::save_refresh_token(&latest.server_url, &tokens.refresh_token);
            let ttl_secs = tokens.expires_in_seconds.max(60);
            let refresh_margin_secs = (ttl_secs / 4).clamp(120, 3600);
            let expires_at =
                std::time::SystemTime::now() + std::time::Duration::from_secs(ttl_secs);
            let updated = ActiveSession {
                server_url: latest.server_url.clone(),
                access_token: tokens.access_token,
                expires_at,
                refresh_margin_secs,
                user: tokens.user,
            };
            *state.session.write().await = Some(updated.clone());
            Ok(updated)
        }
        Err((status, err)) => {
            if matches!(status, Some(401 | 403)) {
                let _ = KeyringSecretStore::delete_refresh_token(&latest.server_url);
                *state.session.write().await = None;
                return Err(format!("Session expired: {err}. Please sign in again."));
            }
            if now_after_lock < latest.expires_at {
                Ok(latest)
            } else {
                Err(err)
            }
        }
    }
}

async fn require_active_session(state: &DesktopState) -> Result<ActiveSession, String> {
    refresh_active_session_if_needed(state, false).await
}

fn is_token_expired_error(err: &str) -> bool {
    let lower = err.to_ascii_lowercase();
    lower.contains("access token expired")
        || lower.contains("invalid issuer")
        || lower.contains("http 401")
}

async fn with_session_retry<T, F, Fut>(state: &DesktopState, op: F) -> Result<T, String>
where
    F: Fn(ActiveSession) -> Fut,
    Fut: std::future::Future<Output = Result<T, String>>,
{
    let session = require_active_session(state).await?;
    let owner = session.owner();
    match op(session).await {
        Ok(val) => Ok(val),
        Err(err) if is_token_expired_error(&err) => {
            let refreshed = refresh_active_session_if_needed(state, true).await?;
            refreshed.check_owner(&owner)?;
            op(refreshed).await
        }
        Err(err) => Err(err),
    }
}

#[tauri::command]
pub async fn profile_update(
    state: tauri::State<'_, DesktopState>,
    request: UpdateProfileRequest,
) -> Result<UserProfile, String> {
    let updated = with_session_retry(&state, |session| {
        let req = request.clone();
        let http = state.http.clone();
        async move {
            http.update_profile(&session.server_url, &session.access_token, &req)
                .await
        }
    })
    .await?;

    let mut guard = state.session.write().await;
    if let Some(active) = guard.as_mut() {
        active.user = updated.clone();
    }
    Ok(updated)
}

#[tauri::command]
pub async fn profile_upload_media(
    state: tauri::State<'_, DesktopState>,
    kind: String,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<UserProfile, String> {
    let updated = with_session_retry(&state, |session| {
        let http = state.http.clone();
        let kind = kind.clone();
        let file_name = file_name.clone();
        let bytes = bytes.clone();
        async move {
            http.upload_profile_media(
                &session.server_url,
                &session.access_token,
                &kind,
                file_name,
                bytes,
            )
            .await
        }
    })
    .await?;

    let mut guard = state.session.write().await;
    if let Some(active) = guard.as_mut() {
        active.user = updated.clone();
    }
    Ok(updated)
}

#[tauri::command]
pub async fn profile_delete_media(
    state: tauri::State<'_, DesktopState>,
    kind: String,
) -> Result<UserProfile, String> {
    let updated = with_session_retry(&state, |session| {
        let http = state.http.clone();
        let kind = kind.clone();
        async move {
            http.delete_profile_media(&session.server_url, &session.access_token, &kind)
                .await
        }
    })
    .await?;

    let mut guard = state.session.write().await;
    if let Some(active) = guard.as_mut() {
        active.user = updated.clone();
    }
    Ok(updated)
}

#[tauri::command]
pub async fn profile_fetch_media(
    state: tauri::State<'_, DesktopState>,
    user_id: Uuid,
    kind: String,
) -> Result<String, String> {
    with_session_retry(&state, |session| {
        let http = state.http.clone();
        let kind = kind.clone();
        async move {
            http.fetch_profile_media_data_url(
                &session.server_url,
                &session.access_token,
                user_id,
                &kind,
            )
            .await
        }
    })
    .await
}

#[tauri::command]
pub async fn profile_get_public(
    state: tauri::State<'_, DesktopState>,
    user_id: Uuid,
) -> Result<vox_protocol::PublicUserProfile, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .get_public_profile(&session.server_url, &session.access_token, user_id)
        .await
}

#[tauri::command]
pub async fn sessions_list(
    state: tauri::State<'_, DesktopState>,
) -> Result<Vec<SessionSummary>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_sessions(&session.server_url, &session.access_token)
        .await
}

#[tauri::command]
pub async fn sessions_revoke(
    state: tauri::State<'_, DesktopState>,
    session_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .revoke_session(&session.server_url, &session.access_token, session_id)
        .await
}

#[tauri::command]
pub async fn sessions_revoke_others(
    state: tauri::State<'_, DesktopState>,
) -> Result<GenericMessageResponse, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .revoke_other_sessions(&session.server_url, &session.access_token)
        .await
}

#[tauri::command]
pub async fn communities_list(
    state: tauri::State<'_, DesktopState>,
) -> Result<Vec<CommunitySummary>, String> {
    with_session_retry(&state, |session| {
        let http = state.http.clone();
        async move {
            http.list_communities(&session.server_url, &session.access_token)
                .await
        }
    })
    .await
}

#[tauri::command]
pub async fn communities_create(
    state: tauri::State<'_, DesktopState>,
    request: CreateCommunityRequest,
) -> Result<CommunityDetails, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .create_community(&session.server_url, &session.access_token, &request)
        .await
}

#[tauri::command]
pub async fn communities_get(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
) -> Result<CommunityDetails, String> {
    with_session_retry(&state, |session| {
        let http = state.http.clone();
        async move {
            http.get_community_details(&session.server_url, &session.access_token, community_id)
                .await
        }
    })
    .await
}

#[tauri::command]
pub async fn communities_update(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    request: UpdateCommunityRequest,
) -> Result<CommunityDetails, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .update_community(
            &session.server_url,
            &session.access_token,
            community_id,
            &request,
        )
        .await
}

#[tauri::command]
pub async fn communities_delete(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .delete_community(&session.server_url, &session.access_token, community_id)
        .await
}

#[tauri::command]
pub async fn communities_leave(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .leave_community(&session.server_url, &session.access_token, community_id)
        .await
}

#[tauri::command]
pub async fn channels_create(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    request: CreateChannelRequest,
) -> Result<ChannelDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .create_channel(
            &session.server_url,
            &session.access_token,
            community_id,
            &request,
        )
        .await
}

#[tauri::command]
pub async fn channels_delete(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .delete_channel(&session.server_url, &session.access_token, channel_id)
        .await
}

#[tauri::command]
pub async fn roles_create(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    request: CreateRoleRequest,
) -> Result<RoleDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .create_role(
            &session.server_url,
            &session.access_token,
            community_id,
            &request,
        )
        .await
}

#[tauri::command]
pub async fn roles_update(
    state: tauri::State<'_, DesktopState>,
    role_id: Uuid,
    request: UpdateRoleRequest,
) -> Result<RoleDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .update_role(
            &session.server_url,
            &session.access_token,
            role_id,
            &request,
        )
        .await
}

#[tauri::command]
pub async fn roles_delete(
    state: tauri::State<'_, DesktopState>,
    role_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .delete_role(&session.server_url, &session.access_token, role_id)
        .await
}

#[tauri::command]
pub async fn members_assign_role(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    user_id: Uuid,
    role_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .assign_member_role(
            &session.server_url,
            &session.access_token,
            community_id,
            user_id,
            role_id,
        )
        .await
}

#[tauri::command]
pub async fn members_remove_role(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    user_id: Uuid,
    role_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .remove_member_role(
            &session.server_url,
            &session.access_token,
            community_id,
            user_id,
            role_id,
        )
        .await
}

#[tauri::command]
pub async fn members_kick(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    user_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .kick_member(
            &session.server_url,
            &session.access_token,
            community_id,
            user_id,
        )
        .await
}

#[tauri::command]
pub async fn invites_list(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
) -> Result<Vec<InviteDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_invites(&session.server_url, &session.access_token, community_id)
        .await
}

#[tauri::command]
pub async fn invites_create(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    request: CreateInviteRequest,
) -> Result<InviteDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .create_invite(
            &session.server_url,
            &session.access_token,
            community_id,
            &request,
        )
        .await
}

#[tauri::command]
pub async fn invites_join(
    state: tauri::State<'_, DesktopState>,
    code: String,
) -> Result<CommunityDetails, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .join_by_invite(&session.server_url, &session.access_token, &code)
        .await
}

#[tauri::command]
pub async fn gateway_connect(
    app: tauri::AppHandle,
    state: tauri::State<'_, DesktopState>,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    let mut guard = state.gateway.write().await;
    if let Some(existing) = guard.take() {
        existing.disconnect();
    }
    let handle = gateway_client::spawn_gateway(app, session.owner(), session.server_url)?;
    *guard = Some(handle);
    Ok(())
}

#[tauri::command]
pub async fn gateway_disconnect(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    if let Some(existing) = state.gateway.write().await.take() {
        existing.disconnect();
    }
    Ok(())
}

impl ActiveSession {
    pub(crate) fn owner(&self) -> String {
        format!("{}:{}", self.user.id, self.server_url)
    }
    fn check_owner(&self, owner: &str) -> Result<(), String> {
        if self.owner() != owner {
            return Err("Account changed.".into());
        }
        Ok(())
    }
}

async fn local_owner(state: &DesktopState) -> Result<String, String> {
    state
        .session
        .read()
        .await
        .as_ref()
        .map(ActiveSession::owner)
        .ok_or_else(|| "Not signed in.".into())
}

#[derive(serde::Serialize)]
pub struct LocalPage {
    #[serde(flatten)]
    page: MessagePageResponse,
    offline: bool,
}

#[tauri::command]
pub async fn messages_list(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    before: Option<Uuid>,
    after: Option<Uuid>,
    limit: Option<i64>,
) -> Result<LocalPage, String> {
    let owner = local_owner(&state).await?;
    let result = with_session_retry(&state, |session| {
        let http = state.http.clone();
        let valid = session.check_owner(&owner);
        async move {
            valid?;
            http.list_messages(
                &session.server_url,
                &session.access_token,
                channel_id,
                before,
                after,
                limit,
            )
            .await
        }
    })
    .await;
    if local_owner(&state).await? != owner {
        return Err("Account changed.".into());
    }
    match result {
        Ok(Some(page)) => {
            if let Err(e) = state
                .storage
                .cache_messages(
                    &owner,
                    (before.is_none() && after.is_none()).then_some(channel_id),
                    &page.items,
                )
                .await
            {
                tracing::warn!(%e,"Cache unavailable");
            }
            Ok(LocalPage {
                page,
                offline: false,
            })
        }
        Ok(None) if before.is_none() && after.is_none() => {
            let items = state
                .storage
                .load_cached_messages(&owner, channel_id, limit.unwrap_or(50))
                .await
                .map_err(|e| e.to_string())?;
            if items.is_empty() {
                return Err("Offline. No cached messages.".into());
            }
            Ok(LocalPage {
                page: MessagePageResponse {
                    items,
                    has_more: false,
                },
                offline: true,
            })
        }
        Ok(None) => Err("Offline. Cannot load older messages.".into()),
        Err(e) => {
            state
                .storage
                .invalidate(&owner, channel_id, None)
                .await
                .map_err(|err| err.to_string())?;
            Err(e)
        }
    }
}

#[tauri::command]
pub async fn messages_send(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    mut request: CreateMessageRequest,
) -> Result<MessageDto, String> {
    let owner = local_owner(&state).await?;
    let nonce = request.client_nonce.unwrap_or_else(vox_protocol::new_id);
    request.client_nonce = Some(nonce);
    state
        .storage
        .enqueue_outbox(&owner, nonce, channel_id, &request)
        .await
        .map_err(|e| format!("Cannot save draft: {e}"))?;
    send_queued(&state, owner, channel_id, nonce, request).await
}

#[tauri::command]
pub async fn outbox_retry(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    client_nonce: Uuid,
) -> Result<MessageDto, String> {
    let owner = local_owner(&state).await?;
    let request = state
        .storage
        .queued_request(&owner, client_nonce, channel_id)
        .await
        .map_err(|e| format!("Queued message unavailable: {e}"))?;
    send_queued(&state, owner, channel_id, client_nonce, request).await
}

async fn send_queued(
    state: &DesktopState,
    owner: String,
    channel_id: Uuid,
    nonce: Uuid,
    request: CreateMessageRequest,
) -> Result<MessageDto, String> {
    let result = with_session_retry(state, |session| {
        let http = state.http.clone();
        let req = request.clone();
        let valid = session.check_owner(&owner);
        async move {
            valid?;
            http.send_message(
                &session.server_url,
                &session.access_token,
                channel_id,
                &req,
                nonce,
            )
            .await
        }
    })
    .await;
    match result {
        Ok(msg) => {
            state
                .storage
                .remove_outbox(&owner, nonce)
                .await
                .map_err(|e| format!("Sent but queue cleanup failed: {e}"))?;
            if let Err(e) = state
                .storage
                .cache_messages(&owner, None, std::slice::from_ref(&msg))
                .await
            {
                tracing::warn!(%e,"Cache unavailable");
            }
            Ok(msg)
        }
        Err(err) => {
            let retry = err.starts_with("Could not reach Vekko server:")
                || err.starts_with("Failed to read server response:");
            state
                .storage
                .mark_outbox_failed(&owner, nonce, &err, retry)
                .await
                .map_err(|e| e.to_string())?;
            Err(err)
        }
    }
}

#[tauri::command]
pub async fn messages_edit(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    message_id: Uuid,
    request: EditMessageRequest,
) -> Result<MessageDto, String> {
    let owner = local_owner(&state).await?;
    let msg = with_session_retry(&state, |session| {
        let http = state.http.clone();
        let req = request.clone();
        let valid = session.check_owner(&owner);
        async move {
            valid?;
            http.edit_message(
                &session.server_url,
                &session.access_token,
                channel_id,
                message_id,
                &req,
            )
            .await
        }
    })
    .await?;
    let _ = state
        .storage
        .cache_messages(&owner, None, std::slice::from_ref(&msg))
        .await;
    Ok(msg)
}

#[tauri::command]
pub async fn messages_delete(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    message_id: Uuid,
) -> Result<(), String> {
    let owner = local_owner(&state).await?;
    with_session_retry(&state, |session| {
        let http = state.http.clone();
        let valid = session.check_owner(&owner);
        async move {
            valid?;
            http.delete_message(
                &session.server_url,
                &session.access_token,
                channel_id,
                message_id,
            )
            .await
        }
    })
    .await?;
    state
        .storage
        .invalidate(&owner, channel_id, Some(message_id))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn messages_add_reaction(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    message_id: Uuid,
    emoji: String,
) -> Result<(), String> {
    with_session_retry(&state, |session| {
        let http = state.http.clone();
        let emoji = emoji.clone();
        async move {
            http.add_reaction(
                &session.server_url,
                &session.access_token,
                channel_id,
                message_id,
                &emoji,
            )
            .await
        }
    })
    .await
}

#[tauri::command]
pub async fn messages_remove_reaction(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    message_id: Uuid,
    emoji: String,
) -> Result<(), String> {
    with_session_retry(&state, |session| {
        let http = state.http.clone();
        let emoji = emoji.clone();
        async move {
            http.remove_reaction(
                &session.server_url,
                &session.access_token,
                channel_id,
                message_id,
                &emoji,
            )
            .await
        }
    })
    .await
}

#[tauri::command]
pub async fn messages_send_typing(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
) -> Result<(), String> {
    with_session_retry(&state, |session| {
        let http = state.http.clone();
        async move {
            http.send_typing(&session.server_url, &session.access_token, channel_id)
                .await
        }
    })
    .await
}

#[tauri::command]
pub async fn messages_list_pins(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
) -> Result<Vec<MessageDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_pinned_messages(&session.server_url, &session.access_token, channel_id)
        .await
}

#[tauri::command]
pub async fn messages_pin(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    message_id: Uuid,
) -> Result<MessageDto, String> {
    let session = require_active_session(&state).await?;
    let msg = state
        .http
        .pin_message(
            &session.server_url,
            &session.access_token,
            channel_id,
            message_id,
        )
        .await?;
    let _ = state
        .storage
        .cache_messages(&session.owner(), None, std::slice::from_ref(&msg))
        .await;
    Ok(msg)
}

#[tauri::command]
pub async fn messages_unpin(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    message_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .unpin_message(
            &session.server_url,
            &session.access_token,
            channel_id,
            message_id,
        )
        .await
}

#[tauri::command]
pub async fn messages_get_thread(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    message_id: Uuid,
    before: Option<Uuid>,
    limit: Option<i64>,
) -> Result<ThreadResponse, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .get_thread(
            &session.server_url,
            &session.access_token,
            channel_id,
            message_id,
            before,
            limit,
        )
        .await
}

#[tauri::command]
pub async fn messages_search(
    state: tauri::State<'_, DesktopState>,
    channel_id: Option<Uuid>,
    community_id: Option<Uuid>,
    query: String,
    author_id: Option<Uuid>,
    has_attachments: Option<bool>,
    limit: Option<i64>,
) -> Result<MessageSearchResponse, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .search_messages(
            &session.server_url,
            &session.access_token,
            channel_id,
            community_id,
            &query,
            author_id,
            has_attachments,
            limit,
        )
        .await
}

#[tauri::command]
pub async fn emojis_list(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
) -> Result<Vec<CommunityEmojiDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_community_emojis(&session.server_url, &session.access_token, community_id)
        .await
}

#[tauri::command]
pub async fn emojis_upload(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    name: String,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<CommunityEmojiDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .upload_community_emoji(
            &session.server_url,
            &session.access_token,
            community_id,
            &name,
            file_name,
            bytes,
        )
        .await
}

#[tauri::command]
pub async fn emojis_delete(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    emoji_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .delete_community_emoji(
            &session.server_url,
            &session.access_token,
            community_id,
            emoji_id,
        )
        .await
}

#[tauri::command]
pub async fn emojis_fetch_image(
    state: tauri::State<'_, DesktopState>,
    emoji_id: Uuid,
) -> Result<AttachmentDataDto, String> {
    let session = require_active_session(&state).await?;
    let (mime_type, bytes) = state
        .http
        .fetch_emoji_image(&session.server_url, &session.access_token, emoji_id)
        .await?;
    let size_bytes = i64::try_from(bytes.len()).unwrap_or(i64::MAX);
    let base64_data = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(AttachmentDataDto {
        id: emoji_id,
        original_name: String::from("emoji"),
        mime_type,
        size_bytes,
        base64_data,
    })
}

#[tauri::command]
pub async fn embeds_fetch_preview(
    state: tauri::State<'_, DesktopState>,
    url: String,
) -> Result<LinkEmbedDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .fetch_link_preview(&session.server_url, &session.access_token, &url)
        .await
}

#[tauri::command]
pub async fn embeds_fetch_image(
    state: tauri::State<'_, DesktopState>,
    url: String,
) -> Result<AttachmentDataDto, String> {
    let session = require_active_session(&state).await?;
    let (mime_type, bytes) = state
        .http
        .fetch_embed_image(&session.server_url, &session.access_token, &url)
        .await?;
    let size_bytes = i64::try_from(bytes.len()).unwrap_or(i64::MAX);
    let base64_data = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(AttachmentDataDto {
        id: vox_protocol::new_id(),
        original_name: String::from("embed"),
        mime_type,
        size_bytes,
        base64_data,
    })
}

#[tauri::command]
pub async fn channels_mark_read(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    last_read_msg_id: Uuid,
) -> Result<ReadStateDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .mark_read(
            &session.server_url,
            &session.access_token,
            channel_id,
            &MarkReadRequest { last_read_msg_id },
        )
        .await
}

#[tauri::command]
pub async fn read_states_list(
    state: tauri::State<'_, DesktopState>,
) -> Result<Vec<ReadStateDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_read_states(&session.server_url, &session.access_token)
        .await
}

#[tauri::command]
pub async fn outbox_list(
    state: tauri::State<'_, DesktopState>,
    channel_id: Option<Uuid>,
) -> Result<Vec<OutboxMessageDto>, String> {
    state
        .storage
        .list_outbox(&local_owner(&state).await?, channel_id)
        .await
        .map_err(|e| format!("Failed to read local outbox: {e}"))
}

#[tauri::command]
pub async fn outbox_remove(
    state: tauri::State<'_, DesktopState>,
    client_nonce: Uuid,
) -> Result<(), String> {
    state
        .storage
        .remove_outbox(&local_owner(&state).await?, client_nonce)
        .await
        .map_err(|e| format!("Failed to remove outbox item: {e}"))
}

#[tauri::command]
pub async fn dms_list(state: tauri::State<'_, DesktopState>) -> Result<Vec<DmThreadDto>, String> {
    with_session_retry(&state, |session| {
        let http = state.http.clone();
        async move {
            http.list_dms(&session.server_url, &session.access_token)
                .await
        }
    })
    .await
}

#[tauri::command]
pub async fn dms_open(
    state: tauri::State<'_, DesktopState>,
    request: OpenDmRequest,
) -> Result<DmThreadDto, String> {
    with_session_retry(&state, |session| {
        let http = state.http.clone();
        let req = request.clone();
        async move {
            http.open_dm(&session.server_url, &session.access_token, &req)
                .await
        }
    })
    .await
}

#[tauri::command]
pub async fn friends_list(
    state: tauri::State<'_, DesktopState>,
) -> Result<FriendsOverviewResponse, String> {
    with_session_retry(&state, |session| {
        let http = state.http.clone();
        async move {
            http.list_friends(&session.server_url, &session.access_token)
                .await
        }
    })
    .await
}

#[tauri::command]
pub async fn friends_send_request(
    state: tauri::State<'_, DesktopState>,
    username: String,
) -> Result<SendFriendRequestResponse, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .send_friend_request(&session.server_url, &session.access_token, &username)
        .await
}

#[tauri::command]
pub async fn friends_accept_request(
    state: tauri::State<'_, DesktopState>,
    request_id: Uuid,
) -> Result<FriendUserDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .accept_friend_request(&session.server_url, &session.access_token, request_id)
        .await
}

#[tauri::command]
pub async fn friends_delete_request(
    state: tauri::State<'_, DesktopState>,
    request_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .delete_friend_request(&session.server_url, &session.access_token, request_id)
        .await
}

#[tauri::command]
pub async fn friends_remove(
    state: tauri::State<'_, DesktopState>,
    user_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .remove_friend(&session.server_url, &session.access_token, user_id)
        .await
}

#[tauri::command]
pub async fn blocks_add(
    state: tauri::State<'_, DesktopState>,
    user_id: Uuid,
) -> Result<BlockedUserDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .block_user(&session.server_url, &session.access_token, user_id)
        .await
}

#[tauri::command]
pub async fn blocks_remove(
    state: tauri::State<'_, DesktopState>,
    user_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .unblock_user(&session.server_url, &session.access_token, user_id)
        .await
}

#[tauri::command]
pub async fn voice_list_devices(
    state: tauri::State<'_, DesktopState>,
) -> Result<AudioDeviceListDto, String> {
    Ok(state.media.list_devices())
}

#[tauri::command]
pub async fn voice_get_settings(
    state: tauri::State<'_, DesktopState>,
) -> Result<VoiceSettingsDto, String> {
    Ok(state.media.get_settings().await)
}

#[tauri::command]
pub async fn voice_update_settings(
    app: tauri::AppHandle,
    state: tauri::State<'_, DesktopState>,
    settings: VoiceSettingsDto,
) -> Result<VoiceSettingsDto, String> {
    let saved = settings;
    let desktop_cfg = state.desktop_settings.read().await.clone();
    let active_ptt = if saved.input_mode == "ptt" {
        saved.ptt_shortcut.as_deref()
    } else {
        None
    };
    ptt::sync_global_shortcuts(
        &app,
        active_ptt,
        desktop_cfg.mute_shortcut.as_deref(),
        desktop_cfg.deafen_shortcut.as_deref(),
    )?;
    state
        .storage
        .save_voice_settings(&saved)
        .await
        .map_err(|e| e.to_string())?;
    Ok(state.media.update_settings(saved).await)
}

#[tauri::command]
pub async fn voice_start_audio_test(
    app: tauri::AppHandle,
    state: tauri::State<'_, DesktopState>,
) -> Result<(), String> {
    state.media.start_audio_test(app).await
}

#[tauri::command]
pub async fn voice_stop_audio_test(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    state.media.stop_audio_test().await;
    Ok(())
}

#[tauri::command]
pub async fn voice_set_ptt_shortcut(
    app: tauri::AppHandle,
    state: tauri::State<'_, DesktopState>,
    shortcut: Option<String>,
) -> Result<VoiceSettingsDto, String> {
    let mut current = state.media.get_settings().await;
    current.ptt_shortcut = shortcut;
    voice_update_settings(app, state, current).await
}

#[tauri::command]
pub async fn voice_fetch_ice_servers(
    state: tauri::State<'_, DesktopState>,
) -> Result<IceServersResponse, String> {
    let session = require_active_session(&state).await?;
    let resp = state
        .http
        .fetch_ice_servers(&session.server_url, &session.access_token)
        .await?;
    state.media.set_ice_servers(resp.ice_servers.clone()).await;
    Ok(resp)
}

async fn require_gateway_handle(
    state: &DesktopState,
) -> Result<gateway_client::GatewayHandle, String> {
    state
        .gateway
        .read()
        .await
        .clone()
        .ok_or_else(|| String::from("Gateway is not connected."))
}

#[tauri::command]
pub async fn call_start(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    target_user_ids: Vec<Uuid>,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    if let Ok(resp) = state
        .http
        .fetch_ice_servers(&session.server_url, &session.access_token)
        .await
    {
        state.media.set_ice_servers(resp.ice_servers).await;
    }
    let routing_preference = state.media.get_settings().await.routing_preference;
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallInvite {
        d: CallInviteData {
            channel_id,
            target_user_ids,
            routing_preference: Some(routing_preference),
        },
    })
    .await
}

#[tauri::command]
pub async fn call_accept(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    if let Ok(resp) = state
        .http
        .fetch_ice_servers(&session.server_url, &session.access_token)
        .await
    {
        state.media.set_ice_servers(resp.ice_servers).await;
    }
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallAccept {
        d: CallIdData { call_id },
    })
    .await
}

#[tauri::command]
pub async fn call_reject(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallReject {
        d: CallIdData { call_id },
    })
    .await
}

#[tauri::command]
pub async fn call_hangup(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
) -> Result<(), String> {
    state.media.stop_all().await;
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallHangup {
        d: CallIdData { call_id },
    })
    .await
}

#[tauri::command]
pub async fn call_set_mute(
    state: tauri::State<'_, DesktopState>,
    call_id: Option<Uuid>,
    muted: bool,
) -> Result<(), String> {
    state.media.set_muted(muted);
    if let Some(cid) = call_id
        && let Ok(gw) = require_gateway_handle(&state).await
    {
        let deafened = state
            .media
            .deafened
            .load(std::sync::atomic::Ordering::Relaxed);
        let _ = gw
            .send(GatewayClientFrame::CallMediaState {
                d: CallMediaStateData {
                    call_id: cid,
                    muted,
                    deafened,
                    speaking: false,
                    camera_on: false,
                    screen_sharing: false,
                },
            })
            .await;
    }
    Ok(())
}

#[tauri::command]
pub async fn call_set_deafen(
    state: tauri::State<'_, DesktopState>,
    call_id: Option<Uuid>,
    deafened: bool,
) -> Result<(), String> {
    state.media.set_deafened(deafened);
    if deafened {
        state.media.set_muted(true);
    }
    if let Some(cid) = call_id
        && let Ok(gw) = require_gateway_handle(&state).await
    {
        let muted = state.media.muted.load(std::sync::atomic::Ordering::Relaxed);
        let _ = gw
            .send(GatewayClientFrame::CallMediaState {
                d: CallMediaStateData {
                    call_id: cid,
                    muted,
                    deafened,
                    speaking: false,
                    camera_on: false,
                    screen_sharing: false,
                },
            })
            .await;
    }
    Ok(())
}

#[tauri::command]
pub async fn call_set_video_state(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
    camera_on: bool,
    screen_sharing: bool,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    let muted = state.media.muted.load(std::sync::atomic::Ordering::Relaxed);
    let deafened = state
        .media
        .deafened
        .load(std::sync::atomic::Ordering::Relaxed);
    gw.send(GatewayClientFrame::CallMediaState {
        d: CallMediaStateData {
            call_id,
            muted,
            deafened,
            speaking: false,
            camera_on,
            screen_sharing,
        },
    })
    .await
}

#[tauri::command]
pub async fn call_send_offer(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
    target_user_id: Uuid,
    sdp: String,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallOffer {
        d: CallSdpData {
            call_id,
            target_user_id,
            sdp,
        },
    })
    .await
}

#[tauri::command]
pub async fn call_send_answer(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
    target_user_id: Uuid,
    sdp: String,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallAnswer {
        d: CallSdpData {
            call_id,
            target_user_id,
            sdp,
        },
    })
    .await
}

#[tauri::command]
pub async fn call_send_ice_candidate(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
    target_user_id: Uuid,
    candidate: String,
    sdp_mid: Option<String>,
    sdp_mline_index: Option<u16>,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::CallIceCandidate {
        d: CallIceCandidateData {
            call_id,
            target_user_id,
            candidate,
            sdp_mid,
            sdp_mline_index,
        },
    })
    .await
}

#[tauri::command]
pub async fn voice_get_diagnostics(
    state: tauri::State<'_, DesktopState>,
) -> Result<VoiceDiagnosticsDto, String> {
    Ok(state.media.get_diagnostics().await)
}

#[tauri::command]
pub async fn voice_join_channel(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
) -> Result<SfuTokenResponse, String> {
    with_session_retry(&state, |session| {
        let http = state.http.clone();
        async move {
            http.mint_voice_channel_token(&session.server_url, &session.access_token, channel_id)
                .await
        }
    })
    .await
}

#[tauri::command]
pub async fn voice_leave_channel(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::VoiceChannelLeave {
        d: VoiceChannelActionData { channel_id },
    })
    .await
}

#[tauri::command]
pub async fn sfu_send_signal(
    state: tauri::State<'_, DesktopState>,
    signal: vox_protocol::SfuSignalMessage,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::SfuSignal { d: signal }).await
}

#[tauri::command]
pub async fn voice_set_channel_media_state(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    muted: bool,
    deafened: bool,
    speaking: bool,
    camera_on: Option<bool>,
    screen_sharing: Option<bool>,
) -> Result<(), String> {
    let gw = require_gateway_handle(&state).await?;
    gw.send(GatewayClientFrame::VoiceChannelMediaState {
        d: VoiceChannelMediaStateData {
            channel_id,
            muted,
            deafened,
            speaking,
            camera_on: camera_on.unwrap_or(false),
            screen_sharing: screen_sharing.unwrap_or(false),
        },
    })
    .await
}

#[tauri::command]
pub async fn voice_list_community_states(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
) -> Result<Vec<VoiceChannelStateDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_community_voice_states(&session.server_url, &session.access_token, community_id)
        .await
}

#[tauri::command]
pub async fn call_mint_sfu_token(
    state: tauri::State<'_, DesktopState>,
    call_id: Uuid,
) -> Result<SfuTokenResponse, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .mint_call_sfu_token(&session.server_url, &session.access_token, call_id)
        .await
}

#[tauri::command]
pub async fn voice_teardown_p2p(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    state.media.stop_all().await;
    Ok(())
}

#[tauri::command]
pub async fn attachment_upload(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    file_name: String,
    bytes: Vec<u8>,
    content_type: Option<String>,
) -> Result<AttachmentDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .upload_attachment(
            &session.server_url,
            &session.access_token,
            channel_id,
            file_name,
            bytes,
            content_type,
        )
        .await
}

#[tauri::command]
pub async fn attachment_fetch_inline(
    state: tauri::State<'_, DesktopState>,
    attachment_id: Uuid,
) -> Result<AttachmentDataDto, String> {
    let session = require_active_session(&state).await?;
    let (original_name, mime_type, bytes) = state
        .http
        .download_attachment_bytes(
            &session.server_url,
            &session.access_token,
            attachment_id,
            true,
        )
        .await?;

    if bytes.len() > 25 * 1024 * 1024 {
        return Err(String::from("Inline preview exceeds 25 MiB limit."));
    }

    let size_bytes = i64::try_from(bytes.len()).unwrap_or(i64::MAX);
    let base64_data = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(AttachmentDataDto {
        id: attachment_id,
        original_name,
        mime_type,
        size_bytes,
        base64_data,
    })
}

#[tauri::command]
pub async fn attachment_fetch_media_bytes(
    state: tauri::State<'_, DesktopState>,
    attachment_id: Uuid,
) -> Result<tauri::ipc::Response, String> {
    let session = require_active_session(&state).await?;
    let (_original_name, _mime_type, bytes) = state
        .http
        .download_attachment_bytes(
            &session.server_url,
            &session.access_token,
            attachment_id,
            true,
        )
        .await?;

    if bytes.len() > 25 * 1024 * 1024 {
        return Err(String::from("Inline media preview exceeds 25 MiB limit."));
    }

    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn gifs_search(
    state: tauri::State<'_, DesktopState>,
    query: Option<String>,
) -> Result<vox_protocol::GifSearchResponse, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .search_gifs(&session.server_url, &session.access_token, query.as_deref())
        .await
}

fn sanitize_local_filename(raw: &str) -> String {
    let base = raw.rsplit(['/', '\\']).next().unwrap_or(raw);
    let cleaned: String = base
        .chars()
        .filter(|c| {
            !c.is_control()
                && !matches!(
                    c,
                    '/' | '\\' | '"' | '\0' | ':' | '*' | '?' | '<' | '>' | '|'
                )
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        String::from("attachment")
    } else {
        trimmed.chars().take(180).collect()
    }
}

#[tauri::command]
pub async fn attachment_download(
    app: tauri::AppHandle,
    state: tauri::State<'_, DesktopState>,
    attachment_id: Uuid,
) -> Result<String, String> {
    let session = require_active_session(&state).await?;
    let (original_name, _mime_type, bytes) = state
        .http
        .download_attachment_bytes(
            &session.server_url,
            &session.access_token,
            attachment_id,
            false,
        )
        .await?;

    let download_dir = app
        .path()
        .download_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("vekko-downloads"));
    tokio::fs::create_dir_all(&download_dir)
        .await
        .map_err(|e| format!("Failed creating downloads directory: {e}"))?;

    let safe_name = sanitize_local_filename(&original_name);
    let mut dest = download_dir.join(&safe_name);
    if tokio::fs::try_exists(&dest).await.unwrap_or(false) {
        let stem = std::path::Path::new(&safe_name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("attachment");
        let ext = std::path::Path::new(&safe_name)
            .extension()
            .and_then(|s| s.to_str());
        let unique_name = match ext {
            Some(e) => format!("{stem}_{}.{e}", vox_protocol::new_id()),
            None => format!("{stem}_{}", vox_protocol::new_id()),
        };
        dest = download_dir.join(unique_name);
    }

    tokio::fs::write(&dest, &bytes)
        .await
        .map_err(|e| format!("Failed saving downloaded file: {e}"))?;

    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn notifications_get_preferences(
    state: tauri::State<'_, DesktopState>,
) -> Result<NotificationPreferencesDto, String> {
    if let Ok(session) = require_active_session(&state).await
        && let Ok(remote) = state
            .http
            .get_notification_preferences(&session.server_url, &session.access_token)
            .await
    {
        let _ = state
            .storage
            .save_notification_preferences(&session.owner(), &remote)
            .await;
        return Ok(remote);
    }

    state
        .storage
        .load_notification_preferences(&local_owner(&state).await?)
        .await
        .map_err(|e| format!("Failed loading notification preferences: {e}"))
}

#[tauri::command]
pub async fn notifications_update_preferences(
    state: tauri::State<'_, DesktopState>,
    prefs: NotificationPreferencesDto,
) -> Result<NotificationPreferencesDto, String> {
    state
        .storage
        .save_notification_preferences(&local_owner(&state).await?, &prefs)
        .await
        .map_err(|e| format!("Failed saving local notification preferences: {e}"))?;

    if let Ok(session) = require_active_session(&state).await {
        let synced = state
            .http
            .update_notification_preferences(&session.server_url, &session.access_token, &prefs)
            .await?;
        let _ = state
            .storage
            .save_notification_preferences(&session.owner(), &synced)
            .await;
        return Ok(synced);
    }

    Ok(prefs)
}

#[tauri::command]
pub fn notifications_send_os(
    app: tauri::AppHandle,
    title: String,
    body: String,
    payload: Option<crate::notifications::NotificationClickPayload>,
) -> Result<(), String> {
    crate::notifications::show_os_notification(&app, title, body, payload)
}

#[tauri::command]
pub fn window_request_attention(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.request_user_attention(Some(tauri::UserAttentionType::Informational));
    }
    Ok(())
}

#[tauri::command]
pub fn screen_list_sources(
    state: tauri::State<'_, DesktopState>,
) -> Result<Vec<ScreenSourceDto>, String> {
    state.screen_capture.list_sources()
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn screen_start_capture(
    state: tauri::State<'_, DesktopState>,
    source_id: String,
    width: u32,
    height: u32,
    fps: u32,
    share_audio: bool,
    on_video_frame: tauri::ipc::Channel<tauri::ipc::InvokeResponseBody>,
    on_audio_chunk: tauri::ipc::Channel<tauri::ipc::InvokeResponseBody>,
) -> Result<(), String> {
    state
        .screen_capture
        .start_capture(
            source_id,
            width,
            height,
            fps,
            share_audio,
            on_video_frame,
            on_audio_chunk,
        )
        .await
}

#[tauri::command]
pub async fn screen_stop_capture(state: tauri::State<'_, DesktopState>) -> Result<(), String> {
    state.screen_capture.stop_capture().await;
    Ok(())
}

#[tauri::command]
pub async fn desktop_get_settings(
    state: tauri::State<'_, DesktopState>,
) -> Result<DesktopSettingsDto, String> {
    Ok(state.desktop_settings.read().await.clone())
}

#[tauri::command]
pub async fn desktop_update_settings(
    app: tauri::AppHandle,
    state: tauri::State<'_, DesktopState>,
    settings: DesktopSettingsDto,
) -> Result<DesktopSettingsDto, String> {
    let voice_cfg = state.media.get_settings().await;
    ptt::sync_global_shortcuts(
        &app,
        if voice_cfg.input_mode == "ptt" {
            voice_cfg.ptt_shortcut.as_deref()
        } else {
            None
        },
        settings.mute_shortcut.as_deref(),
        settings.deafen_shortcut.as_deref(),
    )?;

    let prev = state.desktop_settings.read().await.clone();
    if prev.launch_on_boot != settings.launch_on_boot {
        tray::set_launch_on_boot(settings.launch_on_boot)?;
    }

    state
        .storage
        .save_desktop_settings(&settings)
        .await
        .map_err(|e| format!("Failed saving desktop settings: {e}"))?;
    *state.desktop_settings.write().await = settings.clone();
    Ok(settings)
}

#[tauri::command]
pub fn desktop_update_taskbar_controls(
    app: tauri::AppHandle,
    controls: crate::taskbar::TaskbarCallControls,
) {
    crate::taskbar::update_taskbar_controls(&app, controls);
}

#[tauri::command]
pub fn desktop_quit(app: tauri::AppHandle, state: tauri::State<'_, DesktopState>) {
    state
        .quitting
        .store(true, std::sync::atomic::Ordering::SeqCst);
    app.exit(0);
}

#[tauri::command]
pub async fn updater_check(
    state: tauri::State<'_, DesktopState>,
) -> Result<UpdateCheckResult, String> {
    updater::check_for_updates(&state.http.http).await
}

#[tauri::command]
pub async fn updater_install(
    app: tauri::AppHandle,
    state: tauri::State<'_, DesktopState>,
    portable_url: Option<String>,
    installer_url: Option<String>,
    checksums_url: String,
) -> Result<(), String> {
    updater::download_and_apply_update(
        &app,
        &state.http.http,
        portable_url.as_deref(),
        installer_url.as_deref(),
        &checksums_url,
    )
    .await
}

#[tauri::command]
pub async fn communities_upload_media(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    kind: String,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<vox_protocol::CommunityDetails, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .upload_community_media(
            &session.server_url,
            &session.access_token,
            community_id,
            &kind,
            file_name,
            bytes,
        )
        .await
}

#[tauri::command]
pub async fn communities_delete_media(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    kind: String,
) -> Result<vox_protocol::CommunityDetails, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .delete_community_media(
            &session.server_url,
            &session.access_token,
            community_id,
            &kind,
        )
        .await
}

#[tauri::command]
pub async fn communities_fetch_media(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    kind: String,
) -> Result<String, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .fetch_community_media_data_url(
            &session.server_url,
            &session.access_token,
            community_id,
            &kind,
        )
        .await
}

#[tauri::command]
pub async fn categories_create(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    name: String,
) -> Result<vox_protocol::ChannelCategoryDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .create_category(
            &session.server_url,
            &session.access_token,
            community_id,
            &vox_protocol::CreateCategoryRequest { name },
        )
        .await
}

#[tauri::command]
pub async fn categories_update(
    state: tauri::State<'_, DesktopState>,
    category_id: Uuid,
    name: Option<String>,
    position: Option<i32>,
) -> Result<vox_protocol::ChannelCategoryDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .update_category(
            &session.server_url,
            &session.access_token,
            category_id,
            &vox_protocol::UpdateCategoryRequest { name, position },
        )
        .await
}

#[tauri::command]
pub async fn categories_delete(
    state: tauri::State<'_, DesktopState>,
    category_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .delete_category(&session.server_url, &session.access_token, category_id)
        .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn channels_update(
    state: tauri::State<'_, DesktopState>,
    channel_id: Uuid,
    name: Option<String>,
    topic: Option<String>,
    position: Option<i32>,
    category_id: Option<Uuid>,
    clear_category: Option<bool>,
    slowmode_seconds: Option<i32>,
) -> Result<vox_protocol::ChannelDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .update_channel(
            &session.server_url,
            &session.access_token,
            channel_id,
            &vox_protocol::UpdateChannelRequest {
                name,
                topic,
                position,
                category_id,
                clear_category,
                slowmode_seconds,
            },
        )
        .await
}

#[tauri::command]
pub async fn channels_reorder(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    items: Vec<vox_protocol::ChannelOrderItem>,
) -> Result<Vec<vox_protocol::ChannelDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .reorder_channels(
            &session.server_url,
            &session.access_token,
            community_id,
            &vox_protocol::ReorderChannelsRequest { items },
        )
        .await
}

#[tauri::command]
pub async fn bans_list(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
) -> Result<Vec<vox_protocol::CommunityBanDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_bans(&session.server_url, &session.access_token, community_id)
        .await
}

#[tauri::command]
pub async fn members_ban(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    user_id: Uuid,
    reason: Option<String>,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .ban_member(
            &session.server_url,
            &session.access_token,
            community_id,
            user_id,
            &vox_protocol::BanMemberRequest { reason },
        )
        .await
}

#[tauri::command]
pub async fn members_unban(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    user_id: Uuid,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .unban_member(
            &session.server_url,
            &session.access_token,
            community_id,
            user_id,
        )
        .await
}

#[tauri::command]
pub async fn members_timeout(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    user_id: Uuid,
    duration_seconds: Option<i64>,
    reason: Option<String>,
) -> Result<(), String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .timeout_member(
            &session.server_url,
            &session.access_token,
            community_id,
            user_id,
            &vox_protocol::TimeoutMemberRequest {
                duration_seconds,
                reason,
            },
        )
        .await
}

#[tauri::command]
pub async fn audit_logs_list(
    state: tauri::State<'_, DesktopState>,
    community_id: Uuid,
    action: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<vox_protocol::AuditLogEntryDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_community_audit_logs(
            &session.server_url,
            &session.access_token,
            community_id,
            action.as_deref(),
            limit,
        )
        .await
}

#[tauri::command]
pub async fn admin_get_overview(
    state: tauri::State<'_, DesktopState>,
) -> Result<vox_protocol::ServerAdminOverviewDto, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .get_admin_overview(&session.server_url, &session.access_token)
        .await
}

#[tauri::command]
pub async fn admin_list_audit_logs(
    state: tauri::State<'_, DesktopState>,
    limit: Option<i64>,
) -> Result<Vec<vox_protocol::AuditLogEntryDto>, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .list_admin_audit_logs(&session.server_url, &session.access_token, limit)
        .await
}

#[tauri::command]
pub async fn admin_test_smtp(
    state: tauri::State<'_, DesktopState>,
    recipient_email: String,
) -> Result<vox_protocol::SmtpTestResponse, String> {
    let session = require_active_session(&state).await?;
    state
        .http
        .admin_test_smtp(
            &session.server_url,
            &session.access_token,
            &vox_protocol::SmtpTestRequest { recipient_email },
        )
        .await
}

#[derive(Debug, Clone, Serialize)]
pub struct ClipboardFileDto {
    pub name: String,
    pub mime_type: String,
    pub bytes: Vec<u8>,
}

fn infer_clipboard_mime_type(path: &std::path::Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase());
    match ext.as_deref() {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("svg") => "image/svg+xml",
        Some("bmp") => "image/bmp",
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        Some("ogg" | "opus") => "audio/ogg",
        Some("flac") => "audio/flac",
        Some("m4a") => "audio/mp4",
        Some("mp4" | "m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mov") => "video/quicktime",
        Some("mkv") => "video/x-matroska",
        Some("pdf") => "application/pdf",
        Some("txt" | "log" | "md") => "text/plain",
        Some("json") => "application/json",
        Some("zip") => "application/zip",
        _ => "application/octet-stream",
    }
}

#[tauri::command]
pub async fn clipboard_read_files() -> Result<Vec<ClipboardFileDto>, String> {
    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsString;
        use std::os::windows::ffi::OsStringExt;
        use windows::Win32::System::DataExchange::{
            CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
        };
        use windows::Win32::UI::Shell::{DragQueryFileW, HDROP};

        const CF_HDROP_FORMAT: u32 = 15;
        const MAX_CLIPBOARD_FILES: u32 = 8;
        const MAX_FILE_BYTES: u64 = 25 * 1024 * 1024;

        struct ClipboardGuard;
        impl Drop for ClipboardGuard {
            fn drop(&mut self) {
                unsafe {
                    let _ = CloseClipboard();
                }
            }
        }

        if unsafe { IsClipboardFormatAvailable(CF_HDROP_FORMAT) }.is_err() {
            return Ok(Vec::new());
        }
        if unsafe { OpenClipboard(None) }.is_err() {
            return Ok(Vec::new());
        }
        let _guard = ClipboardGuard;

        let Ok(handle) = (unsafe { GetClipboardData(CF_HDROP_FORMAT) }) else {
            return Ok(Vec::new());
        };
        let hdrop = HDROP(handle.0);
        let count = unsafe { DragQueryFileW(hdrop, u32::MAX, None) }.min(MAX_CLIPBOARD_FILES);
        let mut results = Vec::new();
        for idx in 0..count {
            let len = unsafe { DragQueryFileW(hdrop, idx, None) };
            if len == 0 {
                continue;
            }
            let mut buf = vec![0u16; (len + 1) as usize];
            let copied = unsafe { DragQueryFileW(hdrop, idx, Some(&mut buf)) };
            if copied == 0 {
                continue;
            }
            let path_os = OsString::from_wide(&buf[..copied as usize]);
            let path = std::path::PathBuf::from(path_os);
            let Ok(meta) = std::fs::metadata(&path) else {
                continue;
            };
            if !meta.is_file() || meta.len() > MAX_FILE_BYTES {
                continue;
            }
            let Ok(bytes) = std::fs::read(&path) else {
                continue;
            };
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("pasted-file")
                .to_string();
            let mime_type = infer_clipboard_mime_type(&path).to_string();
            results.push(ClipboardFileDto {
                name,
                mime_type,
                bytes,
            });
        }
        Ok(results)
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(Vec::new())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runtime_info_reports_expected_protocol_and_media_target() {
        let info = build_runtime_info("E:/VekkoChat/logs");
        assert_eq!(info.app_name, "Vekko");
        assert_eq!(info.protocol_version, 1);
        assert_eq!(
            info.media_engine_target,
            "Native Rust Media Engine (Planned Phase 8)"
        );
        assert_eq!(info.log_directory, "E:/VekkoChat/logs");
    }

    #[test]
    fn ping_core_returns_pong() {
        assert_eq!(ping_core(), "pong");
    }
}

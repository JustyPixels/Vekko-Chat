use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64_STANDARD};
use uuid::Uuid;
use vox_protocol::{
    AuditLogEntryDto, BanMemberRequest, ChannelCategoryDto, ChannelDto, CommunityBanDto,
    CommunityDetails, CommunitySummary, CreateCategoryRequest, CreateChannelRequest,
    CreateCommunityRequest, CreateInviteRequest, CreateRoleRequest, InviteDto,
    ReorderChannelsRequest, RoleDto, ServerAdminOverviewDto, SmtpTestRequest, SmtpTestResponse,
    TimeoutMemberRequest, UpdateCategoryRequest, UpdateChannelRequest, UpdateCommunityRequest,
    UpdateRoleRequest,
};

use crate::auth_client::AuthHttpClient;

impl AuthHttpClient {
    pub async fn list_communities(
        &self,
        base_url: &str,
        access_token: &str,
    ) -> Result<Vec<CommunitySummary>, String> {
        self.authed_get(base_url, "/api/v1/communities", access_token)
            .await
    }

    pub async fn create_community(
        &self,
        base_url: &str,
        access_token: &str,
        req: &CreateCommunityRequest,
    ) -> Result<CommunityDetails, String> {
        self.post_json(base_url, "/api/v1/communities", req, Some(access_token))
            .await
    }

    pub async fn get_community_details(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
    ) -> Result<CommunityDetails, String> {
        self.authed_get(
            base_url,
            &format!("/api/v1/communities/{community_id}"),
            access_token,
        )
        .await
    }

    pub async fn update_community(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        req: &UpdateCommunityRequest,
    ) -> Result<CommunityDetails, String> {
        self.authed_patch(
            base_url,
            &format!("/api/v1/communities/{community_id}"),
            req,
            access_token,
        )
        .await
    }

    pub async fn delete_community(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/communities/{community_id}"),
            access_token,
        )
        .await
    }

    pub async fn leave_community(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
    ) -> Result<(), String> {
        let _: serde_json::Value = self
            .post_json(
                base_url,
                &format!("/api/v1/communities/{community_id}/leave"),
                &serde_json::json!({}),
                Some(access_token),
            )
            .await?;
        Ok(())
    }

    pub async fn create_channel(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        req: &CreateChannelRequest,
    ) -> Result<ChannelDto, String> {
        self.post_json(
            base_url,
            &format!("/api/v1/communities/{community_id}/channels"),
            req,
            Some(access_token),
        )
        .await
    }

    pub async fn delete_channel(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/channels/{channel_id}"),
            access_token,
        )
        .await
    }

    pub async fn create_role(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        req: &CreateRoleRequest,
    ) -> Result<RoleDto, String> {
        self.post_json(
            base_url,
            &format!("/api/v1/communities/{community_id}/roles"),
            req,
            Some(access_token),
        )
        .await
    }

    pub async fn update_role(
        &self,
        base_url: &str,
        access_token: &str,
        role_id: Uuid,
        req: &UpdateRoleRequest,
    ) -> Result<RoleDto, String> {
        self.authed_patch(
            base_url,
            &format!("/api/v1/roles/{role_id}"),
            req,
            access_token,
        )
        .await
    }

    pub async fn delete_role(
        &self,
        base_url: &str,
        access_token: &str,
        role_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(base_url, &format!("/api/v1/roles/{role_id}"), access_token)
            .await
    }

    pub async fn assign_member_role(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        user_id: Uuid,
        role_id: Uuid,
    ) -> Result<(), String> {
        self.authed_put_empty(
            base_url,
            &format!("/api/v1/communities/{community_id}/members/{user_id}/roles/{role_id}"),
            access_token,
        )
        .await
    }

    pub async fn remove_member_role(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        user_id: Uuid,
        role_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/communities/{community_id}/members/{user_id}/roles/{role_id}"),
            access_token,
        )
        .await
    }

    pub async fn kick_member(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        user_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/communities/{community_id}/members/{user_id}"),
            access_token,
        )
        .await
    }

    pub async fn list_invites(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
    ) -> Result<Vec<InviteDto>, String> {
        self.authed_get(
            base_url,
            &format!("/api/v1/communities/{community_id}/invites"),
            access_token,
        )
        .await
    }

    pub async fn create_invite(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        req: &CreateInviteRequest,
    ) -> Result<InviteDto, String> {
        self.post_json(
            base_url,
            &format!("/api/v1/communities/{community_id}/invites"),
            req,
            Some(access_token),
        )
        .await
    }

    pub async fn join_by_invite(
        &self,
        base_url: &str,
        access_token: &str,
        code: &str,
    ) -> Result<CommunityDetails, String> {
        let trimmed = code.trim();
        self.post_json(
            base_url,
            &format!("/api/v1/invites/{trimmed}/join"),
            &serde_json::json!({}),
            Some(access_token),
        )
        .await
    }

    pub async fn upload_community_media(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        kind: &str,
        file_name: String,
        bytes: Vec<u8>,
    ) -> Result<CommunityDetails, String> {
        let endpoint = match kind {
            "icon" => format!("/api/v1/communities/{community_id}/icon"),
            "banner" => format!("/api/v1/communities/{community_id}/banner"),
            _ => return Err(String::from("Unsupported community media kind.")),
        };
        let part = reqwest::multipart::Part::bytes(bytes).file_name(file_name);
        let form = reqwest::multipart::Form::new().part("file", part);
        let resp = self
            .http
            .post(format!("{base_url}{endpoint}"))
            .bearer_auth(access_token)
            .multipart(form)
            .send()
            .await
            .map_err(|e| format!("Community media upload failed: {e}"))?;
        Self::parse_response(resp).await
    }

    pub async fn delete_community_media(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        kind: &str,
    ) -> Result<CommunityDetails, String> {
        let endpoint = match kind {
            "icon" => format!("/api/v1/communities/{community_id}/icon"),
            "banner" => format!("/api/v1/communities/{community_id}/banner"),
            _ => return Err(String::from("Unsupported community media kind.")),
        };
        let resp = self
            .http
            .delete(format!("{base_url}{endpoint}"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Community media removal failed: {e}"))?;
        Self::parse_response(resp).await
    }

    pub async fn fetch_community_media_data_url(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        kind: &str,
    ) -> Result<String, String> {
        let endpoint = match kind {
            "icon" => format!("/api/v1/communities/{community_id}/media/icon"),
            "banner" => format!("/api/v1/communities/{community_id}/media/banner"),
            _ => return Err(String::from("Unsupported community media kind.")),
        };
        let resp = self
            .http
            .get(format!("{base_url}{endpoint}"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Failed to fetch community media: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!(
                "Community media unavailable (HTTP {})",
                resp.status()
            ));
        }
        let mime = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("image/png")
            .split(';')
            .next()
            .unwrap_or("image/png")
            .trim()
            .to_string();
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading community media: {e}"))?;
        let b64 = BASE64_STANDARD.encode(&bytes);
        Ok(format!("data:{mime};base64,{b64}"))
    }

    pub async fn create_category(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        req: &CreateCategoryRequest,
    ) -> Result<ChannelCategoryDto, String> {
        self.post_json(
            base_url,
            &format!("/api/v1/communities/{community_id}/categories"),
            req,
            Some(access_token),
        )
        .await
    }

    pub async fn update_category(
        &self,
        base_url: &str,
        access_token: &str,
        category_id: Uuid,
        req: &UpdateCategoryRequest,
    ) -> Result<ChannelCategoryDto, String> {
        self.authed_patch(
            base_url,
            &format!("/api/v1/categories/{category_id}"),
            req,
            access_token,
        )
        .await
    }

    pub async fn delete_category(
        &self,
        base_url: &str,
        access_token: &str,
        category_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/categories/{category_id}"),
            access_token,
        )
        .await
    }

    pub async fn update_channel(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
        req: &UpdateChannelRequest,
    ) -> Result<ChannelDto, String> {
        self.authed_patch(
            base_url,
            &format!("/api/v1/channels/{channel_id}"),
            req,
            access_token,
        )
        .await
    }

    pub async fn reorder_channels(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        req: &ReorderChannelsRequest,
    ) -> Result<Vec<ChannelDto>, String> {
        self.authed_put_json(
            base_url,
            &format!("/api/v1/communities/{community_id}/channels/reorder"),
            req,
            access_token,
        )
        .await
    }

    pub async fn list_bans(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
    ) -> Result<Vec<CommunityBanDto>, String> {
        self.authed_get(
            base_url,
            &format!("/api/v1/communities/{community_id}/bans"),
            access_token,
        )
        .await
    }

    pub async fn ban_member(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        user_id: Uuid,
        req: &BanMemberRequest,
    ) -> Result<(), String> {
        self.authed_put_no_content(
            base_url,
            &format!("/api/v1/communities/{community_id}/bans/{user_id}"),
            req,
            access_token,
        )
        .await
    }

    pub async fn unban_member(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        user_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/communities/{community_id}/bans/{user_id}"),
            access_token,
        )
        .await
    }

    pub async fn timeout_member(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        user_id: Uuid,
        req: &TimeoutMemberRequest,
    ) -> Result<(), String> {
        self.authed_put_no_content(
            base_url,
            &format!("/api/v1/communities/{community_id}/members/{user_id}/timeout"),
            req,
            access_token,
        )
        .await
    }

    pub async fn list_community_audit_logs(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        action: Option<&str>,
        limit: Option<i64>,
    ) -> Result<Vec<AuditLogEntryDto>, String> {
        let mut path = format!(
            "/api/v1/communities/{community_id}/audit-logs?limit={}",
            limit.unwrap_or(50)
        );
        if let Some(a) = action.filter(|s| !s.trim().is_empty()) {
            path.push_str(&format!("&action={}", a.trim()));
        }
        self.authed_get(base_url, &path, access_token).await
    }

    pub async fn get_admin_overview(
        &self,
        base_url: &str,
        access_token: &str,
    ) -> Result<ServerAdminOverviewDto, String> {
        self.authed_get(base_url, "/api/v1/admin/overview", access_token)
            .await
    }

    pub async fn list_admin_audit_logs(
        &self,
        base_url: &str,
        access_token: &str,
        limit: Option<i64>,
    ) -> Result<Vec<AuditLogEntryDto>, String> {
        self.authed_get(
            base_url,
            &format!("/api/v1/admin/audit-logs?limit={}", limit.unwrap_or(50)),
            access_token,
        )
        .await
    }

    pub async fn admin_test_smtp(
        &self,
        base_url: &str,
        access_token: &str,
        req: &SmtpTestRequest,
    ) -> Result<SmtpTestResponse, String> {
        self.post_json(base_url, "/api/v1/admin/smtp/test", req, Some(access_token))
            .await
    }
}

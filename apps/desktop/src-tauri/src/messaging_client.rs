use uuid::Uuid;
use vox_protocol::{
    ApiErrorEnvelope, AttachmentDto, CommunityEmojiDto, CreateMessageRequest, DmThreadDto,
    EditMessageRequest, GifSearchResponse, LinkEmbedDto, MarkReadRequest, MessageDto,
    MessagePageResponse, MessageSearchResponse, NotificationPreferencesDto, OpenDmRequest,
    ReadStateDto, ThreadResponse,
};

use crate::auth_client::AuthHttpClient;

impl AuthHttpClient {
    pub async fn list_messages(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
        before: Option<Uuid>,
        after: Option<Uuid>,
        limit: Option<i64>,
    ) -> Result<Option<MessagePageResponse>, String> {
        let mut params = Vec::new();
        if let Some(b) = before {
            params.push(format!("before={b}"));
        }
        if let Some(a) = after {
            params.push(format!("after={a}"));
        }
        if let Some(l) = limit {
            params.push(format!("limit={l}"));
        }
        let query = if params.is_empty() {
            String::new()
        } else {
            format!("?{}", params.join("&"))
        };
        let response = self
            .http
            .get(format!(
                "{base_url}/api/v1/channels/{channel_id}/messages{query}"
            ))
            .bearer_auth(access_token)
            .send()
            .await;
        match response {
            Err(e) if e.is_connect() || e.is_timeout() => Ok(None),
            Err(e) => Err(format!("Message request failed: {e}")),
            Ok(resp) => Self::parse_response(resp).await.map(Some),
        }
    }

    pub async fn send_message(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
        req: &CreateMessageRequest,
        idempotency_key: Uuid,
    ) -> Result<MessageDto, String> {
        self.post_json_idempotent(
            base_url,
            &format!("/api/v1/channels/{channel_id}/messages"),
            req,
            access_token,
            idempotency_key,
        )
        .await
    }

    pub async fn edit_message(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
        message_id: Uuid,
        req: &EditMessageRequest,
    ) -> Result<MessageDto, String> {
        self.authed_patch(
            base_url,
            &format!("/api/v1/channels/{channel_id}/messages/{message_id}"),
            req,
            access_token,
        )
        .await
    }

    pub async fn delete_message(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
        message_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/channels/{channel_id}/messages/{message_id}"),
            access_token,
        )
        .await
    }

    pub async fn add_reaction(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
        message_id: Uuid,
        emoji: &str,
    ) -> Result<(), String> {
        let encoded = reqwest::Url::parse("http://placeholder/")
            .map(|mut u| {
                if let Ok(mut segs) = u.path_segments_mut() {
                    segs.push(emoji);
                }
                u.path().trim_start_matches('/').to_string()
            })
            .unwrap_or_else(|_| emoji.to_string());
        self.authed_put_empty(
            base_url,
            &format!("/api/v1/channels/{channel_id}/messages/{message_id}/reactions/{encoded}"),
            access_token,
        )
        .await
    }

    pub async fn remove_reaction(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
        message_id: Uuid,
        emoji: &str,
    ) -> Result<(), String> {
        let encoded = reqwest::Url::parse("http://placeholder/")
            .map(|mut u| {
                if let Ok(mut segs) = u.path_segments_mut() {
                    segs.push(emoji);
                }
                u.path().trim_start_matches('/').to_string()
            })
            .unwrap_or_else(|_| emoji.to_string());
        self.authed_delete(
            base_url,
            &format!("/api/v1/channels/{channel_id}/messages/{message_id}/reactions/{encoded}"),
            access_token,
        )
        .await
    }

    pub async fn send_typing(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
    ) -> Result<(), String> {
        self.authed_post_empty(
            base_url,
            &format!("/api/v1/channels/{channel_id}/typing"),
            access_token,
        )
        .await
    }

    pub async fn mark_read(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
        req: &MarkReadRequest,
    ) -> Result<ReadStateDto, String> {
        self.post_json(
            base_url,
            &format!("/api/v1/channels/{channel_id}/read"),
            req,
            Some(access_token),
        )
        .await
    }

    pub async fn list_read_states(
        &self,
        base_url: &str,
        access_token: &str,
    ) -> Result<Vec<ReadStateDto>, String> {
        self.authed_get(base_url, "/api/v1/read-states", access_token)
            .await
    }

    pub async fn list_dms(
        &self,
        base_url: &str,
        access_token: &str,
    ) -> Result<Vec<DmThreadDto>, String> {
        self.authed_get(base_url, "/api/v1/dms", access_token).await
    }

    pub async fn open_dm(
        &self,
        base_url: &str,
        access_token: &str,
        req: &OpenDmRequest,
    ) -> Result<DmThreadDto, String> {
        self.post_json(base_url, "/api/v1/dms", req, Some(access_token))
            .await
    }

    pub async fn upload_attachment(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
        file_name: String,
        bytes: Vec<u8>,
        content_type: Option<String>,
    ) -> Result<AttachmentDto, String> {
        let mut part = reqwest::multipart::Part::bytes(bytes).file_name(file_name);
        if let Some(ct) = content_type {
            part = part
                .mime_str(&ct)
                .map_err(|e| format!("Invalid content type: {e}"))?;
        }
        let form = reqwest::multipart::Form::new()
            .text("channel_id", channel_id.to_string())
            .part("file", part);

        let resp = self
            .http
            .post(format!("{base_url}/api/v1/attachments"))
            .bearer_auth(access_token)
            .multipart(form)
            .send()
            .await
            .map_err(|e| format!("Failed uploading attachment: {e}"))?;

        let status = resp.status();
        let body = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading upload response: {e}"))?;
        if status.is_success() {
            serde_json::from_slice(&body)
                .map_err(|e| format!("Invalid attachment response from server: {e}"))
        } else if let Ok(err) = serde_json::from_slice::<ApiErrorEnvelope>(&body) {
            Err(err.error.message)
        } else {
            Err(format!("Upload failed with HTTP {status}"))
        }
    }

    pub async fn download_attachment_bytes(
        &self,
        base_url: &str,
        access_token: &str,
        attachment_id: Uuid,
        inline: bool,
    ) -> Result<(String, String, Vec<u8>), String> {
        let query = if inline { "?inline=true" } else { "" };
        let resp = self
            .http
            .get(format!(
                "{base_url}/api/v1/attachments/{attachment_id}{query}"
            ))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Failed downloading attachment: {e}"))?;

        let status = resp.status();
        if !status.is_success() {
            let body = resp.bytes().await.unwrap_or_default();
            if let Ok(err) = serde_json::from_slice::<ApiErrorEnvelope>(&body) {
                return Err(err.error.message);
            }
            return Err(format!("Download failed with HTTP {status}"));
        }

        let mime_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("application/octet-stream")
            .to_string();

        let file_name = resp
            .headers()
            .get(reqwest::header::CONTENT_DISPOSITION)
            .and_then(|v| v.to_str().ok())
            .and_then(|cd| cd.split("filename=\"").nth(1))
            .and_then(|rest| rest.strip_suffix('"'))
            .unwrap_or("attachment")
            .to_string();

        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading attachment bytes: {e}"))?
            .to_vec();

        Ok((file_name, mime_type, bytes))
    }

    pub async fn get_notification_preferences(
        &self,
        base_url: &str,
        access_token: &str,
    ) -> Result<NotificationPreferencesDto, String> {
        self.authed_get(
            base_url,
            "/api/v1/users/me/notification-preferences",
            access_token,
        )
        .await
    }

    pub async fn update_notification_preferences(
        &self,
        base_url: &str,
        access_token: &str,
        prefs: &NotificationPreferencesDto,
    ) -> Result<NotificationPreferencesDto, String> {
        let resp = self
            .http
            .put(format!(
                "{base_url}/api/v1/users/me/notification-preferences"
            ))
            .bearer_auth(access_token)
            .json(prefs)
            .send()
            .await
            .map_err(|e| format!("Could not reach Vekko server: {e}"))?;

        let status = resp.status();
        let body = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading server response: {e}"))?;
        if status.is_success() {
            serde_json::from_slice(&body).map_err(|e| format!("Invalid preferences response: {e}"))
        } else if let Ok(err) = serde_json::from_slice::<ApiErrorEnvelope>(&body) {
            Err(err.error.message)
        } else {
            Err(format!("Request failed with HTTP {status}"))
        }
    }

    pub async fn list_pinned_messages(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
    ) -> Result<Vec<MessageDto>, String> {
        self.authed_get(
            base_url,
            &format!("/api/v1/channels/{channel_id}/pins"),
            access_token,
        )
        .await
    }

    pub async fn pin_message(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
        message_id: Uuid,
    ) -> Result<MessageDto, String> {
        let resp = self
            .http
            .put(format!(
                "{base_url}/api/v1/channels/{channel_id}/pins/{message_id}"
            ))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Could not reach Vekko server: {e}"))?;
        let status = resp.status();
        let body = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading server response: {e}"))?;
        if status.is_success() {
            serde_json::from_slice(&body).map_err(|e| format!("Invalid pin response: {e}"))
        } else if let Ok(err) = serde_json::from_slice::<ApiErrorEnvelope>(&body) {
            Err(err.error.message)
        } else {
            Err(format!("Pin request failed with HTTP {status}"))
        }
    }

    pub async fn unpin_message(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
        message_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/channels/{channel_id}/pins/{message_id}"),
            access_token,
        )
        .await
    }

    pub async fn get_thread(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Uuid,
        message_id: Uuid,
        before: Option<Uuid>,
        limit: Option<i64>,
    ) -> Result<ThreadResponse, String> {
        let mut params = Vec::new();
        if let Some(b) = before {
            params.push(format!("before={b}"));
        }
        if let Some(l) = limit {
            params.push(format!("limit={l}"));
        }
        let query = if params.is_empty() {
            String::new()
        } else {
            format!("?{}", params.join("&"))
        };
        self.authed_get(
            base_url,
            &format!("/api/v1/channels/{channel_id}/messages/{message_id}/thread{query}"),
            access_token,
        )
        .await
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn search_messages(
        &self,
        base_url: &str,
        access_token: &str,
        channel_id: Option<Uuid>,
        community_id: Option<Uuid>,
        query: &str,
        author_id: Option<Uuid>,
        has_attachments: Option<bool>,
        limit: Option<i64>,
    ) -> Result<MessageSearchResponse, String> {
        let endpoint = if let Some(cid) = channel_id {
            format!("{base_url}/api/v1/channels/{cid}/messages/search")
        } else if let Some(comm_id) = community_id {
            format!("{base_url}/api/v1/communities/{comm_id}/messages/search")
        } else {
            return Err(String::from(
                "Either channel_id or community_id is required for search.",
            ));
        };
        let mut url =
            reqwest::Url::parse(&endpoint).map_err(|e| format!("Invalid search URL: {e}"))?;
        {
            let mut pairs = url.query_pairs_mut();
            pairs.append_pair("q", query);
            if let Some(aid) = author_id {
                pairs.append_pair("author_id", &aid.to_string());
            }
            if let Some(has_att) = has_attachments {
                pairs.append_pair("has_attachments", if has_att { "true" } else { "false" });
            }
            if let Some(l) = limit {
                pairs.append_pair("limit", &l.to_string());
            }
        }
        let resp = self
            .http
            .get(url)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Could not reach Vekko server: {e}"))?;
        let status = resp.status();
        let body = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading search response: {e}"))?;
        if status.is_success() {
            serde_json::from_slice(&body).map_err(|e| format!("Invalid search response: {e}"))
        } else if let Ok(err) = serde_json::from_slice::<ApiErrorEnvelope>(&body) {
            Err(err.error.message)
        } else {
            Err(format!("Search failed with HTTP {status}"))
        }
    }

    pub async fn list_community_emojis(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
    ) -> Result<Vec<CommunityEmojiDto>, String> {
        self.authed_get(
            base_url,
            &format!("/api/v1/communities/{community_id}/emojis"),
            access_token,
        )
        .await
    }

    pub async fn upload_community_emoji(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        name: &str,
        file_name: String,
        bytes: Vec<u8>,
    ) -> Result<CommunityEmojiDto, String> {
        let part = reqwest::multipart::Part::bytes(bytes).file_name(file_name);
        let form = reqwest::multipart::Form::new()
            .text("name", name.to_string())
            .part("file", part);
        let resp = self
            .http
            .post(format!(
                "{base_url}/api/v1/communities/{community_id}/emojis"
            ))
            .bearer_auth(access_token)
            .multipart(form)
            .send()
            .await
            .map_err(|e| format!("Failed uploading emoji: {e}"))?;
        let status = resp.status();
        let body = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading emoji upload response: {e}"))?;
        if status.is_success() {
            serde_json::from_slice(&body).map_err(|e| format!("Invalid emoji response: {e}"))
        } else if let Ok(err) = serde_json::from_slice::<ApiErrorEnvelope>(&body) {
            Err(err.error.message)
        } else {
            Err(format!("Emoji upload failed with HTTP {status}"))
        }
    }

    pub async fn delete_community_emoji(
        &self,
        base_url: &str,
        access_token: &str,
        community_id: Uuid,
        emoji_id: Uuid,
    ) -> Result<(), String> {
        self.authed_delete(
            base_url,
            &format!("/api/v1/communities/{community_id}/emojis/{emoji_id}"),
            access_token,
        )
        .await
    }

    pub async fn fetch_emoji_image(
        &self,
        base_url: &str,
        access_token: &str,
        emoji_id: Uuid,
    ) -> Result<(String, Vec<u8>), String> {
        let resp = self
            .http
            .get(format!("{base_url}/api/v1/emojis/{emoji_id}/image"))
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Failed fetching emoji image: {e}"))?;
        let status = resp.status();
        if !status.is_success() {
            return Err(format!("Emoji image failed with HTTP {status}"));
        }
        let mime_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("image/png")
            .to_string();
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading emoji bytes: {e}"))?
            .to_vec();
        Ok((mime_type, bytes))
    }

    pub async fn fetch_link_preview(
        &self,
        base_url: &str,
        access_token: &str,
        target_url: &str,
    ) -> Result<LinkEmbedDto, String> {
        let mut url = reqwest::Url::parse(&format!("{base_url}/api/v1/embeds/preview"))
            .map_err(|e| format!("Invalid preview URL: {e}"))?;
        url.query_pairs_mut().append_pair("url", target_url);
        let resp = self
            .http
            .get(url)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Failed fetching link preview: {e}"))?;
        let status = resp.status();
        let body = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading link preview: {e}"))?;
        if status.is_success() {
            serde_json::from_slice(&body).map_err(|e| format!("Invalid embed response: {e}"))
        } else if let Ok(err) = serde_json::from_slice::<ApiErrorEnvelope>(&body) {
            Err(err.error.message)
        } else {
            Err(format!("Preview failed with HTTP {status}"))
        }
    }

    pub async fn fetch_embed_image(
        &self,
        base_url: &str,
        access_token: &str,
        image_url: &str,
    ) -> Result<(String, Vec<u8>), String> {
        let mut url = reqwest::Url::parse(&format!("{base_url}/api/v1/embeds/image"))
            .map_err(|e| format!("Invalid embed image URL: {e}"))?;
        url.query_pairs_mut().append_pair("url", image_url);
        let resp = self
            .http
            .get(url)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Failed fetching embed image: {e}"))?;
        let status = resp.status();
        if !status.is_success() {
            return Err(format!("Embed image failed with HTTP {status}"));
        }
        let mime_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("image/png")
            .to_string();
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading embed image bytes: {e}"))?
            .to_vec();
        Ok((mime_type, bytes))
    }

    pub async fn search_gifs(
        &self,
        base_url: &str,
        access_token: &str,
        query: Option<&str>,
    ) -> Result<GifSearchResponse, String> {
        let endpoint = match query.map(str::trim).filter(|q| !q.is_empty()) {
            Some(q) => {
                let mut url = reqwest::Url::parse(&format!("{base_url}/api/v1/gifs/search"))
                    .map_err(|e| format!("Invalid GIF search URL: {e}"))?;
                url.query_pairs_mut().append_pair("q", q);
                url.to_string()
            }
            None => format!("{base_url}/api/v1/gifs/trending"),
        };
        let resp = self
            .http
            .get(endpoint)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Failed fetching GIFs: {e}"))?;
        let status = resp.status();
        let body = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed reading GIFs response: {e}"))?;
        if status.is_success() {
            serde_json::from_slice(&body).map_err(|e| format!("Invalid GIFs response: {e}"))
        } else if let Ok(err) = serde_json::from_slice::<ApiErrorEnvelope>(&body) {
            Err(err.error.message)
        } else {
            Err(format!("GIF search failed with HTTP {status}"))
        }
    }
}

use std::path::Path;

use serde::{Deserialize, Serialize};
use sqlx::{
    SqlitePool,
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions},
};
use uuid::Uuid;
use vox_protocol::{
    CreateMessageRequest, MessageDto, NotificationPreferencesDto, OutboxMessageDto,
    VoiceSettingsDto, WizardStepState,
};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DesktopSettingsDto {
    #[serde(default = "default_true")]
    pub minimize_to_tray: bool,
    #[serde(default)]
    pub launch_on_boot: bool,
    #[serde(default)]
    pub mute_shortcut: Option<String>,
    #[serde(default)]
    pub deafen_shortcut: Option<String>,
}

const fn default_true() -> bool {
    true
}

impl Default for DesktopSettingsDto {
    fn default() -> Self {
        Self {
            minimize_to_tray: true,
            launch_on_boot: false,
            mute_shortcut: None,
            deafen_shortcut: None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct ServerProfileRecord {
    pub server_url: String,
    pub server_name: String,
    pub active_user_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ClientStorage {
    pool: SqlitePool,
}

impl ClientStorage {
    pub async fn open(db_path: &Path) -> Result<Self, sqlx::Error> {
        if let Some(parent) = db_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }

        let options = SqliteConnectOptions::new()
            .filename(db_path)
            .create_if_missing(true)
            .journal_mode(SqliteJournalMode::Wal);

        let pool = SqlitePoolOptions::new()
            .max_connections(4)
            .connect_with(options)
            .await?;

        let storage = Self { pool };
        storage.init_schema().await?;
        Ok(storage)
    }

    async fn init_schema(&self) -> Result<(), sqlx::Error> {
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS wizard_state (
                id              INTEGER PRIMARY KEY CHECK (id = 1),
                step            INTEGER NOT NULL DEFAULT 1,
                completed       INTEGER NOT NULL DEFAULT 0,
                server_url      TEXT,
                pending_email   TEXT,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS server_profiles (
                server_url      TEXT PRIMARY KEY,
                server_name     TEXT NOT NULL,
                active_user_id  TEXT,
                is_active       INTEGER NOT NULL DEFAULT 1,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS account_messages (
                owner TEXT NOT NULL, id TEXT NOT NULL, channel_id TEXT NOT NULL,
                payload_json TEXT NOT NULL, PRIMARY KEY(owner,id)
            )
            "#,
        )
        .execute(&self.pool)
        .await?;
        sqlx::query("CREATE INDEX IF NOT EXISTS account_history ON account_messages(owner,channel_id,id DESC)").execute(&self.pool).await?;
        // Legacy rows have no reliable owner. Leave those tables untouched and never replay them.
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS account_outbox (
                owner TEXT NOT NULL, nonce TEXT NOT NULL, channel_id TEXT NOT NULL,
                request TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
                last_error TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY(owner,nonce)
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS account_notifications (
                owner TEXT PRIMARY KEY,
                payload_json    TEXT NOT NULL,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS desktop_settings (
                id              INTEGER PRIMARY KEY CHECK (id = 1),
                payload_json    TEXT NOT NULL,
                updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            "#,
        )
        .execute(&self.pool)
        .await?;

        sqlx::query("CREATE TABLE IF NOT EXISTS voice_settings (id INTEGER PRIMARY KEY CHECK(id=1), settings TEXT NOT NULL)").execute(&self.pool).await?;
        Ok(())
    }

    pub async fn voice_settings(&self) -> Result<VoiceSettingsDto, sqlx::Error> {
        let row = sqlx::query_scalar::<_, sqlx::types::Json<VoiceSettingsDto>>(
            "SELECT settings FROM voice_settings WHERE id=1",
        )
        .fetch_optional(&self.pool)
        .await?;
        Ok(row.map(|value| value.0).unwrap_or_default())
    }

    pub async fn save_voice_settings(
        &self,
        settings: &VoiceSettingsDto,
    ) -> Result<(), sqlx::Error> {
        sqlx::query("INSERT OR REPLACE INTO voice_settings(id,settings) VALUES(1,?)")
            .bind(sqlx::types::Json(settings))
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn load_wizard_state(&self) -> Result<WizardStepState, sqlx::Error> {
        let row: Option<(i64, i64, Option<String>, Option<String>)> = sqlx::query_as(
            "SELECT step, completed, server_url, pending_email FROM wizard_state WHERE id = 1",
        )
        .fetch_optional(&self.pool)
        .await?;

        Ok(match row {
            Some((step, completed, server_url, pending_email)) => WizardStepState {
                step: u8::try_from(step.clamp(1, 7)).unwrap_or(1),
                completed: completed != 0,
                server_url,
                pending_email,
            },
            None => WizardStepState {
                step: 1,
                completed: false,
                server_url: None,
                pending_email: None,
            },
        })
    }

    pub async fn save_wizard_state(&self, state: &WizardStepState) -> Result<(), sqlx::Error> {
        sqlx::query(
            r#"
            INSERT INTO wizard_state (id, step, completed, server_url, pending_email, updated_at)
            VALUES (1, $1, $2, $3, $4, CURRENT_TIMESTAMP)
            ON CONFLICT (id)
            DO UPDATE SET
                step = EXCLUDED.step,
                completed = EXCLUDED.completed,
                server_url = EXCLUDED.server_url,
                pending_email = EXCLUDED.pending_email,
                updated_at = CURRENT_TIMESTAMP
            "#,
        )
        .bind(i64::from(state.step.clamp(1, 7)))
        .bind(if state.completed { 1_i64 } else { 0_i64 })
        .bind(&state.server_url)
        .bind(&state.pending_email)
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn save_server_profile(
        &self,
        server_url: &str,
        server_name: &str,
        active_user_id: Option<&str>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query("UPDATE server_profiles SET is_active = 0")
            .execute(&self.pool)
            .await?;

        sqlx::query(
            r#"
            INSERT INTO server_profiles (server_url, server_name, active_user_id, is_active, updated_at)
            VALUES ($1, $2, $3, 1, CURRENT_TIMESTAMP)
            ON CONFLICT (server_url)
            DO UPDATE SET
                server_name = EXCLUDED.server_name,
                active_user_id = COALESCE(EXCLUDED.active_user_id, server_profiles.active_user_id),
                is_active = 1,
                updated_at = CURRENT_TIMESTAMP
            "#,
        )
        .bind(server_url)
        .bind(server_name)
        .bind(active_user_id)
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    pub async fn load_active_server_profile(
        &self,
    ) -> Result<Option<ServerProfileRecord>, sqlx::Error> {
        let row: Option<(String, String, Option<String>)> = sqlx::query_as(
            "SELECT server_url, server_name, active_user_id FROM server_profiles WHERE is_active = 1 LIMIT 1",
        )
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(
            |(server_url, server_name, active_user_id)| ServerProfileRecord {
                server_url,
                server_name,
                active_user_id,
            },
        ))
    }

    pub async fn cache_messages(
        &self,
        owner: &str,
        snapshot: Option<Uuid>,
        messages: &[MessageDto],
    ) -> Result<(), sqlx::Error> {
        let mut tx = self.pool.begin().await?;
        if let Some(channel) = snapshot {
            sqlx::query("DELETE FROM account_messages WHERE owner=? AND channel_id=?")
                .bind(owner)
                .bind(channel.to_string())
                .execute(&mut *tx)
                .await?;
        }
        for msg in messages
            .iter()
            .filter(|m| m.thread_root_id.is_none() && m.deleted_at.is_none())
        {
            sqlx::query("INSERT OR REPLACE INTO account_messages(owner,id,channel_id,payload_json) VALUES(?,?,?,?)")
            .bind(owner).bind(msg.id.to_string()).bind(msg.channel_id.to_string()).bind(sqlx::types::Json(msg)).execute(&mut *tx).await?;
        }
        tx.commit().await
    }

    pub async fn invalidate(
        &self,
        owner: &str,
        channel: Uuid,
        id: Option<Uuid>,
    ) -> Result<(), sqlx::Error> {
        sqlx::query(
            "DELETE FROM account_messages WHERE owner=? AND channel_id=? AND id=COALESCE(?,id)",
        )
        .bind(owner)
        .bind(channel.to_string())
        .bind(id.map(|v| v.to_string()))
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn load_cached_messages(
        &self,
        owner: &str,
        channel: Uuid,
        limit: i64,
    ) -> Result<Vec<MessageDto>, sqlx::Error> {
        let rows=sqlx::query_scalar::<_,sqlx::types::Json<MessageDto>>("SELECT payload_json FROM account_messages WHERE owner=? AND channel_id=? ORDER BY id DESC LIMIT ?")
        .bind(owner).bind(channel.to_string()).bind(limit.clamp(1,100)).fetch_all(&self.pool).await?;
        Ok(rows.into_iter().rev().map(|v| v.0).collect())
    }

    pub async fn enqueue_outbox(
        &self,
        owner: &str,
        nonce: Uuid,
        channel: Uuid,
        request: &CreateMessageRequest,
    ) -> Result<(), sqlx::Error> {
        sqlx::query("INSERT INTO account_outbox(owner,nonce,channel_id,request) VALUES(?,?,?,?)")
            .bind(owner)
            .bind(nonce.to_string())
            .bind(channel.to_string())
            .bind(sqlx::types::Json(request))
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn queued_request(
        &self,
        owner: &str,
        nonce: Uuid,
        channel: Uuid,
    ) -> Result<CreateMessageRequest, sqlx::Error> {
        Ok(
            sqlx::query_scalar::<_, sqlx::types::Json<CreateMessageRequest>>(
                "SELECT request FROM account_outbox WHERE owner=? AND nonce=? AND channel_id=?",
            )
            .bind(owner)
            .bind(nonce.to_string())
            .bind(channel.to_string())
            .fetch_one(&self.pool)
            .await?
            .0,
        )
    }

    pub async fn mark_outbox_failed(
        &self,
        owner: &str,
        nonce: Uuid,
        error: &str,
        retry: bool,
    ) -> Result<(), sqlx::Error> {
        sqlx::query("UPDATE account_outbox SET status=?,last_error=? WHERE owner=? AND nonce=?")
            .bind(if retry { "retry" } else { "failed" })
            .bind(error)
            .bind(owner)
            .bind(nonce.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn remove_outbox(&self, owner: &str, nonce: Uuid) -> Result<(), sqlx::Error> {
        sqlx::query("DELETE FROM account_outbox WHERE owner=? AND nonce=?")
            .bind(owner)
            .bind(nonce.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    pub async fn list_outbox(
        &self,
        owner: &str,
        channel: Option<Uuid>,
    ) -> Result<Vec<OutboxMessageDto>, sqlx::Error> {
        let rows=sqlx::query_as::<_,(String,sqlx::types::Json<CreateMessageRequest>,String,Option<String>,String)>(
            "SELECT channel_id,request,status,last_error,created_at FROM account_outbox WHERE owner=? AND channel_id=COALESCE(?,channel_id) ORDER BY rowid")
            .bind(owner).bind(channel.map(|v|v.to_string())).fetch_all(&self.pool).await?;
        rows.into_iter()
            .map(
                |(channel, sqlx::types::Json(req), status, last_error, created_at)| {
                    Ok(OutboxMessageDto {
                        channel_id: Uuid::parse_str(&channel)
                            .map_err(|e| sqlx::Error::Decode(e.into()))?,
                        client_nonce: req
                            .client_nonce
                            .ok_or_else(|| sqlx::Error::Protocol("Missing queued nonce".into()))?,
                        content: req.content,
                        reply_to_id: req.reply_to_id,
                        status,
                        last_error,
                        created_at,
                    })
                },
            )
            .collect()
    }

    pub async fn load_notification_preferences(
        &self,
        owner: &str,
    ) -> Result<NotificationPreferencesDto, sqlx::Error> {
        let row: Option<(String,)> =
            sqlx::query_as("SELECT payload_json FROM account_notifications WHERE owner = ?")
                .bind(owner)
                .fetch_optional(&self.pool)
                .await?;
        Ok(row
            .and_then(|(json,)| serde_json::from_str(&json).ok())
            .unwrap_or_default())
    }

    pub async fn save_notification_preferences(
        &self,
        owner: &str,
        prefs: &NotificationPreferencesDto,
    ) -> Result<(), sqlx::Error> {
        let json = serde_json::to_string(prefs).unwrap_or_else(|_| String::from("{}"));
        sqlx::query(
            r#"
            INSERT INTO account_notifications (owner, payload_json, updated_at)
            VALUES (?, ?, CURRENT_TIMESTAMP)
            ON CONFLICT(owner) DO UPDATE SET
                payload_json = excluded.payload_json,
                updated_at = CURRENT_TIMESTAMP
            "#,
        )
        .bind(owner)
        .bind(json)
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    pub async fn load_desktop_settings(&self) -> Result<DesktopSettingsDto, sqlx::Error> {
        let row: Option<(String,)> =
            sqlx::query_as("SELECT payload_json FROM desktop_settings WHERE id = 1")
                .fetch_optional(&self.pool)
                .await?;
        Ok(match row {
            Some((raw,)) => serde_json::from_str::<DesktopSettingsDto>(&raw).unwrap_or_default(),
            None => DesktopSettingsDto::default(),
        })
    }

    pub async fn save_desktop_settings(
        &self,
        settings: &DesktopSettingsDto,
    ) -> Result<(), sqlx::Error> {
        let json = serde_json::to_string(settings).unwrap_or_else(|_| String::from("{}"));
        sqlx::query(
            r#"
            INSERT INTO desktop_settings (id, payload_json, updated_at)
            VALUES (1, $1, CURRENT_TIMESTAMP)
            ON CONFLICT(id) DO UPDATE SET
                payload_json = excluded.payload_json,
                updated_at = CURRENT_TIMESTAMP
            "#,
        )
        .bind(json)
        .execute(&self.pool)
        .await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn persists_and_reloads_resumable_wizard_state() {
        let dir = std::env::temp_dir().join(format!("vox_test_{}", vox_protocol::new_id()));
        let db_path = dir.join("client.db");

        let storage = ClientStorage::open(&db_path)
            .await
            .expect("sqlite should open");
        let initial = storage.load_wizard_state().await.expect("load initial");
        assert_eq!(initial.step, 1);
        assert!(!initial.completed);

        let updated = WizardStepState {
            step: 3,
            completed: false,
            server_url: Some(String::from("https://vekko.example.com")),
            pending_email: Some(String::from("alice@example.com")),
        };
        storage
            .save_wizard_state(&updated)
            .await
            .expect("save wizard");

        let reloaded = storage.load_wizard_state().await.expect("reload wizard");
        assert_eq!(reloaded, updated);

        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    async fn persists_cached_messages_and_outbox_lifecycle() {
        let dir = std::env::temp_dir().join(format!("vox_msg_test_{}", vox_protocol::new_id()));
        let db_path = dir.join("client.db");
        let storage = ClientStorage::open(&db_path)
            .await
            .expect("sqlite should open");

        let settings = VoiceSettingsDto {
            input_mode: "ptt".into(),
            ..Default::default()
        };
        storage.save_voice_settings(&settings).await.unwrap();
        assert_eq!(storage.voice_settings().await.unwrap(), settings);
        let channel_id = vox_protocol::new_id();
        let author_id = vox_protocol::new_id();
        let msg = MessageDto {
            id: vox_protocol::new_id(),
            channel_id,
            community_id: None,
            author_id,
            author_username: String::from("alice"),
            author_tag: String::from("0001"),
            author_display_name: String::from("Alice"),
            author_avatar_key: None,
            reply_to_id: None,
            reply_preview: None,
            client_nonce: None,
            content: String::from("Hello cached SQLite"),
            embeds_allowed: false,
            mentions_everyone: false,
            mentioned_user_ids: Vec::new(),
            reactions: Vec::new(),
            attachments: Vec::new(),
            pinned_at: None,
            pinned_by: None,
            thread_root_id: None,
            thread_reply_count: 0,
            thread_last_reply_at: None,
            edited_at: None,
            deleted_at: None,
            created_at: String::from("2026-12-04T00:00:00Z"),
        };

        storage
            .cache_messages("a", Some(channel_id), std::slice::from_ref(&msg))
            .await
            .expect("cache message");
        let loaded = storage
            .load_cached_messages("a", channel_id, 50)
            .await
            .expect("load cached");
        assert_eq!(loaded, std::slice::from_ref(&msg));

        let nonce = vox_protocol::new_id();
        assert!(
            storage
                .load_cached_messages("b", channel_id, 50)
                .await
                .unwrap()
                .is_empty()
        );
        storage
            .invalidate("a", channel_id, Some(msg.id))
            .await
            .unwrap();
        assert!(
            storage
                .load_cached_messages("a", channel_id, 50)
                .await
                .unwrap()
                .is_empty()
        );
        storage
            .cache_messages("a", None, std::slice::from_ref(&msg))
            .await
            .unwrap();
        storage
            .cache_messages("a", Some(channel_id), &[])
            .await
            .unwrap();
        assert!(
            storage
                .load_cached_messages("a", channel_id, 50)
                .await
                .unwrap()
                .is_empty()
        );
        let request = CreateMessageRequest {
            content: "Offline queued msg".into(),
            client_nonce: Some(nonce),
            reply_to_id: Some(msg.id),
            attachment_ids: vec![author_id],
            thread_root_id: Some(msg.id),
        };
        storage
            .enqueue_outbox("a", nonce, channel_id, &request)
            .await
            .expect("enqueue outbox");
        storage
            .mark_outbox_failed("a", nonce, "network timeout", false)
            .await
            .expect("mark failed");

        let outbox = storage
            .list_outbox("a", Some(channel_id))
            .await
            .expect("list outbox");
        assert_eq!(outbox.len(), 1);
        assert_eq!(outbox[0].status, "failed");
        assert_eq!(outbox[0].last_error.as_deref(), Some("network timeout"));

        assert!(storage.list_outbox("b", None).await.unwrap().is_empty());
        assert!(
            storage
                .queued_request("b", nonce, channel_id)
                .await
                .is_err()
        );
        storage.remove_outbox("b", nonce).await.unwrap();
        assert_eq!(
            storage
                .queued_request("a", nonce, channel_id)
                .await
                .unwrap(),
            request
        );
        storage
            .remove_outbox("a", nonce)
            .await
            .expect("remove outbox");
        let outbox_after = storage
            .list_outbox("a", Some(channel_id))
            .await
            .expect("list outbox after");
        assert!(outbox_after.is_empty());

        let _ = std::fs::remove_dir_all(dir);
    }
}

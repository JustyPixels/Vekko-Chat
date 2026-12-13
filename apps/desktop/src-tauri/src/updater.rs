use std::sync::atomic::Ordering;

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager};

use crate::DesktopState;

const GITHUB_RELEASES_API: &str = "https://api.github.com/repos/JustyPixels/Vox/releases/latest";
const ALLOWED_RELEASE_PREFIX: &str = "https://github.com/JustyPixels/Vox/releases/download/";

#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub release_notes: String,
    pub installer_url: Option<String>,
    pub checksums_url: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    html_url: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
}

pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let cleaned = raw.trim().trim_start_matches(['v', 'V']);
    let core = cleaned.split('-').next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    Some((major, minor, patch))
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver(current), parse_semver(latest)) {
        (Some(cur), Some(lat)) => lat > cur,
        _ => false,
    }
}

pub fn is_allowed_release_download_url(url: &str) -> bool {
    url.starts_with(ALLOWED_RELEASE_PREFIX)
}

pub fn parse_sha256sums(contents: &str, target_filename: &str) -> Option<String> {
    for line in contents.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let Some(hash) = parts.next() else {
            continue;
        };
        let Some(file) = parts.next() else {
            continue;
        };
        let clean_file = file.trim_start_matches('*');
        if clean_file.eq_ignore_ascii_case(target_filename) && hash.len() == 64 {
            return Some(hash.to_ascii_lowercase());
        }
    }
    None
}

pub async fn check_for_updates(http: &reqwest::Client) -> Result<UpdateCheckResult, String> {
    let resp = http
        .get(GITHUB_RELEASES_API)
        .header(reqwest::header::ACCEPT, "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Failed checking GitHub releases: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "GitHub release check returned HTTP {}",
            resp.status()
        ));
    }

    let release: GitHubRelease = resp
        .json()
        .await
        .map_err(|e| format!("Invalid GitHub release payload: {e}"))?;

    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let latest_version = release
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();
    let update_available = is_newer_version(&current_version, &latest_version);

    let installer_url = release
        .assets
        .iter()
        .find(|a| a.name.ends_with("_x64-setup.exe"))
        .map(|a| a.browser_download_url.clone())
        .filter(|u| is_allowed_release_download_url(u));

    let checksums_url = release
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("SHA256SUMS.txt"))
        .map(|a| a.browser_download_url.clone())
        .filter(|u| is_allowed_release_download_url(u));

    Ok(UpdateCheckResult {
        current_version,
        latest_version,
        update_available,
        release_url: release.html_url,
        release_notes: release.body.chars().take(1500).collect(),
        installer_url,
        checksums_url,
    })
}

pub async fn download_and_launch_update(
    app: &AppHandle,
    http: &reqwest::Client,
    installer_url: &str,
    checksums_url: &str,
) -> Result<(), String> {
    if !is_allowed_release_download_url(installer_url)
        || !is_allowed_release_download_url(checksums_url)
    {
        return Err(String::from(
            "Update download URLs must originate from GitHub JustyPixels/Vox releases.",
        ));
    }

    let file_name = installer_url
        .rsplit('/')
        .next()
        .filter(|s| s.ends_with(".exe") && !s.contains(".."))
        .ok_or_else(|| String::from("Invalid installer filename."))?;

    let sums_resp = http
        .get(checksums_url)
        .send()
        .await
        .map_err(|e| format!("Failed downloading SHA256SUMS.txt: {e}"))?;
    if !sums_resp.status().is_success() {
        return Err(format!(
            "Failed downloading SHA256SUMS.txt (HTTP {})",
            sums_resp.status()
        ));
    }
    let sums_text = sums_resp
        .text()
        .await
        .map_err(|e| format!("Failed reading SHA256SUMS.txt: {e}"))?;
    let expected_hash = parse_sha256sums(&sums_text, file_name)
        .ok_or_else(|| format!("Installer {file_name} was not listed in SHA256SUMS.txt."))?;

    let exe_resp = http
        .get(installer_url)
        .timeout(std::time::Duration::from_secs(180))
        .send()
        .await
        .map_err(|e| format!("Failed downloading installer: {e}"))?;
    if !exe_resp.status().is_success() {
        return Err(format!(
            "Failed downloading installer (HTTP {})",
            exe_resp.status()
        ));
    }
    let bytes = exe_resp
        .bytes()
        .await
        .map_err(|e| format!("Failed reading installer bytes: {e}"))?;

    let actual_hash = hex::encode_lower(&Sha256::digest(&bytes));
    if actual_hash != expected_hash {
        return Err(format!(
            "SHA-256 verification failed for {file_name} (expected {expected_hash}, got {actual_hash})."
        ));
    }

    let update_dir = std::env::temp_dir().join("vox-updates");
    std::fs::create_dir_all(&update_dir)
        .map_err(|e| format!("Failed creating update staging directory: {e}"))?;
    let dest = update_dir.join(file_name);
    std::fs::write(&dest, &bytes).map_err(|e| format!("Failed writing verified installer: {e}"))?;

    std::process::Command::new(&dest)
        .spawn()
        .map_err(|e| format!("Failed launching installer: {e}"))?;

    let state = app.state::<DesktopState>();
    state.quitting.store(true, Ordering::SeqCst);
    app.exit(0);
    Ok(())
}

mod hex {
    pub fn encode_lower(bytes: &[u8]) -> String {
        const HEX: &[u8; 16] = b"0123456789abcdef";
        let mut out = String::with_capacity(bytes.len() * 2);
        for &b in bytes {
            out.push(HEX[(b >> 4) as usize] as char);
            out.push(HEX[(b & 0x0f) as usize] as char);
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_and_parses_sha256sums() {
        assert!(is_newer_version("0.3.1", "0.3.2"));
        assert!(is_newer_version("0.3.1", "v0.4.0"));
        assert!(!is_newer_version("0.3.2", "0.3.2"));
        assert!(!is_newer_version("0.3.2", "0.3.1"));

        let sums = "05919ab46b0cbc7298dd48042731c3c578d0825c7754d9cbd08858b26baf99b3  Vox_0.3.1_x64-setup.exe\n";
        assert_eq!(
            parse_sha256sums(sums, "Vox_0.3.1_x64-setup.exe").as_deref(),
            Some("05919ab46b0cbc7298dd48042731c3c578d0825c7754d9cbd08858b26baf99b3")
        );
        assert!(is_allowed_release_download_url(
            "https://github.com/JustyPixels/Vox/releases/download/v0.3.2/Vox_0.3.2_x64-setup.exe"
        ));
        assert!(!is_allowed_release_download_url(
            "https://evil.example.com/Vox_0.3.2_x64-setup.exe"
        ));
    }
}

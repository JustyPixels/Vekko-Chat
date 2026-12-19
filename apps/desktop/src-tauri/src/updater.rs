use std::{io::Read, sync::atomic::Ordering, time::Duration};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};

use crate::DesktopState;

const GITHUB_RELEASES_API: &str =
    "https://api.github.com/repos/JustyPixels/Vekko-Chat/releases/latest";
const ALLOWED_RELEASE_PREFIX: &str = "https://github.com/JustyPixels/Vekko-Chat/releases/download/";
const MAX_EXE_BYTES: usize = 100 * 1024 * 1024;
const MIN_EXE_BYTES: usize = 100 * 1024;

#[derive(Debug, Clone, Serialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub release_notes: String,
    pub portable_url: Option<String>,
    pub installer_url: Option<String>,
    pub checksums_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdaterProgressEvent {
    pub stage: String,
    pub percent: u8,
    pub detail: String,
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
    if current.contains("-experimental") && !latest.contains("-experimental") {
        return false;
    }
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

pub fn wait_for_parent_pid_arg() {
    #[cfg(target_os = "windows")]
    {
        let mut args = std::env::args();
        while let Some(arg) = args.next() {
            if arg == "--wait-pid"
                && let Some(raw_pid) = args.next()
                && let Ok(pid) = raw_pid.parse::<u32>()
            {
                use windows::Win32::{
                    Foundation::CloseHandle,
                    System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject},
                };
                unsafe {
                    if let Ok(handle) = OpenProcess(PROCESS_SYNCHRONIZE, false, pid) {
                        let _ = WaitForSingleObject(handle, 15_000);
                        let _ = CloseHandle(handle);
                    }
                }
                break;
            }
        }
    }
}

pub fn cleanup_previous_binary() {
    if let Ok(exe) = std::env::current_exe() {
        let old_path = exe.with_extension("exe.old");
        if old_path.exists() {
            let _ = std::fs::remove_file(&old_path);
        }
    }
}

pub fn extract_exe_from_zip(zip_bytes: &[u8]) -> Result<Vec<u8>, String> {
    let cursor = std::io::Cursor::new(zip_bytes);
    let mut archive =
        zip::ZipArchive::new(cursor).map_err(|e| format!("Invalid portable update zip: {e}"))?;

    for idx in 0..archive.len() {
        let file = archive
            .by_index(idx)
            .map_err(|e| format!("Failed reading zip entry: {e}"))?;
        let name = file.name().replace('\\', "/");
        let file_only = name.rsplit('/').next().unwrap_or(&name);
        if file_only.eq_ignore_ascii_case("vekko-chat.exe") {
            let size_hint = usize::try_from(file.size()).unwrap_or(0);
            if size_hint > MAX_EXE_BYTES {
                return Err(String::from("Extracted executable exceeds 100 MiB limit."));
            }
            let mut buf = Vec::with_capacity(size_hint.min(MAX_EXE_BYTES));
            file.take((MAX_EXE_BYTES + 1) as u64)
                .read_to_end(&mut buf)
                .map_err(|e| format!("Failed extracting vekko-chat.exe: {e}"))?;
            if buf.len() > MAX_EXE_BYTES {
                return Err(String::from("Extracted executable exceeds 100 MiB limit."));
            }
            if buf.len() < MIN_EXE_BYTES || !buf.starts_with(b"MZ") {
                return Err(String::from(
                    "Extracted vekko-chat.exe failed executable sanity check.",
                ));
            }
            return Ok(buf);
        }
    }

    Err(String::from(
        "Portable update archive did not contain vekko-chat.exe.",
    ))
}

fn emit_progress(app: &AppHandle, stage: &str, percent: u8, detail: impl Into<String>) {
    let _ = app.emit(
        "vox://updater-progress",
        UpdaterProgressEvent {
            stage: String::from(stage),
            percent,
            detail: detail.into(),
        },
    );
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

    let portable_url = release
        .assets
        .iter()
        .find(|a| a.name.ends_with("_x64-portable.zip"))
        .map(|a| a.browser_download_url.clone())
        .filter(|u| is_allowed_release_download_url(u));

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
        portable_url,
        installer_url,
        checksums_url,
    })
}

async fn download_verified_asset(
    app: &AppHandle,
    http: &reqwest::Client,
    asset_url: &str,
    sums_text: &str,
    file_name: &str,
) -> Result<Vec<u8>, String> {
    let expected_hash = parse_sha256sums(sums_text, file_name)
        .ok_or_else(|| format!("{file_name} was not listed in SHA256SUMS.txt."))?;

    let mut resp = http
        .get(asset_url)
        .timeout(Duration::from_secs(180))
        .send()
        .await
        .map_err(|e| format!("Failed downloading {file_name}: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Failed downloading {file_name} (HTTP {})",
            resp.status()
        ));
    }

    let total = resp.content_length().unwrap_or(0);
    let mut bytes = Vec::with_capacity(usize::try_from(total).unwrap_or(0));
    let mut hasher = Sha256::new();
    let mut last_percent: u8 = 0;

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Failed reading {file_name}: {e}"))?
    {
        hasher.update(&chunk);
        bytes.extend_from_slice(&chunk);
        if let Some(ratio) = (bytes.len() as u64 * 70).checked_div(total) {
            let pct = 10 + ratio.min(70) as u8;
            if pct != last_percent {
                last_percent = pct;
                let done_mb = bytes.len() as f64 / (1024.0 * 1024.0);
                let total_mb = total as f64 / (1024.0 * 1024.0);
                emit_progress(
                    app,
                    "downloading",
                    pct,
                    format!("Downloading {done_mb:.1} / {total_mb:.1} MB"),
                );
            }
        }
    }

    emit_progress(app, "verifying", 84, "Verifying SHA-256 checksum...");
    let actual_hash = hex::encode_lower(&hasher.finalize());
    if actual_hash != expected_hash {
        return Err(format!(
            "SHA-256 verification failed for {file_name} (expected {expected_hash}, got {actual_hash})."
        ));
    }

    Ok(bytes)
}

pub async fn download_and_apply_update(
    app: &AppHandle,
    http: &reqwest::Client,
    portable_url: Option<&str>,
    installer_url: Option<&str>,
    checksums_url: &str,
) -> Result<(), String> {
    if !is_allowed_release_download_url(checksums_url)
        || portable_url.is_some_and(|u| !is_allowed_release_download_url(u))
        || installer_url.is_some_and(|u| !is_allowed_release_download_url(u))
    {
        return Err(String::from(
            "Update download URLs must originate from GitHub JustyPixels/Vekko-Chat releases.",
        ));
    }

    emit_progress(app, "downloading", 5, "Fetching release checksums...");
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

    if cfg!(target_os = "windows")
        && let Some(p_url) = portable_url
    {
        let zip_name = p_url
            .rsplit('/')
            .next()
            .filter(|s| s.ends_with(".zip") && !s.contains(".."))
            .ok_or_else(|| String::from("Invalid portable archive filename."))?;

        let zip_bytes = download_verified_asset(app, http, p_url, &sums_text, zip_name).await?;
        emit_progress(app, "installing", 90, "Applying update in place...");

        let exe_bytes = extract_exe_from_zip(&zip_bytes)?;
        let current_exe = std::env::current_exe()
            .map_err(|e| format!("Failed locating current executable: {e}"))?;
        let new_path = current_exe.with_extension("exe.new");
        let old_path = current_exe.with_extension("exe.old");

        match std::fs::write(&new_path, &exe_bytes) {
            Ok(()) => {
                if old_path.exists() {
                    let _ = std::fs::remove_file(&old_path);
                }
                if let Err(err) = std::fs::rename(&current_exe, &old_path) {
                    let _ = std::fs::remove_file(&new_path);
                    return Err(format!("Failed preparing current binary for swap: {err}"));
                }
                if let Err(err) = std::fs::rename(&new_path, &current_exe) {
                    let _ = std::fs::rename(&old_path, &current_exe);
                    let _ = std::fs::remove_file(&new_path);
                    return Err(format!("Failed swapping updated binary: {err}"));
                }

                emit_progress(app, "restarting", 100, "Restarting Vekko...");
                let pid_arg = std::process::id().to_string();
                std::process::Command::new(&current_exe)
                    .args(["--wait-pid", &pid_arg])
                    .spawn()
                    .map_err(|e| format!("Failed relaunching Vekko: {e}"))?;

                let state = app.state::<DesktopState>();
                state.quitting.store(true, Ordering::SeqCst);
                app.exit(0);
                return Ok(());
            }
            Err(err) if err.kind() == std::io::ErrorKind::PermissionDenied => {
                if installer_url.is_none() {
                    return Err(format!(
                        "Install folder is read-only and no installer fallback is available: {err}"
                    ));
                }
                tracing::info!("Install folder is read-only; falling back to setup installer");
            }
            Err(err) => {
                return Err(format!("Failed staging updated binary: {err}"));
            }
        }
    }

    let inst_url =
        installer_url.ok_or_else(|| String::from("No compatible update package is available."))?;
    let file_name = inst_url
        .rsplit('/')
        .next()
        .filter(|s| s.ends_with(".exe") && !s.contains(".."))
        .ok_or_else(|| String::from("Invalid installer filename."))?;

    let bytes = download_verified_asset(app, http, inst_url, &sums_text, file_name).await?;
    emit_progress(app, "installing", 95, "Launching setup installer...");

    let update_dir = std::env::temp_dir().join("vekko-updates");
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
    use std::io::Write;

    use super::*;

    fn build_test_zip(entry_name: &str, contents: &[u8]) -> Vec<u8> {
        let mut cursor = std::io::Cursor::new(Vec::new());
        {
            let mut writer = zip::ZipWriter::new(&mut cursor);
            let options = zip::write::SimpleFileOptions::default();
            writer.start_file(entry_name, options).expect("start_file");
            writer.write_all(contents).expect("write_all");
            writer.finish().expect("finish");
        }
        cursor.into_inner()
    }

    #[test]
    fn compares_semver_and_parses_sha256sums() {
        assert!(!is_newer_version("0.4.5-experimental.1", "v0.5.0"));
        assert!(is_newer_version("0.3.1", "0.3.2"));
        assert!(is_newer_version("0.3.1", "v0.4.0"));
        assert!(!is_newer_version("0.3.2", "0.3.2"));
        assert!(!is_newer_version("0.3.2", "0.3.1"));

        let sums = "05919ab46b0cbc7298dd48042731c3c578d0825c7754d9cbd08858b26baf99b3  Vekko-Chat_0.3.1_x64-setup.exe\n";
        assert_eq!(
            parse_sha256sums(sums, "Vekko-Chat_0.3.1_x64-setup.exe").as_deref(),
            Some("05919ab46b0cbc7298dd48042731c3c578d0825c7754d9cbd08858b26baf99b3")
        );
        assert!(is_allowed_release_download_url(
            "https://github.com/JustyPixels/Vekko-Chat/releases/download/v0.3.2/Vekko-Chat_0.3.2_x64-setup.exe"
        ));
        assert!(!is_allowed_release_download_url(
            "https://evil.example.com/Vekko-Chat_0.3.2_x64-setup.exe"
        ));
    }

    #[test]
    fn extracts_valid_exe_and_rejects_invalid_archives() {
        let mut fake_exe = vec![0u8; MIN_EXE_BYTES + 64];
        fake_exe[0] = b'M';
        fake_exe[1] = b'Z';
        let valid_zip = build_test_zip("vekko-chat.exe", &fake_exe);
        let extracted = extract_exe_from_zip(&valid_zip).expect("extract valid exe");
        assert_eq!(extracted.len(), fake_exe.len());

        let wrong_entry = build_test_zip("readme.txt", b"hello");
        assert!(extract_exe_from_zip(&wrong_entry).is_err());

        let bad_header = build_test_zip("vekko-chat.exe", &vec![b'X'; MIN_EXE_BYTES + 64]);
        assert!(extract_exe_from_zip(&bad_header).is_err());
    }
}

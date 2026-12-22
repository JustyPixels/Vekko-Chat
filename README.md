<div align="center">
  <img src="docs/assets/vekko-logo.svg" alt="Vekko Chat Logo" width="104" height="104" />
  <h1>Vekko Chat</h1>
  <p>Private, self-hosted voice, video, and text chat.</p>
  <p>
    <a href="https://justypixels.github.io/Vekko-Chat/"><img src="https://img.shields.io/badge/Website-justypixels.github.io%2FVekko--Chat-494cd1?style=for-the-badge" alt="Website" /></a>
    <a href="https://github.com/JustyPixels/Vekko-Chat/releases/tag/v0.4.6-experimental.2"><img src="https://img.shields.io/badge/Release-v0.4.6--experimental.2-0f172a?style=for-the-badge&logo=github" alt="Release v0.4.6-experimental.2" /></a>
    <a href="https://github.com/JustyPixels/Vekko-Server"><img src="https://img.shields.io/badge/Server_Repo-Vekko--Server-1e293b?style=for-the-badge&logo=docker" alt="Vekko Server" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-494cd1?style=for-the-badge" alt="MIT License" /></a>
    <a href="https://ko-fi.com/justypixels"><img src="https://img.shields.io/badge/Support-Ko--fi-ff5e5b?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support on Ko-fi" /></a>
  </p>
  <p>
    <a href="https://justypixels.github.io/Vekko-Chat/">Website</a> ·
    <a href="https://github.com/JustyPixels/Vekko-Chat/releases/tag/v0.4.6-experimental.2">Download Windows (Setup / Portable)</a> ·
    <a href="https://github.com/JustyPixels/Vekko-Server">Self-Host Server</a> ·
    <a href="docs/user-guide.md">User Guide</a> ·
    <a href="https://ko-fi.com/justypixels">Support</a>
  </p>
</div>

## Embedded str0m on main

Main targets 0.4.6. The [stable 0.4.5 downloads](https://github.com/JustyPixels/Vekko-Chat/releases/tag/v0.4.5) still require their matching legacy server. For a packaged test, use the client and server below together.

[Download 0.4.6-experimental.2](https://github.com/JustyPixels/Vekko-Chat/releases/tag/v0.4.6-experimental.2) for Windows x64 or use the matching server source bundle. This experimental build uses the embedded str0m SFU. Install experimental builds manually. The Windows test build appears as **Vekko Chat Experimental** and uses its own profile and credentials. The main build retains the **Vekko Chat** Windows identity. Close the previous client before installing and refresh pinned shortcuts.


Vekko Chat combines community channels, direct messages, and low-latency calls in a Rust + Tauri v2 + React 19 desktop client backed by a self-hostable Axum + PostgreSQL 17 + str0m + Coturn server. There is no telemetry and no central directory.

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Hybrid voice and video routing</h3>
      <p>1:1 and 2-3 person calls run peer-to-peer through browser WebRTC. Calls with 4 or more participants, community voice channels, 3-party screen sharing, and <code>Prefer SFU</code> route through the embedded Vekko Chat str0m SFU.</p>
    </td>
    <td width="50%" valign="top">
      <h3>Privacy and security</h3>
      <p>Passwords use Argon2id, access tokens use Ed25519 JWTs, and rotating refresh tokens stay in the OS keyring. Uploads are checked via <code>infer</code> magic bytes, link embeds are proxied server-side with SSRF IP checks, and RBAC is enforced on the server.</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Desktop client</h3>
      <p>SQLite WAL local cache and retry outbox, virtualized message lists, Markdown with syntax-highlighted code blocks and spoilers, custom server emojis, threads, pins, full-text search, WGC 60fps screen capture, and voice controls.</p>
    </td>
    <td width="50%" valign="top">
      <h3>Self-hosted setup</h3>
      <p>Deploy on Linux (<code>setup.sh</code>) or Windows (<code>setup.ps1</code> or <code>setup.cmd</code>) with automated secret generation and 5 setup modes: Standard 80/443, Custom Port + DNS-01, Cloudflare Tunnel, Tailscale, or Local + Mailpit.</p>
    </td>
  </tr>
</table>

## Repositories

| Repository | Purpose | Link |
| :--- | :--- | :--- |
| `JustyPixels/Vekko-Chat` | Desktop client (`vekko-chat`), shared `vox-protocol`, GitHub Pages website (`site/`), Windows releases | [github.com/JustyPixels/Vekko-Chat](https://github.com/JustyPixels/Vekko-Chat) |
| `JustyPixels/Vekko-Server` | Self-hosted server (`vekko-server`), PostgreSQL 17 migrations, Docker Compose stack, admin and backup guides | [github.com/JustyPixels/Vekko-Server](https://github.com/JustyPixels/Vekko-Server) |

## Download v0.4.6-experimental.2 (Windows x64)

Installers and checksums are published under [Releases](https://github.com/JustyPixels/Vekko-Chat/releases/tag/v0.4.6-experimental.2):

- Installer: `Vekko-Chat_0.4.6-experimental.2_x64-setup.exe`
- Portable: `Vekko-Chat_0.4.6-experimental.2_x64-portable.zip`
- Checksums: `SHA256SUMS.txt`

```powershell
# Verify SHA-256 before running
Get-FileHash .\Vekko-Chat_0.4.6-experimental.2_x64-setup.exe -Algorithm SHA256
```

## Documentation and guides

- End users: [User Guide](docs/user-guide.md)
- Server operators: [Admin Guide](docs/deployment/admin-guide.md) · [Backup & Restore](docs/deployment/backup-restore-guide.md) · [Troubleshooting](docs/deployment/troubleshooting-guide.md) · [Configuration Reference](docs/deployment/configuration-guide.md)
- Architecture and security: [System Architecture](docs/architecture/system-architecture.md) · [Media Architecture](docs/architecture/media-architecture.md) · [Threat Model](docs/security/threat-model.md) · [Phase 12 Stability & Security Audit](docs/development/phase-12-stability-security-audit.md)
- Community: [Contributing](CONTRIBUTING.md) · [Security Policy](SECURITY.md) · [MIT License](LICENSE)

<div align="center">
  <h3>Support Vekko Chat development</h3>
  <p>Vekko Chat is MIT-licensed and built without ads or telemetry.</p>
  <a href="https://ko-fi.com/justypixels">
    <img src="https://img.shields.io/badge/Buy_Me_a_Coffee_on-Ko--fi-ff5e5b?style=for-the-badge&logo=ko-fi&logoColor=white" alt="Support on Ko-fi" />
  </a>
</div>

[Custom website domain with GitHub Pages and Cloudflare](docs/deployment/website-domain.md)

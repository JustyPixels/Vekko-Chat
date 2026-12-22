# Vekko Chat User Guide (v0.1.0)

Welcome to **Vekko Chat** — a fast, private, self-hosted-first desktop communication app built with Rust, Tauri v2, and React 19.

---

## 1. Installing Vekko Chat on Windows

Download either release artifact from [GitHub Releases](https://github.com/JustyPixels/Vekko-Chat/releases/tag/v0.1.0):

- **Windows Installer (`Vekko-Chat_0.1.0_x64-setup.exe`):** Standard Windows NSIS installer with Start Menu shortcut and clean uninstaller.
- **Portable Archive (`Vekko-Chat_0.1.0_x64-portable.zip`):** Extract anywhere and run `vekko-chat.exe` directly — no installation required.

### Verifying Your Download (SHA-256)
In PowerShell:
```powershell
Get-FileHash .\Vekko-Chat_0.1.0_x64-setup.exe -Algorithm SHA256
```
Compare the output against `SHA256SUMS.txt` from the release page.

---

## 2. First-Startup Onboarding Wizard

When you first open Vekko Chat, a 7-step resumable wizard guides you through setup:

1. **Welcome:** Overview of Vekko Chat's self-hosted architecture.
2. **Connect to a Vekko Server:** Enter your community's server URL (e.g., `https://vekko.example.com`; `http://127.0.0.1:8080` is permitted for local testing).
3. **Create Account or Sign In:** Register with email, username, and password, then verify your 6-digit email code (or sign in with an existing account).
4. **Profile Setup:** Set your display name and optional custom status.
5. **Permissions & Privacy:** Review notification, microphone, and camera defaults.
6. **Audio Device Check:** Select your input/output devices, VAD or Push-to-Talk mode, and test microphone loopback.
7. **Launch:** Enter the main Vekko Chat workspace. Your refresh token stays securely inside the **Windows Credential Manager** (OS Keyring).

---

## 3. Communities, Text Channels & Attachments

- **Server Rail (left):** Switch between **Home** (Friends, Notifications, DMs) and your joined Communities, or click **+** to create or join a community via an 8-character invite code.
- **Messaging:** Send messages, reply to specific messages, edit or delete your own messages, and toggle emoji reactions.
- **Safe Links & Code:** Inline `` `code` `` spans and `https://`, `http://`, and `mailto:` links render safely.
- **Attachments:** Click the paperclip icon or drag-and-drop files into the message composer. Supported images preview inline; other validated files show a download card that saves directly to your Downloads folder.

---

## 4. Voice Calls, Video & Screen Sharing

Direct calls can use WebRTC between participants. Community channels and upgraded group calls use the embedded str0m SFU. Use matching Vekko Chat and Vekko Server versions.

### Sharing games and screens

1. Join a call and click **Share screen**. Choose a resolution and frame rate. Start with 1080p at 60 FPS for games. Try 4K at 60 FPS on a 4K source if both computers and the link can sustain it.
2. For motion, choose **Open system picker** when available. Pick a window, display or tab in that picker. It makes its own selection, independently of any thumbnail highlighted in Vekko. This sends the display track directly to WebRTC. Audio availability depends on the picker and source.
3. For isolated Windows audio, select the game in **Applications**, enable **Share Application Audio** and click **Start sharing**. Audio can include other windows of that process and its children. A full display with system audio can include unrelated apps.
4. Expand **Video statistics** in the call to check actual send and receive dimensions, frame rate and bitrate. The targets are upper limits. At 60 FPS each frame has about 16.7 ms. If encoding consistently takes longer, try 1440p or 1080p. If detail matters more than motion, try 30 FPS.
5. Stop sharing from the call controls before switching windows.

- **Voice & Video Settings (`Settings -> Voice & Video`):**
  - Choose `Automatic`, `Prefer P2P (≤3)`, or `Prefer SFU (Hide IP)`.
  - Enable **Hide IP in P2P Calls** to force Coturn TURN relay-only mode.
  - Test your camera preview, configure `480p30` / `720p30` / `1080p30` / `1080p60` presets, and toggle Adaptive Simulcast.

---

## 5. Notifications, Mute & Do Not Disturb

- **Presence & DND:** Click your user card in the bottom-left dock to set `Online`, `Idle`, `Do Not Disturb` (suppresses OS notification popups and chimes), or `Invisible`.
- **Mute Communities & Channels:** Mute an entire community from its header dropdown or mute individual text channels from the sidebar.
- **Notification Preferences (`Settings -> Notifications`):** Toggle native OS notifications, notification chimes, **Show Private Message Previews** (redacts message text on lockscreens/popups), and **Mentions Only in Community Channels**.

---

## Support Vekko Chat

Vekko Chat is 100% free, open-source (MIT), and telemetry-free. If Vekko Chat helps your community, consider supporting development on Ko-fi: [https://ko-fi.com/justypixels](https://ko-fi.com/justypixels).

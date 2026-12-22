# Platform Media Support Matrix

> Experimental desktop · Windows native capture

The experimental branch publishes browser WebRTC tracks over P2P or the embedded str0m SFU. The desktop uses Tauri channels to deliver JPEG frames and stereo float PCM at 48 kHz from Windows to WebView2. Window capture checks the window handle against its owning process. If Windows Graphics Capture fails, PrintWindow can supply window pixels. Vekko Chat never substitutes a crop of the desktop for a selected application.

---

## Tier-1: Windows 10 / 11 (x86_64 & ARM64)

| Capability | Implementation | Notes |
| --- | --- | --- |
| Audio Capture / Playback (P2P) | `cpal` (WASAPI) + Opus | Low-latency native audio pipeline (`48 kHz`). |
| Camera Capture (str0m) | WebView2 `navigator.mediaDevices.getUserMedia` | Supports device enumeration, `480p30` / `720p30` / `1080p30` presets, and VP8/H264 simulcast. |
| Screen & Window Capture (SFU) | Windows Graphics Capture with a window-only PrintWindow fallback | Supports `720p30`, `1080p30`, `1080p60` presets. |
| Application Audio | WASAPI process loopback | Includes the selected process tree. Requires Windows support. Failure stops startup without switching to system audio. |
| Display Audio | WASAPI loopback | Attempts to exclude Vekko Chat. The default render device fallback may include other apps. |

---

## Tier-2: Linux (Wayland & X11)

| Capability | Implementation | Requirements & Limitations |
| --- | --- | --- |
| Audio Capture / Playback (P2P) | `cpal` (ALSA / PulseAudio / PipeWire) | Requires ALSA/PipeWire development libraries at build time. |
| Camera Capture (SFU) | WebKitGTK `getUserMedia` (PipeWire / V4L2) | Requires `webkit2gtk-4.1` with media stream permissions enabled. |
| Screen & Window Capture (SFU) | `xdg-desktop-portal` + PipeWire (`getDisplayMedia`) | Requires a running `xdg-desktop-portal` backend (`xdg-desktop-portal-gnome`, `-kde`, `-wlr`, etc.) on Wayland. |
| System Audio Sharing | PipeWire audio monitor | Portal/WebKitGTK support varies by distro and WebKitGTK version; falls back gracefully to video-only share if audio capture is unavailable. |

---

## Tier-2: macOS (Apple Silicon & Intel)

| Capability | Implementation | Requirements & Limitations |
| --- | --- | --- |
| Audio Capture / Playback (P2P) | `cpal` (CoreAudio) | Prompts for Microphone TCC permission on first capture. |
| Camera Capture (SFU) | WKWebView `getUserMedia` (AVFoundation) | Requires `NSCameraUsageDescription` in `Info.plist` and macOS Camera TCC permission. |
| Screen & Window Capture (SFU) | WKWebView `getDisplayMedia` (`ScreenCaptureKit`) | Requires macOS 12.3+ and Screen Recording TCC permission in System Settings. |
| System Audio Sharing | `ScreenCaptureKit` audio | Supported on macOS 13+; if WKWebView declines audio, video-only share proceeds without error. |

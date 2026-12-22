# Vekko Chat · str0m readiness review

## Main release follow-up · 0.4.6

Direct capture passes a system-selected display track to WebRTC. It avoids the JPEG encode, IPC, decode and canvas copy of the native process-audio path. Screen bitrate ceilings at 60 FPS are 20 Mbps for 1080p and 60 Mbps for 2160p. The browser still adapts to congestion. The client now steps down through 1440p on sustained overload and can recover after eight consecutive healthy samples.

A 30-second test per preset used two Chromium clients on one Windows computer, the main application media modules, a synthetic moving tab with an encoded clock and the remote str0m server. Both sessions connected. WebRTC reported software libvpx and zero lost video packets in the sampled intervals.

| Requested | Receiver samples | Clock observations |
| --- | --- | --- |
| 1080p60 | 1920 × 1080 throughout, 51–60 decoded fps, 1,678 decoded frames | 707 presented-frame callbacks, median 98 ms, p95 112 ms |
| 4K60 | 3840 × 2160 at 11 fps initially, 1440p at 37 fps, then 1080p at 55–60 fps | 46 callbacks across all resolutions, median 134 ms, p95 360 ms |

The clock measures age when the receiving video callback runs. Callback sampling was sparse, especially at 4K. Decoded FPS does not establish display FPS. This test did not measure audio sync, physical display latency, a remote WAN peer, native app audio or a sustained 4K60 game session. The Windows WebView2 API was detected separately. The next performance check is hardware encoding on separate PCs with the installed build. The earlier review below records the pre-release state.

## Pre-release review

Reviewed 22 December 2026 for 0.4.6-experimental.2. This review covers Vekko-Chat and Vekko-Server.

**Decision** — Promote the source to main with the project owner's approval. Keep the stable deployment and v0.4.5 downloads unchanged. The field checklist remains open for a stable release. Use the matching experimental pair for testing.

## What changed

- Direct WebRTC remains available for small calls. Group media uses the embedded Rust str0m SFU over UDP. The LiveKit service, SDK, token path and configuration have been retired from active builds. Historical notes may still describe the old stack. There is no fallback to the retired service.
- The Windows taskbar callback could re-enter a mutable borrow and terminate the client. The callback now handles re-entry. At 900 × 640 the member rail could obscure call controls. The stage now collapses the rail when space runs out. Participant presence no longer implies ICE connectivity.
- Screen selection must be explicit and valid for the visible tab, including after a source disappears. See the [UI review](desktop-ui-review.md) for keyboard, setup, messaging, motion and contrast changes.
- Migration 20261218000007 adds the message embed flag. The server repository pins SQL checkouts to LF so Windows packaging preserves existing SQLx checksums.

## Evidence before promotion

Two native Windows Tauri test processes used separate accounts, WebView2 synthetic microphones and cameras and a dedicated game fixture. They used the actual gateway and remote experimental server, with verification emails delivered to its Mailpit. Playback was muted. Both ran on one computer. The test harness is separate from the distributed installer.

Before deployment, SDP succeeded but the server offered a Docker bridge address. Both clients recorded zero ICE responses. The experimental database was dumped and its table of contents read, configuration copied and old image tagged. Only the server container was recreated with server code e22957a and a reachable advertised address. The public API returned the new version and PostgreSQL confirmed migration 7. The subsequent server commit d5b6cd9 changed documentation and checkout rules only.

After deployment both clients reached connected on vox_str0m. Each received nonzero audio energy and decoded the remote camera. The receiver displayed the selected game and both cameras simultaneously. During microphone mute the first audio counter held at 2,340 packets while the second rose from 594 to 744 and its energy rose from 0.006 to 0.007. Microphone packets resumed. This verifies distinct media paths, not perceived sound quality. A busy-host run decoded only 53 shared frames by the final receiver sample. The 720p30 preset is a requested ceiling.

The desktop suite passed 71 tests. Rust checks included the Windows taskbar regression, SFU tests and a 12-peer in-memory exercise. Both experimental GitHub CI runs passed, including PostgreSQL checks on the server. The merged main frontend also passed 71 tests. The merged server passed formatting, Clippy, library tests and a local build. An in-memory handshake does not measure sustained media throughput.

## Screen sharing measurement

The game window measured 816 × 538, with the 720p30 preset and concurrent 1280 × 720 synthetic cameras. Frame rates below are deltas in cumulative frames over the active sampling interval, using sender and receiver clocks independently.

| Windows QA build | Game encoded | Game decoded | Remote camera decoded |
| --- | ---: | ---: | ---: |
| Debug | 4.00 fps | 3.98 fps | 19.96 fps |
| Debug with optimized jpeg-encoder on sender | 19.22 fps | 19.28 fps | 20.02 fps |

The debug sender was already slow before forwarding. Optimizing its JPEG dependency improved throughput in this fixture. The two runs had different host load. Release builds already use optimized dependencies. These measurements cannot establish retail performance or end-to-end latency. Benchmark the packaged client on two PCs before changing SFU bandwidth limits. If local capture still falls behind, profile frame conversion, JPEG encoding, IPC and WebView decode before considering a native hardware video path.

## Remaining work before a stable rollout

| Priority | Risk | Acceptance check |
| --- | --- | --- |
| High | One-way media across networks or after loss | Use separate Windows machines and networks, including a restricted NAT. Verify both directions and TURN, disconnect briefly and verify recovery or explicit rejoin. |
| High | Microphone privacy and device state | With real microphones check silent PTT startup, rapid re-press, mute, deafen, permission denial and device changes on the receiving end. |
| High | Partial room upgrades | Move from three to four people while sharing camera and screen. Verify every participant joins, or receives a recoverable error. Audit skipped joins and ICE recovery. |
| High | Offline delivery and access revocation | Queue an attachment in a thread, switch users and reconnect. Verify exactly one delivery by its owner. Revoke history and check search, pins, threads and offline cache. |
| High | Deployment recovery | Install the published archive on a clean host. Restore a separate database and attachments, verify sign-in and calls, then rehearse rollback. A readable dump inventory is only a preliminary check. |
| Medium | Performance and scale | Measure motion, end-to-end stopwatch delay, loss, CPU, GPU and memory on independent machines. Exercise sustained rooms and slow receivers. Review unbounded queues, per-recipient database work and single-process in-memory state. No 4K60 guarantee. |
| Medium | Windows usability | Check Narrator, real IME, display scaling, role colors and reduced motion. Test the packaged installer and upgrade path on a clean machine. |

## Operator guidance

Follow the [upgrade and rollback guide](../deployment/str0m-upgrade.md). Match clients and server. Send old queued messages before upgrading because ownerless legacy rows are retained without automatic replay. Check public UDP forwarding, especially when the public IP changes or two servers share a host. HTTPS readiness alone cannot verify media. Keep stable and experimental data separate. Install prereleases manually and verify SHA-256. Windows binaries are unsigned.

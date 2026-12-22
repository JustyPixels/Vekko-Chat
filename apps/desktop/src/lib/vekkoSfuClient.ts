import { videoStats } from "./videoStats";
import { videoEncoding, videoStartBitrate } from "./videoQuality";
import { captureMicrophone } from "./microphone";
import {
  type SfuSignalMessage,
  type SfuTrackHint,
  type SfuTrackKind,
  sfuSendSignal,
  voiceFetchIceServers,
} from "./ipc";
import type {
  CameraCaptureOptions,
  ScreenCaptureOptions,
  SfuConnectOptions,
  SfuVideoTrackInfo,
} from "./sfuClient";

interface RemoteAudioEntry {
  userId: string;
  kind: "microphone" | "screen_audio";
  track: MediaStreamTrack;
  element: HTMLAudioElement | null;
}

interface RemoteVideoEntry {
  key: string;
  userId: string;
  displayName: string;
  source: "camera" | "screen_share";
  track: MediaStreamTrack;
}

function parseUserIdFromStreamId(streamId: string): string | null {
  if (streamId.startsWith("vox-")) {
    const rest = streamId.slice(4);
    // UUID is 36 chars (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)
    if (rest.length >= 36) {
      return rest.slice(0, 36);
    }
    return rest || null;
  }
  return null;
}

export class VekkoSfuClient {
  private pc: RTCPeerConnection | null = null;
  private roomName: string | null = null;
  private localUserId = "local";
  private localDisplayName = "You";
  private options: SfuConnectOptions | null = null;

  private micStream: MediaStream | null = null;
  private cameraStream: MediaStream | null = null;
  private cameraSender: RTCRtpSender | null = null;
  private screenStream: MediaStream | null = null;
  private screenVideoSender: RTCRtpSender | null = null;
  private screenAudioSender: RTCRtpSender | null = null;
  private screenEndedCleanup: (() => void) | null = null;

  private pendingLocalCamera: { stream: MediaStream; opts?: CameraCaptureOptions } | null = null;
  private pendingLocalScreen: { stream: MediaStream; opts?: ScreenCaptureOptions } | null = null;

  private muted = false;
  private deafened = false;
  private participantVolumes = new Map<string, number>();
  private screenAudioVolumes = new Map<string, number>();

  private remoteTrackHints = new Map<string, SfuTrackHint>();
  private remoteHintByStream = new Map<string, SfuTrackHint>();
  private remoteAudio = new Map<string, RemoteAudioEntry>();
  private remoteVideo = new Map<string, RemoteVideoEntry>();

  private pendingRemoteCandidates: string[] = [];
  private makingOffer = false;
  private renegotiateQueued = false;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private disconnecting = false;
  private generation = 0;

  async connect(roomName: string, token: string, options: SfuConnectOptions): Promise<void> {
    const leaving = this.disconnect(false);
    const generation = this.generation;
    await leaving;
    if (generation !== this.generation) return;

    this.disconnecting = false;
    this.roomName = roomName;
    this.options = options;
    this.muted = options.muted;
    this.deafened = options.deafened;
    if (token.startsWith("vox-sfu:")) {
      this.localUserId = token.slice("vox-sfu:".length) || "local";
    }

    let iceServers: RTCIceServer[] = [];
    try {
      const iceCfg = await voiceFetchIceServers();
      if (iceCfg.ice_servers.length > 0) {
        iceServers = iceCfg.ice_servers.map((s) => ({
          urls: s.urls,
          ...(s.username ? { username: s.username } : {}),
          ...(s.credential ? { credential: s.credential } : {}),
        }));
      }
    } catch {
      options.onError?.("ICE configuration unavailable. Trying direct SFU connectivity.");
    }

    if (generation !== this.generation) return;
    const pc = new RTCPeerConnection({ iceServers });
    this.pc = pc;
    this.wirePeerConnection(pc, roomName);

    if (
      options.canPublish &&
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function"
    ) {
      try {
        const mic = await captureMicrophone(options.microphone);
        if (this.pc !== pc) {
          mic.getTracks().forEach((track) => track.stop());
          return;
        }
        this.micStream = mic;
        const audioTrack = mic.getAudioTracks()[0] ?? null;
        if (audioTrack) {
          audioTrack.enabled = !this.muted && !this.deafened;
          pc.addTransceiver(audioTrack, { direction: "sendonly", streams: [mic] });
        } else {
          throw new Error("No microphone track available.");
        }
      } catch (err) {
        if (this.pc !== pc) return;
        this.micStream?.getTracks().forEach((track) => track.stop());
        this.micStream = null;
        pc.addTransceiver("audio", { direction: "recvonly" });
        const msg =
          err instanceof Error || err instanceof DOMException
            ? err.message
            : "Microphone capture failed";
        options.onError?.(msg);
      }
    } else {
      pc.addTransceiver("audio", { direction: "recvonly" });
    }

    try {
      if (this.pendingLocalCamera) {
        const pending = this.pendingLocalCamera;
        this.pendingLocalCamera = null;
        await this.attachCameraStream(pending.stream);
      }
      if (this.pendingLocalScreen) {
        const pending = this.pendingLocalScreen;
        this.pendingLocalScreen = null;
        await this.attachScreenStream(pending.stream, pending.opts);
      }

      if (this.pc !== pc) return;
      await sfuSendSignal({ action: "join", room_name: roomName });
      if (this.pc !== pc) return;
      await this.sendOffer(roomName);
    } catch (error) {
      if (this.pc !== pc) return;
      await this.disconnect();
      throw error;
    }
    if (this.pc !== pc) return;

    if (this.muted || this.deafened) {
      await sfuSendSignal({
        action: "set_muted",
        room_name: roomName,
        muted: true,
      }).catch(() => {});
    }

    if (this.pc === pc) this.startPingPolling();
  }

  private wirePeerConnection(pc: RTCPeerConnection, roomName: string): void {
    pc.onicecandidate = (event) => {
      if (event.candidate && this.roomName === roomName) {
        void sfuSendSignal({
          action: "ice_candidate",
          room_name: roomName,
          candidate: event.candidate.candidate,
        }).catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      const state = pc.connectionState;
      this.options?.onConnectionState?.(state);
      if (state === "failed" || state === "closed") {
        if (!this.disconnecting) {
          if (state === "failed") {
            this.options?.onError?.(
              "Voice media connection failed (check UDP 7884 firewall / server public IP).",
            );
          }
          this.options?.onDisconnected?.();
        }
      }
    };

    pc.ontrack = (event) => {
      if (this.pc !== pc) return;
      const track = event.track;
      const stream = event.streams[0];
      const streamId = stream?.id ?? "";
      const hint =
        this.remoteTrackHints.get(track.id) ??
        (streamId ? this.remoteHintByStream.get(streamId) : undefined);

      const userId = hint?.user_id ?? parseUserIdFromStreamId(streamId) ?? "remote";
      const displayName = hint?.display_name ?? "Participant";
      const kind: SfuTrackKind = hint?.kind ?? (track.kind === "audio" ? "microphone" : "camera");

      if (track.kind === "audio") {
        const audioKind = kind === "screen_audio" ? "screen_audio" : "microphone";
        const element = this.createRemoteAudioElement(track, userId, audioKind);
        this.remoteAudio.set(track.id, { userId, kind: audioKind, track, element });
        track.onended = () => {
          this.removeRemoteAudio(track.id);
        };
      } else if (track.kind === "video") {
        const source = kind === "screen_video" ? "screen_share" : "camera";
        const key = `${userId}:${source}:${track.id}`;
        this.remoteVideo.set(track.id, {
          key,
          userId,
          displayName,
          source,
          track,
        });
        this.emitVideoTracks();
        track.onended = () => {
          this.remoteVideo.delete(track.id);
          this.emitVideoTracks();
        };
        if (stream) {
          stream.onremovetrack = (ev) => {
            if (ev.track.id === track.id) {
              this.remoteVideo.delete(track.id);
              this.emitVideoTracks();
            }
          };
        }
      }
    };
  }

  private createRemoteAudioElement(
    track: MediaStreamTrack,
    userId: string,
    kind: "microphone" | "screen_audio",
  ): HTMLAudioElement | null {
    if (typeof document === "undefined") return null;
    const audio = document.createElement("audio");
    audio.autoplay = true;
    audio.srcObject = new MediaStream([track]);
    audio.volume = this.computeVolume(userId, kind);
    audio.muted = this.deafened;
    void audio.play?.().catch(() => {});
    return audio;
  }

  private computeVolume(userId: string, kind: "microphone" | "screen_audio"): number {
    if (this.deafened) return 0;
    const raw =
      kind === "screen_audio"
        ? (this.screenAudioVolumes.get(userId) ?? 1)
        : (this.participantVolumes.get(userId) ?? 1);
    return Math.max(0, Math.min(1, raw));
  }

  private refreshAllAudioVolumes(): void {
    for (const entry of this.remoteAudio.values()) {
      if (entry.element) {
        entry.element.muted = this.deafened;
        entry.element.volume = this.computeVolume(entry.userId, entry.kind);
      }
    }
  }

  private removeRemoteAudio(trackId: string): void {
    const entry = this.remoteAudio.get(trackId);
    if (!entry) return;
    if (entry.element) {
      entry.element.pause?.();
      entry.element.srcObject = null;
    }
    this.remoteAudio.delete(trackId);
  }

  private buildLocalTrackHints(): SfuTrackHint[] {
    const hints: SfuTrackHint[] = [];
    const micTrack = this.micStream?.getAudioTracks()[0];
    if (micTrack && this.micStream) {
      hints.push({
        stream_id: this.micStream.id,
        track_id: micTrack.id,
        user_id: this.localUserId,
        display_name: this.localDisplayName,
        kind: "microphone",
      });
    }
    const camTrack = this.cameraStream?.getVideoTracks()[0];
    if (camTrack && this.cameraStream) {
      hints.push({
        stream_id: this.cameraStream.id,
        track_id: camTrack.id,
        user_id: this.localUserId,
        display_name: this.localDisplayName,
        kind: "camera",
      });
    }
    const screenVid = this.screenStream?.getVideoTracks()[0];
    if (screenVid && this.screenStream) {
      hints.push({
        stream_id: this.screenStream.id,
        track_id: screenVid.id,
        user_id: this.localUserId,
        display_name: this.localDisplayName,
        kind: "screen_video",
      });
    }
    const screenAud = this.screenStream?.getAudioTracks()[0];
    if (screenAud && this.screenStream) {
      hints.push({
        stream_id: this.screenStream.id,
        track_id: screenAud.id,
        user_id: this.localUserId,
        display_name: this.localDisplayName,
        kind: "screen_audio",
      });
    }
    return hints;
  }

  private negotiation = Promise.resolve();
  private enqueue(work: () => Promise<void>) {
    const generation = this.generation;
    const task = this.negotiation.then(() => {
      if (this.generation === generation) return work();
    });
    this.negotiation = task.catch(() => undefined);
    return task;
  }
  private sendOffer(roomName: string) {
    return this.enqueue(() => this.createAndSendOffer(roomName));
  }
  private async createAndSendOffer(roomName: string): Promise<void> {
    const pc = this.pc;
    if (!pc || this.roomName !== roomName) return;
    if (this.makingOffer || pc.signalingState !== "stable") {
      this.renegotiateQueued = true;
      return;
    }

    this.makingOffer = true;
    try {
      const offer = await pc.createOffer();
      if (this.pc !== pc) return;
      await pc.setLocalDescription(offer);
      if (this.pc !== pc) return;
      const sdp = pc.localDescription?.sdp ?? offer.sdp ?? "";
      await sfuSendSignal({
        action: "offer",
        room_name: roomName,
        sdp,
        track_hints: this.buildLocalTrackHints(),
      });
    } finally {
      if (this.pc === pc) this.makingOffer = false;
    }
  }

  async handleSignal(signal: SfuSignalMessage): Promise<void> {
    const pc = this.pc;
    await this.enqueue(() => this.applySignal(signal)).catch(() => {
      if (pc === this.pc) this.options?.onError?.("Could not negotiate media with the server.");
    });
  }
  private async applySignal(signal: SfuSignalMessage): Promise<void> {
    const pc = this.pc;
    if (!pc || !this.roomName || signal.room_name !== this.roomName) {
      return;
    }

    switch (signal.action) {
      case "answer": {
        if (pc.signalingState !== "have-local-offer") return;
        await pc.setRemoteDescription({ type: "answer", sdp: videoStartBitrate(signal.sdp) });
        await this.flushPendingCandidates(pc);
        if (this.pc !== pc) return;
        if (this.pc === pc && this.renegotiateQueued) {
          this.renegotiateQueued = false;
          await this.createAndSendOffer(this.roomName);
        }
        break;
      }
      case "offer": {
        for (const hint of signal.track_hints ?? []) {
          this.remoteTrackHints.set(hint.track_id, hint);
          this.remoteHintByStream.set(hint.stream_id, hint);
        }
        if (pc.signalingState === "have-local-offer") {
          this.renegotiateQueued = true;
          await pc.setLocalDescription({ type: "rollback" } as RTCSessionDescriptionInit);
        }
        await pc.setRemoteDescription({ type: "offer", sdp: signal.sdp });
        await this.flushPendingCandidates(pc);
        if (this.pc !== pc) return;
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        if (this.pc !== pc) return;
        await sfuSendSignal({
          action: "answer",
          room_name: this.roomName,
          sdp: pc.localDescription?.sdp ?? answer.sdp ?? "",
        });
        if (this.pc === pc && this.renegotiateQueued) {
          this.renegotiateQueued = false;
          await this.createAndSendOffer(this.roomName);
        }
        break;
      }
      case "ice_candidate": {
        if (!pc.remoteDescription) {
          this.pendingRemoteCandidates.push(signal.candidate);
        } else {
          await pc
            .addIceCandidate({
              candidate: signal.candidate,
              sdpMid: "0",
              sdpMLineIndex: 0,
            })
            .catch(() => {});
        }
        break;
      }
      case "track_unpublished": {
        let changed = false;
        for (const [trackId, entry] of this.remoteVideo.entries()) {
          const matchesKind =
            (signal.track_kind === "camera" && entry.source === "camera") ||
            (signal.track_kind === "screen_video" && entry.source === "screen_share");
          if (entry.userId === signal.user_id && matchesKind) {
            this.remoteVideo.delete(trackId);
            changed = true;
          }
        }
        if (changed) {
          this.emitVideoTracks();
        }
        break;
      }
      default:
        break;
    }
  }

  private async flushPendingCandidates(pc: RTCPeerConnection): Promise<void> {
    if (this.pendingRemoteCandidates.length === 0) return;
    const queued = this.pendingRemoteCandidates.splice(0);
    for (const candidate of queued) {
      await pc.addIceCandidate({ candidate, sdpMid: "0", sdpMLineIndex: 0 }).catch(() => {});
    }
  }

  applyActiveSpeakers(speakerIds: string[]): void {
    this.options?.onActiveSpeakers?.(speakerIds);
  }

  async setMuted(muted: boolean): Promise<void> {
    this.muted = muted;
    const track = this.micStream?.getAudioTracks()[0];
    if (track) {
      track.enabled = !muted && !this.deafened;
    }
    if (this.roomName) {
      await sfuSendSignal({
        action: "set_muted",
        room_name: this.roomName,
        muted: muted || this.deafened,
      }).catch(() => {});
    }
  }

  async setDeafened(deafened: boolean, muted: boolean): Promise<void> {
    this.deafened = deafened;
    this.muted = muted;
    const track = this.micStream?.getAudioTracks()[0];
    if (track) {
      track.enabled = !muted && !deafened;
    }
    this.refreshAllAudioVolumes();
    if (this.roomName) {
      await sfuSendSignal({
        action: "set_muted",
        room_name: this.roomName,
        muted: muted || deafened,
      }).catch(() => {});
    }
  }

  setParticipantVolume(userId: string, volume: number): void {
    this.participantVolumes.set(userId, volume);
    this.refreshAllAudioVolumes();
  }

  setScreenAudioVolume(userId: string, volume: number): void {
    this.screenAudioVolumes.set(userId, volume);
    this.refreshAllAudioVolumes();
  }

  setPendingLocalCamera(stream: MediaStream, opts?: CameraCaptureOptions): void {
    this.clearPendingLocalCamera();
    this.pendingLocalCamera = { stream, opts };
  }

  clearPendingLocalCamera(): void {
    if (this.pendingLocalCamera) {
      this.pendingLocalCamera.stream.getTracks().forEach((t) => t.stop());
      this.pendingLocalCamera = null;
    }
  }

  setPendingLocalScreen(stream: MediaStream, opts?: ScreenCaptureOptions): void {
    this.clearPendingLocalScreen();
    this.pendingLocalScreen = { stream, opts };
  }

  clearPendingLocalScreen(): void {
    if (this.pendingLocalScreen) {
      this.pendingLocalScreen.stream.getTracks().forEach((t) => t.stop());
      this.pendingLocalScreen = null;
    }
  }

  async setCameraEnabled(enabled: boolean): Promise<void> {
    if (!enabled) {
      if (this.cameraSender && this.pc) {
        try {
          this.pc.removeTrack(this.cameraSender);
        } catch {
          // Ignore if already removed
        }
        this.cameraSender = null;
      }
      if (this.cameraStream) {
        this.cameraStream.getTracks().forEach((t) => t.stop());
        this.cameraStream = null;
      }
      this.emitVideoTracks();
      if (this.roomName) {
        await this.sendOffer(this.roomName);
      }
    }
  }

  async publishCameraStream(stream: MediaStream): Promise<void> {
    await this.attachCameraStream(stream);
    if (this.roomName) {
      await this.sendOffer(this.roomName);
    }
  }

  // A new sender must not reuse a receiver negotiated by the SFU.
  private async attachCameraStream(stream: MediaStream): Promise<void> {
    if (this.cameraStream) await this.setCameraEnabled(false);
    this.cameraStream = stream;
    const track = stream.getVideoTracks()[0];
    if (track && this.pc) {
      this.cameraSender = this.pc.addTransceiver(track, {
        sendEncodings: [videoEncoding(track, false)],
        direction: "sendonly",
        streams: [stream],
      }).sender;
    }
    this.emitVideoTracks();
  }

  async setScreenShareEnabled(enabled: boolean): Promise<void> {
    if (!enabled) {
      this.screenEndedCleanup?.();
      this.screenEndedCleanup = null;
      if (this.screenVideoSender && this.pc) {
        try {
          this.pc.removeTrack(this.screenVideoSender);
        } catch {
          // Ignore if already removed
        }
        this.screenVideoSender = null;
      }
      if (this.screenAudioSender && this.pc) {
        try {
          this.pc.removeTrack(this.screenAudioSender);
        } catch {
          // Ignore if already removed
        }
        this.screenAudioSender = null;
      }
      if (this.screenStream) {
        this.screenStream.getTracks().forEach((t) => t.stop());
        this.screenStream = null;
      }
      this.emitVideoTracks();
      if (this.roomName) {
        await this.sendOffer(this.roomName);
      }
    }
  }

  async publishScreenStream(stream: MediaStream, opts?: ScreenCaptureOptions): Promise<void> {
    await this.attachScreenStream(stream, opts);
    if (this.roomName) {
      await this.sendOffer(this.roomName);
    }
  }

  private async attachScreenStream(
    stream: MediaStream,
    opts?: ScreenCaptureOptions,
  ): Promise<void> {
    if (this.screenStream) await this.setScreenShareEnabled(false);
    this.screenStream = stream;
    const videoTrack = stream.getVideoTracks()[0];
    const audioTrack = stream.getAudioTracks()[0];
    if (videoTrack && this.pc) {
      this.screenVideoSender = this.pc.addTransceiver(videoTrack, {
        sendEncodings: [videoEncoding(videoTrack, true)],
        direction: "sendonly",
        streams: [stream],
      }).sender;
      const onEnded = () => {
        opts?.onEnded?.();
      };
      videoTrack.addEventListener("ended", onEnded);
      this.screenEndedCleanup = () => videoTrack.removeEventListener("ended", onEnded);
    }
    if (audioTrack && this.pc && (opts?.audio ?? true)) {
      this.screenAudioSender = this.pc.addTransceiver(audioTrack, {
        direction: "sendonly",
        streams: [stream],
      }).sender;
    }
    this.emitVideoTracks();
  }

  private emitVideoTracks(): void {
    const tracks: SfuVideoTrackInfo[] = [];
    const localCam = this.cameraStream?.getVideoTracks()[0];
    if (localCam) {
      tracks.push({
        key: "local-camera",
        participantIdentity: this.localUserId,
        participantName: this.localDisplayName,
        source: "camera",
        isLocal: true,
        mediaStreamTrack: localCam,
      });
    }
    const localScreen = this.screenStream?.getVideoTracks()[0];
    if (localScreen) {
      tracks.push({
        key: "local-screen",
        participantIdentity: this.localUserId,
        participantName: this.localDisplayName,
        source: "screen_share",
        isLocal: true,
        mediaStreamTrack: localScreen,
      });
    }
    for (const remote of this.remoteVideo.values()) {
      tracks.push({
        key: remote.key,
        participantIdentity: remote.userId,
        participantName: remote.displayName,
        source: remote.source,
        isLocal: false,
        mediaStreamTrack: remote.track,
      });
    }
    this.options?.onVideoTracksChanged?.(tracks);
  }

  private startPingPolling(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
    }
    const sample = videoStats();
    this.pingTimer = setInterval(() => {
      const pc = this.pc;
      if (!pc) return;
      void pc
        .getStats()
        .then((stats) => {
          if (this.pc !== pc) return;
          const lines = sample(stats, this.screenVideoSender);
          this.options?.onVideoStats?.(lines);
          stats.forEach((report) => {
            if (
              report.type === "candidate-pair" &&
              (report as RTCIceCandidatePairStats).state === "succeeded" &&
              typeof (report as RTCIceCandidatePairStats).currentRoundTripTime === "number"
            ) {
              const rttMs = Math.round(
                ((report as RTCIceCandidatePairStats).currentRoundTripTime ?? 0) * 1000,
              );
              this.options?.onPingSample?.(rttMs);
            }
          });
        })
        .catch(() => {});
    }, 1000);
  }

  async disconnect(clearPending = true): Promise<void> {
    this.generation++;
    this.negotiation = Promise.resolve();
    this.makingOffer = false;
    this.disconnecting = true;
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    const prevRoom = this.roomName;
    this.roomName = null;
    this.renegotiateQueued = false;

    this.screenEndedCleanup?.();
    this.screenEndedCleanup = null;

    if (clearPending) {
      this.clearPendingLocalCamera();
      this.clearPendingLocalScreen();
    }

    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micStream = null;

    this.cameraStream?.getTracks().forEach((t) => t.stop());
    this.cameraStream = null;
    this.cameraSender = null;

    this.screenStream?.getTracks().forEach((t) => t.stop());
    this.screenStream = null;
    this.screenVideoSender = null;
    this.screenAudioSender = null;

    for (const trackId of Array.from(this.remoteAudio.keys())) {
      this.removeRemoteAudio(trackId);
    }
    this.remoteVideo.clear();
    this.remoteTrackHints.clear();
    this.remoteHintByStream.clear();
    this.pendingRemoteCandidates = [];

    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // Ignore close errors
      }
      this.pc = null;
    }

    this.options?.onVideoTracksChanged?.([]);
    this.options = null;
    if (prevRoom) {
      await sfuSendSignal({ action: "leave", room_name: prevRoom }).catch(() => {});
    }
  }
}

export const vekkoSfuClient = new VekkoSfuClient();

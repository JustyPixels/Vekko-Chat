import { beforeEach, describe, expect, it, vi } from "vitest";

const sendSignalMock = vi.fn().mockResolvedValue(undefined);
const getIceConfigMock = vi.fn().mockResolvedValue({
  ice_servers: [{ urls: ["stun:stun.example.org:3478"] }],
  relay_only: false,
  ttl_seconds: 3600,
});

vi.mock("./ipc", () => ({
  sfuSendSignal: (...args: unknown[]) => sendSignalMock(...args),
  voiceFetchIceServers: (...args: unknown[]) => getIceConfigMock(...args),
}));

class FakeTrack {
  id: string;
  kind: "audio" | "video";
  enabled = true;
  stopped = false;
  onended: (() => void) | null = null;
  private listeners = new Map<string, Set<() => void>>();

  constructor(id: string, kind: "audio" | "video") {
    this.id = id;
    this.kind = kind;
  }

  stop() {
    this.stopped = true;
  }

  addEventListener(event: string, fn: () => void) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(fn);
  }

  removeEventListener(event: string, fn: () => void) {
    this.listeners.get(event)?.delete(fn);
  }
}

class FakeMediaStream {
  id: string;
  private tracks: FakeTrack[];
  onremovetrack: ((ev: { track: FakeTrack }) => void) | null = null;

  constructor(id: string, tracks: FakeTrack[]) {
    this.id = id;
    this.tracks = tracks;
  }

  getTracks() {
    return this.tracks;
  }

  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === "audio");
  }

  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === "video");
  }
}

class FakeRTCPeerConnection {
  static lastInstance: FakeRTCPeerConnection | null = null;

  signalingState: RTCSignalingState = "stable";
  connectionState: RTCPeerConnectionState = "new";
  localDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  onicecandidate: ((ev: { candidate: { candidate: string } | null }) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  ontrack: ((ev: { track: FakeTrack; streams: FakeMediaStream[] }) => void) | null = null;
  sentTracks: FakeTrack[] = [];

  constructor() {
    FakeRTCPeerConnection.lastInstance = this;
  }

  addTrack(track: FakeTrack) {
    this.sentTracks.push(track);
    return { track } as unknown as RTCRtpSender;
  }

  removeTrack(sender: RTCRtpSender) {
    const t = (sender as unknown as { track: FakeTrack }).track;
    this.sentTracks = this.sentTracks.filter((x) => x !== t);
  }

  addTransceiver = vi.fn((track: FakeTrack | string) => {
    return { sender: typeof track === "string" ? undefined : this.addTrack(track) };
  });

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: "offer", sdp: "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n" };
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: "answer", sdp: "v=0\r\no=- 2 2 IN IP4 127.0.0.1\r\n" };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit) {
    this.localDescription = desc;
    this.signalingState = desc.type === "offer" ? "have-local-offer" : "stable";
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit) {
    this.remoteDescription = desc;
    this.signalingState = desc.type === "offer" ? "have-remote-offer" : "stable";
  }

  async addIceCandidate() {}

  async getStats() {
    return new Map();
  }

  close() {
    this.connectionState = "closed";
  }
}

describe("VekkoSfuClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    FakeRTCPeerConnection.lastInstance = null;

    const micTrack = new FakeTrack("mic-1", "audio");
    const micStream = new FakeMediaStream("mic-stream", [micTrack]);

    vi.stubGlobal("RTCPeerConnection", FakeRTCPeerConnection);
    vi.stubGlobal("MediaStream", FakeMediaStream);
    vi.stubGlobal("navigator", {
      mediaDevices: {
        getUserMedia: vi.fn().mockResolvedValue(micStream),
      },
    });
  });

  const options = {
    canPublish: true,
    muted: false,
    deafened: false,
    microphone: { input_device: "USB Mic", agc_enabled: false, rnnoise_enabled: false },
  };

  it("cancels a join if the user leaves in the same tick", async () => {
    const { VekkoSfuClient } = await import("./vekkoSfuClient");
    const client = new VekkoSfuClient();
    const joining = client.connect("room", "", options);
    await client.disconnect();
    await joining;
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
    expect(FakeRTCPeerConnection.lastInstance).toBeNull();
  });

  it("uses the selected input and the saved processing settings", async () => {
    const { VekkoSfuClient } = await import("./vekkoSfuClient");
    const client = new VekkoSfuClient();
    Object.assign(navigator.mediaDevices, {
      enumerateDevices: async () => [{ kind: "audioinput", label: "USB Mic", deviceId: "usb" }],
    });
    await client.connect("room", "", options);
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
      video: false,
      audio: expect.objectContaining({
        deviceId: { exact: "usb" },
        noiseSuppression: false,
        autoGainControl: false,
      }),
    });
    await client.disconnect();
  });

  it("negotiates receive-only audio after permission denial without retrying", async () => {
    const { VekkoSfuClient } = await import("./vekkoSfuClient");
    const client = new VekkoSfuClient();
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(
      new DOMException("denied", "NotAllowedError"),
    );
    const onError = vi.fn();
    await client.connect("room", "", { ...options, onError });
    expect(onError).toHaveBeenCalledWith("denied");
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1);
    expect(FakeRTCPeerConnection.lastInstance?.addTransceiver).toHaveBeenCalledWith("audio", {
      direction: "recvonly",
    });
    await client.disconnect();
  });

  it("stops late microphone capture when leaving during permission prompt", async () => {
    const { VekkoSfuClient } = await import("./vekkoSfuClient");
    const client = new VekkoSfuClient();
    const track = new FakeTrack("late", "audio");
    let release!: (stream: MediaStream) => void;
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValueOnce(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const connecting = client.connect("room", "", options);
    await vi.waitFor(() => expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled());
    await client.disconnect();
    release(new FakeMediaStream("late", [track]) as unknown as MediaStream);
    await connecting;
    expect(track.stopped).toBe(true);
    expect(sendSignalMock).not.toHaveBeenCalledWith(expect.objectContaining({ action: "join" }));
  });

  it("releases the microphone when joining fails", async () => {
    const { VekkoSfuClient } = await import("./vekkoSfuClient");
    const client = new VekkoSfuClient();
    sendSignalMock.mockRejectedValueOnce(new Error("join failed"));
    await expect(client.connect("room", "", options)).rejects.toThrow("join failed");
    expect(FakeRTCPeerConnection.lastInstance?.sentTracks[0]?.stopped).toBe(true);
    expect(FakeRTCPeerConnection.lastInstance?.connectionState).toBe("closed");
  });

  it("keeps transferred camera and screen tracks and starts gated", async () => {
    const { VekkoSfuClient } = await import("./vekkoSfuClient");
    const client = new VekkoSfuClient();
    const camera = new FakeTrack("cam", "video"),
      screen = new FakeTrack("screen", "video");
    client.setPendingLocalCamera(new FakeMediaStream("c", [camera]) as unknown as MediaStream);
    client.setPendingLocalScreen(new FakeMediaStream("s", [screen]) as unknown as MediaStream);
    await client.connect("call_1", "vox-sfu:user-1", {
      canPublish: true,
      muted: true,
      deafened: false,
    });
    const tracks = FakeRTCPeerConnection.lastInstance?.sentTracks;
    expect(tracks).toEqual(expect.arrayContaining([camera, screen]));
    expect(tracks?.find((t) => t.kind === "audio")?.enabled).toBe(false);
    expect(camera.stopped || screen.stopped).toBe(false);
    await client.disconnect();
    expect(camera.stopped && screen.stopped).toBe(true);
  });

  it("serializes back-to-back server SDP and retries a crossed local offer", async () => {
    const { VekkoSfuClient } = await import("./vekkoSfuClient");
    const client = new VekkoSfuClient();
    await client.connect("room", "vox-sfu:user", options);
    const pc = FakeRTCPeerConnection.lastInstance!;
    const local = vi.spyOn(pc, "setLocalDescription");
    const offer = { action: "offer" as const, room_name: "room", sdp: "v=0", track_hints: [] };
    const answer = { action: "answer" as const, room_name: "room", sdp: "v=0" };
    await Promise.all([client.handleSignal(answer), client.handleSignal(offer)]);
    expect(local.mock.calls.map(([s]) => s.type)).toEqual(["answer"]);
    await client.publishCameraStream(
      new FakeMediaStream("cam", [new FakeTrack("c", "video")]) as unknown as MediaStream,
    );
    await client.handleSignal(offer);
    expect(local.mock.calls.map(([s]) => s.type)).toEqual([
      "answer",
      "offer",
      "rollback",
      "answer",
      "offer",
    ]);
    await client.handleSignal(answer);
    expect(pc.signalingState).toBe("stable");
    await client.disconnect();
  });

  it("adds independent screen senders after joining and stops both without stopping voice", async () => {
    const { VekkoSfuClient } = await import("./vekkoSfuClient");
    const client = new VekkoSfuClient();
    await client.connect("room", "vox-sfu:user", options);
    await client.handleSignal({ action: "answer", room_name: "room", sdp: "v=0" });
    const pc = FakeRTCPeerConnection.lastInstance!;
    const mic = pc.sentTracks[0];
    const video = new FakeTrack("slides", "video"),
      audio = new FakeTrack("tab", "audio");
    const screen = new FakeMediaStream("share", [video, audio]);
    await client.publishScreenStream(screen as unknown as MediaStream, { audio: true });
    for (const track of [video, audio]) {
      expect(pc.addTransceiver).toHaveBeenCalledWith(track, {
        direction: "sendonly",
        streams: [screen],
        ...(track === video ? { sendEncodings: [{ maxBitrate: 8000000, maxFramerate: 30 }] } : {}),
      });
    }
    expect(sendSignalMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "offer",
        track_hints: expect.arrayContaining([
          expect.objectContaining({ kind: "screen_audio", track_id: "tab" }),
          expect.objectContaining({ kind: "screen_video", track_id: "slides" }),
        ]),
      }),
    );
    await client.setMuted(true);
    expect(mic.enabled).toBe(false);
    expect(audio.enabled).toBe(true);
    await client.setScreenShareEnabled(false);
    expect(audio.stopped && video.stopped).toBe(true);
    expect(pc.sentTracks).toEqual([mic]);
    expect(mic.stopped).toBe(false);
    await client.disconnect();
  });

  it("connects, sends join + offer with track_hints, and handles answer", async () => {
    const { VekkoSfuClient } = await import("./vekkoSfuClient");
    const client = new VekkoSfuClient();
    const onConnectionState = vi.fn();

    await client.connect("voice_123", "vox-sfu:user-1", {
      canPublish: true,
      muted: false,
      deafened: false,
      onConnectionState,
    });

    expect(sendSignalMock).toHaveBeenCalledWith({
      action: "join",
      room_name: "voice_123",
    });
    expect(sendSignalMock).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "offer",
        room_name: "voice_123",
        track_hints: expect.arrayContaining([
          expect.objectContaining({
            stream_id: "mic-stream",
            track_id: "mic-1",
            user_id: "user-1",
            kind: "microphone",
          }),
        ]),
      }),
    );

    await client.handleSignal({
      action: "answer",
      room_name: "voice_123",
      sdp: "v=0\r\n",
    });
    expect(FakeRTCPeerConnection.lastInstance?.signalingState).toBe("stable");

    await client.disconnect();
    expect(sendSignalMock).toHaveBeenCalledWith({
      action: "leave",
      room_name: "voice_123",
    });
  });

  it("classifies remote screen_video and camera tracks from server renegotiation offers", async () => {
    const { VekkoSfuClient } = await import("./vekkoSfuClient");
    const client = new VekkoSfuClient();
    const onVideoTracksChanged = vi.fn();

    await client.connect("call_999", "vox-sfu:user-1", {
      canPublish: true,
      muted: false,
      deafened: false,
      onVideoTracksChanged,
    });
    await client.handleSignal({ action: "answer", room_name: "call_999", sdp: "v=0\r\n" });

    const remoteUserId = "01950000-0000-7000-8000-000000000002";
    await client.handleSignal({
      action: "offer",
      room_name: "call_999",
      sdp: "v=0\r\n",
      track_hints: [
        {
          stream_id: `vox-${remoteUserId}`,
          track_id: "remote-screen-1",
          user_id: remoteUserId,
          display_name: "Bob",
          kind: "screen_video",
        },
      ],
    });

    expect(sendSignalMock).toHaveBeenCalledWith(
      expect.objectContaining({ action: "answer", room_name: "call_999" }),
    );

    const pc = FakeRTCPeerConnection.lastInstance!;
    const remoteTrack = new FakeTrack("remote-screen-1", "video");
    const remoteStream = new FakeMediaStream(`vox-${remoteUserId}`, [remoteTrack]);
    pc.ontrack?.({ track: remoteTrack, streams: [remoteStream] });

    expect(onVideoTracksChanged).toHaveBeenLastCalledWith([
      expect.objectContaining({
        participantIdentity: remoteUserId,
        participantName: "Bob",
        source: "screen_share",
        isLocal: false,
        mediaStreamTrack: remoteTrack,
      }),
    ]);

    await client.setMuted(true);
    expect(sendSignalMock).toHaveBeenCalledWith({
      action: "set_muted",
      room_name: "call_999",
      muted: true,
    });

    await client.disconnect();
  });
});

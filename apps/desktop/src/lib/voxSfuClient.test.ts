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

  addTransceiver() {
    return {} as RTCRtpTransceiver;
  }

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

describe("VoxSfuClient", () => {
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

  it("keeps transferred camera and screen tracks and starts gated", async () => {
    const { VoxSfuClient } = await import("./voxSfuClient");
    const client = new VoxSfuClient();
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

  it("connects, sends join + offer with track_hints, and handles answer", async () => {
    const { VoxSfuClient } = await import("./voxSfuClient");
    const client = new VoxSfuClient();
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
    const { VoxSfuClient } = await import("./voxSfuClient");
    const client = new VoxSfuClient();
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

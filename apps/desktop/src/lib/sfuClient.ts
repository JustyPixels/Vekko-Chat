import { parseResolutionAndFps } from "./screenPreset";
import type { MicrophoneSettings } from "./microphone";
export interface SfuVideoTrackInfo {
  key: string;
  participantIdentity: string;
  participantName: string;
  source: "camera" | "screen_share";
  isLocal: boolean;
  mediaStreamTrack?: MediaStreamTrack;
}

export interface SfuConnectOptions {
  microphone?: MicrophoneSettings;
  canPublish: boolean;
  muted: boolean;
  deafened: boolean;
  onActiveSpeakers?: (speakerIds: string[]) => void;
  onVideoTracksChanged?: (tracks: SfuVideoTrackInfo[]) => void;
  onConnectionState?: (state: string) => void;
  onPingSample?: (rttMs: number) => void;
  onDisconnected?: () => void;
  onError?: (message: string) => void;
  onVideoStats?: (lines: string[]) => void;
}

export interface CameraCaptureOptions {
  deviceId?: string | null;
  resolution?: string;
  simulcast?: boolean;
}

export interface ScreenCaptureOptions {
  resolution?: string;
  audio?: boolean;
  simulcast?: boolean;
  onEnded?: () => void;
}

function mapVideoPreset(resolution: string) {
  switch (resolution) {
    case "480p30":
      return { width: 854, height: 480, frameRate: 30 };
    case "1080p30":
      return { width: 1920, height: 1080, frameRate: 30 };
    case "1080p60":
      return { width: 1920, height: 1080, frameRate: 60 };
    case "720p30":
    default:
      return { width: 1280, height: 720, frameRate: 30 };
  }
}

function requireMediaDevices(): MediaDevices {
  if (typeof navigator === "undefined" || !navigator.mediaDevices) {
    throw new Error("Media devices API is unavailable in this window.");
  }
  return navigator.mediaDevices;
}

export async function captureCameraStream(opts?: CameraCaptureOptions): Promise<MediaStream> {
  const md = requireMediaDevices();
  if (!md.getUserMedia) {
    throw new Error("Camera capture (getUserMedia) is unavailable.");
  }
  const preset = mapVideoPreset(opts?.resolution ?? "720p30");
  const videoConstraints: MediaTrackConstraints = {
    width: { ideal: preset.width },
    height: { ideal: preset.height },
    frameRate: { ideal: preset.frameRate ?? 30 },
    ...(opts?.deviceId ? { deviceId: { exact: opts.deviceId } } : {}),
  };

  try {
    return await md.getUserMedia({ video: videoConstraints, audio: false });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
      return await md.getUserMedia({ video: true, audio: false });
    }
    throw err;
  }
}

export async function captureScreenStream(opts?: ScreenCaptureOptions): Promise<MediaStream> {
  const md = requireMediaDevices();
  if (!md.getDisplayMedia) {
    throw new Error("Screen sharing (getDisplayMedia) is unavailable in this runtime.");
  }
  const preset = parseResolutionAndFps(opts?.resolution ?? "1080p30");
  const videoConstraints: MediaTrackConstraints = {
    width: { ideal: preset.width },
    height: { ideal: preset.height },
    frameRate: { ideal: preset.fps, max: preset.fps },
  };

  try {
    return await md.getDisplayMedia({
      video: videoConstraints,
      audio: opts?.audio ?? true,
    });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "AbortError" || name === "NotAllowedError") {
      throw err;
    }
    if (opts?.audio ?? true) {
      return await md.getDisplayMedia({ video: videoConstraints, audio: false });
    }
    throw err;
  }
}

export function isUserCancelledCapture(err: unknown): boolean {
  if (err instanceof DOMException) {
    return err.name === "AbortError" || err.name === "NotAllowedError";
  }
  if (err && typeof err === "object" && "name" in err) {
    const name = String((err as { name: unknown }).name);
    return name === "AbortError" || name === "NotAllowedError";
  }
  return false;
}

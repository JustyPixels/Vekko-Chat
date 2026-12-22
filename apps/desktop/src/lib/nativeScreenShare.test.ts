import { captureScreenStream } from "./sfuClient";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as ipc from "./ipc";
import {
  parseResolutionAndFps,
  startNativeScreenShare,
  stopNativeScreenShare,
} from "./nativeScreenShare";

describe("parseResolutionAndFps", () => {
  it("parses audio_only preset", () => {
    expect(parseResolutionAndFps("audio_only", 1920, 1080)).toEqual({
      width: 0,
      height: 0,
      fps: 0,
      audioOnly: true,
    });
  });

  it("parses 360p15 and 4K60 presets", () => {
    expect(parseResolutionAndFps("360p15")).toEqual({
      width: 640,
      height: 360,
      fps: 15,
      audioOnly: false,
    });
    expect(parseResolutionAndFps("2160p60")).toEqual({
      width: 3840,
      height: 2160,
      fps: 60,
      audioOnly: false,
    });
  });

  it("caps 4K preset to native monitor resolution without upscaling", () => {
    expect(parseResolutionAndFps("2160p60", 1920, 1080)).toEqual({
      width: 1920,
      height: 1080,
      fps: 60,
      audioOnly: false,
    });
    expect(parseResolutionAndFps("1440p30", 1366, 768)).toEqual({
      width: 1366,
      height: 768,
      fps: 30,
      audioOnly: false,
    });
  });

  it("downscales larger source preserving aspect ratio with even dimensions", () => {
    expect(parseResolutionAndFps("720p30", 2560, 1440)).toEqual({
      width: 1280,
      height: 720,
      fps: 30,
      audioOnly: false,
    });
  });
});

describe("Windows audio sharing", () => {
  const options = { sourceId: "window:101:202", resolution: "audio_only", shareAudio: true };
  function setup() {
    const stop = vi.fn(),
      close = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(ipc, "isTauriRuntime").mockReturnValue(true);
    vi.spyOn(ipc, "screenStopCapture").mockResolvedValue(undefined);
    const start = vi.spyOn(ipc, "screenStartCapture").mockResolvedValue(undefined);
    vi.stubGlobal(
      "MediaStream",
      class {
        getTracks() {
          return [{ stop }];
        }
        addTrack() {}
      },
    );
    vi.stubGlobal(
      "AudioContext",
      class {
        close = close;
        createMediaStreamDestination() {
          return { stream: { getAudioTracks: () => [{ stop }] } };
        }
      },
    );
    return { start, stop, close };
  }
  afterEach(async () => {
    await stopNativeScreenShare();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  it("rejects a blank capture and cleans up after the first-frame timeout", async () => {
    const { stop, close } = setup();
    vi.useFakeTimers();
    const video = { contentHint: "" };
    const proto = HTMLCanvasElement.prototype;
    vi.spyOn(proto, "getContext").mockReturnValue({
      fillRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    Object.defineProperty(proto, "captureStream", {
      configurable: true,
      value: () => ({
        getTracks: () => [{ stop }],
        getVideoTracks: () => [video],
        addTrack: vi.fn(),
      }),
    });
    try {
      const result = expect(
        startNativeScreenShare({ ...options, resolution: "720p30" }),
      ).rejects.toThrow("No video frames");
      await vi.advanceTimersByTimeAsync(5100);
      await result;
      expect(video.contentHint).toBe("detail");
      expect(stop).toHaveBeenCalledOnce();
      expect(close).toHaveBeenCalledOnce();
      expect(document.querySelector("canvas")).toBeNull();
    } finally {
      Reflect.deleteProperty(proto, "captureStream");
    }
  });
  it("closes the audio graph and tracks when WASAPI fails to start", async () => {
    const { start, stop, close } = setup();
    start.mockRejectedValueOnce(new Error("WASAPI failed"));
    await expect(startNativeScreenShare(options)).rejects.toThrow("WASAPI failed");
    expect(stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });
  it("ignores stale end signals and stops when the active window closes", async () => {
    const { start, stop } = setup();
    const onEnded = vi.fn();
    await startNativeScreenShare({ ...options, onEnded });
    await startNativeScreenShare({ ...options, onEnded });
    start.mock.calls[0][1](new ArrayBuffer(0));
    expect(onEnded).not.toHaveBeenCalled();
    start.mock.calls[1][1](new ArrayBuffer(0));
    expect(onEnded).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledTimes(2);
  });
});

it.each([
  ["1080p60", 1920, 1080],
  ["2160p60", 3840, 2160],
] as const)(
  "requests direct %s with bounded dimensions and no audio when disabled",
  async (resolution, width, height) => {
    const getDisplayMedia = vi.fn().mockResolvedValue({});
    vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
    try {
      await captureScreenStream({ resolution, audio: false });
      expect(getDisplayMedia).toHaveBeenCalledWith({
        audio: false,
        video: {
          width: { ideal: width, max: width },
          height: { ideal: height, max: height },
          frameRate: { ideal: 60, max: 60 },
        },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  },
);
it("does not reopen the picker without audio after capture fails", async () => {
  const getDisplayMedia = vi.fn().mockRejectedValue(new Error("capture failed"));
  vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
  try {
    await expect(captureScreenStream({ audio: true })).rejects.toThrow("capture failed");
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});

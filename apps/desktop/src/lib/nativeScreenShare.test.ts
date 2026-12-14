import { describe, expect, it } from "vitest";

import { parseResolutionAndFps } from "./nativeScreenShare";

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

export interface ParsedScreenConfig {
  width: number;
  height: number;
  fps: number;
  audioOnly: boolean;
}

export function parseResolutionAndFps(
  resolution: string,
  sourceWidth?: number,
  sourceHeight?: number,
): ParsedScreenConfig {
  if (resolution === "audio_only") {
    return { width: 0, height: 0, fps: 0, audioOnly: true };
  }
  const match = /^(\d+)p(\d+)$/.exec(resolution.trim());
  const tier = match ? Number(match[1]) : 1080;
  const rawFps = match ? Number(match[2]) : 30;
  const fps = rawFps === 15 || rawFps === 30 || rawFps === 60 ? rawFps : 30;

  let maxW = 1920;
  let maxH = 1080;
  if (tier <= 360) {
    maxW = 640;
    maxH = 360;
  } else if (tier <= 720) {
    maxW = 1280;
    maxH = 720;
  } else if (tier <= 1080) {
    maxW = 1920;
    maxH = 1080;
  } else if (tier <= 1440) {
    maxW = 2560;
    maxH = 1440;
  } else {
    maxW = 3840;
    maxH = 2160;
  }

  if (sourceWidth && sourceHeight && sourceWidth > 0 && sourceHeight > 0) {
    const sw = Math.max(2, sourceWidth);
    const sh = Math.max(2, sourceHeight);
    if (sw <= maxW && sh <= maxH) {
      return {
        width: Math.max(2, sw & ~1),
        height: Math.max(2, sh & ~1),
        fps,
        audioOnly: false,
      };
    }
    const scale = Math.min(maxW / sw, maxH / sh);
    return {
      width: Math.max(2, Math.floor(sw * scale) & ~1),
      height: Math.max(2, Math.floor(sh * scale) & ~1),
      fps,
      audioOnly: false,
    };
  }

  return { width: maxW, height: maxH, fps, audioOnly: false };
}

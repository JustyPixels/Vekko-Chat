import { isTauriRuntime, screenStartCapture, screenStopCapture } from "./ipc";
import { captureScreenStream } from "./sfuClient";

export interface NativeScreenShareOptions {
  onEnded?: (reason: string) => void;
  sourceId: string;
  resolution: string;
  shareAudio: boolean;
  sourceWidth?: number;
  sourceHeight?: number;
}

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

function toUint8Array(payload: unknown): Uint8Array | null {
  if (payload instanceof ArrayBuffer) {
    return new Uint8Array(payload);
  }
  if (ArrayBuffer.isView(payload)) {
    return new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  if (Array.isArray(payload)) {
    return new Uint8Array(payload as number[]);
  }
  return null;
}

let activeAudioCtx: AudioContext | null = null;
let activeCanvas: HTMLCanvasElement | null = null;
let activeStream: MediaStream | null = null;
let generation = 0;
let cancelFrameWait: (() => void) | undefined;

function drawContained(
  ctx2d: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
) {
  ctx2d.fillStyle = "#0b0d12";
  ctx2d.fillRect(0, 0, dstW, dstH);
  if (srcW <= 0 || srcH <= 0) {
    ctx2d.drawImage(source, 0, 0, dstW, dstH);
    return;
  }
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const drawW = Math.round(srcW * scale);
  const drawH = Math.round(srcH * scale);
  const dx = Math.floor((dstW - drawW) / 2);
  const dy = Math.floor((dstH - drawH) / 2);
  ctx2d.drawImage(source, dx, dy, drawW, drawH);
}

async function decodeAndDrawBlob(
  blob: Blob,
  ctx2d: CanvasRenderingContext2D,
  width: number,
  height: number,
): Promise<void> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      if (ctx2d.canvas === activeCanvas) {
        drawContained(ctx2d, bitmap, bitmap.width, bitmap.height, width, height);
      }
      bitmap.close();
      return;
    } catch {
      // Fall back to Image + ObjectURL below
    }
  }

  const url = URL.createObjectURL(blob);
  try {
    await new Promise<void>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        if (ctx2d.canvas === activeCanvas) {
          drawContained(ctx2d, img, img.naturalWidth, img.naturalHeight, width, height);
        }
        resolve();
      };
      img.onerror = () => reject(new Error("Image decode failed"));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function startNativeScreenShare(opts: NativeScreenShareOptions): Promise<MediaStream> {
  if (!isTauriRuntime()) {
    return captureScreenStream({ resolution: opts.resolution, audio: opts.shareAudio });
  }

  const stopping = stopNativeScreenShare();
  const session = generation;
  await stopping;
  if (session !== generation) throw new Error("Capture cancelled.");
  try {
    const { width, height, fps, audioOnly } = parseResolutionAndFps(
      opts.resolution,
      opts.sourceWidth,
      opts.sourceHeight,
    );
    const wantAudio = audioOnly || opts.shareAudio;

    let stream: MediaStream;
    let videoTrack: MediaStreamTrack | undefined;
    let ctx2d: CanvasRenderingContext2D | null = null;

    if (audioOnly) {
      stream = new MediaStream();
    } else {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      // WebView2/Chromium captureStream() requires the canvas to be attached to the DOM
      // and painted to reliably produce non-blank frames for WebRTC encoders.
      canvas.style.position = "fixed";
      canvas.style.left = "-99999px";
      canvas.style.top = "-99999px";
      canvas.style.width = "1px";
      canvas.style.height = "1px";
      canvas.style.opacity = "0.01";
      canvas.style.pointerEvents = "none";
      canvas.style.zIndex = "-1";
      document.body.appendChild(canvas);
      activeCanvas = canvas;

      ctx2d = canvas.getContext("2d");
      if (!ctx2d) {
        throw new Error("Could not initialize offscreen canvas for screen capture.");
      }

      ctx2d.fillStyle = "#0b0d12";
      ctx2d.fillRect(0, 0, width, height);

      stream = canvas.captureStream(fps);
      videoTrack = stream.getVideoTracks()[0];
      // Chromium otherwise treats canvas output as camera video and may halve its size.
      if (videoTrack) videoTrack.contentHint = "detail";
    }
    activeStream = stream;
    const isCurrent = () => session === generation;
    const end = (reason: string) => {
      if (!isCurrent()) return;
      void stopNativeScreenShare();
      opts.onEnded?.(reason);
    };

    const firstFrame = new Promise<void>((resolve) => {
      cancelFrameWait = resolve;
    });
    let decoding = false;
    let pendingFrame: Uint8Array | null = null;

    const drawFrame = async (rawPayload: unknown) => {
      if (!isCurrent() || !ctx2d || audioOnly) return;
      const bytes = toUint8Array(rawPayload);
      if (!bytes || bytes.byteLength === 0) return;

      if (decoding) {
        pendingFrame = bytes;
        return;
      }
      decoding = true;
      try {
        let current: Uint8Array | null = bytes;
        while (current && isCurrent()) {
          pendingFrame = null;
          let blobPart: BlobPart;
          if (current.byteOffset === 0 && current.byteLength === current.buffer.byteLength) {
            blobPart = current as Uint8Array<ArrayBuffer>;
          } else {
            const copy = new Uint8Array(current.byteLength);
            copy.set(current);
            blobPart = copy.buffer;
          }
          const blob = new Blob([blobPart], { type: "image/jpeg" });
          await decodeAndDrawBlob(blob, ctx2d, width, height);
          if (videoTrack && isCurrent()) {
            cancelFrameWait?.();
            cancelFrameWait = undefined;
            (videoTrack as unknown as { requestFrame?: () => void }).requestFrame?.();
          }
          current = pendingFrame;
        }
      } catch {
        // Ignore transient frame decode failure
      } finally {
        decoding = false;
      }
    };

    let audioDest: MediaStreamAudioDestinationNode | null = null;
    let nextStartTime = 0;

    if (wantAudio) {
      if (!window.AudioContext)
        throw new Error("Audio capture unavailable. Disable sharing audio to continue.");
      const audioCtx = new window.AudioContext({ sampleRate: 48_000 });
      activeAudioCtx = audioCtx;
      if (audioCtx.state === "suspended") await audioCtx.resume();
      if (!isCurrent()) throw new Error("Capture cancelled.");
      audioDest = audioCtx.createMediaStreamDestination();
      const audioTrack = audioDest.stream.getAudioTracks()[0];
      if (!audioTrack) throw new Error("No application audio track available.");
      stream.addTrack(audioTrack);
    }

    const handleAudioChunk = (rawPayload: unknown) => {
      if (!activeAudioCtx || !audioDest || !isCurrent()) return;
      const bytes = toUint8Array(rawPayload);
      if (!bytes) return;
      if (!bytes.byteLength) return end("Windows audio capture stopped.");
      const totalFloats = Math.floor(bytes.byteLength / 4);
      const frameCount = Math.floor(totalFloats / 2);
      if (frameCount <= 0) return;

      const aligned = bytes.byteOffset % 4 ? bytes.slice() : bytes;
      const interleaved = new Float32Array(aligned.buffer, aligned.byteOffset, frameCount * 2);
      const audioBuffer = activeAudioCtx.createBuffer(2, frameCount, 48_000);
      const left = audioBuffer.getChannelData(0);
      const right = audioBuffer.getChannelData(1);
      for (let i = 0; i < frameCount; i++) {
        left[i] = interleaved[i * 2];
        right[i] = interleaved[i * 2 + 1];
      }

      const src = activeAudioCtx.createBufferSource();
      src.buffer = audioBuffer;
      src.connect(audioDest);

      const now = activeAudioCtx.currentTime;
      if (nextStartTime < now || nextStartTime - now > 0.25) {
        nextStartTime = now + 0.02;
      }
      src.start(nextStartTime);
      nextStartTime += audioBuffer.duration;
    };

    await screenStartCapture(
      {
        sourceId: opts.sourceId,
        width,
        height,
        fps,
        shareAudio: wantAudio,
      },
      (buf) => {
        if (toUint8Array(buf)?.byteLength === 0) return end("The shared window closed.");
        void drawFrame(buf);
      },
      wantAudio ? handleAudioChunk : undefined,
    );

    if (!audioOnly && isCurrent()) {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          firstFrame,
          new Promise<never>((_, reject) => {
            timeout = setTimeout(
              () =>
                reject(
                  new Error(
                    "No video frames received. Restore the window or use borderless windowed mode.",
                  ),
                ),
              5000,
            );
          }),
        ]);
      } finally {
        clearTimeout(timeout);
      }
    }
    if (!isCurrent()) throw new Error("Capture cancelled.");
    videoTrack?.addEventListener("ended", () => end("Window capture ended."), { once: true });
    return stream;
  } catch (error) {
    if (session === generation) await stopNativeScreenShare();
    throw error;
  }
}

export async function stopNativeScreenShare(): Promise<void> {
  generation++;
  cancelFrameWait?.();
  cancelFrameWait = undefined;
  activeStream?.getTracks().forEach((t) => t.stop());
  activeStream = null;
  const closing = activeAudioCtx?.close().catch(() => {});
  activeAudioCtx = null;
  if (activeCanvas) {
    activeCanvas.remove();
    activeCanvas = null;
  }
  await Promise.all([closing, screenStopCapture().catch(() => {})]);
}

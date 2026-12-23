import { videoStats } from "./videoStats";
import { it, expect } from "vitest";
import { videoStartBitrate, videoEncoding } from "./videoQuality";
it("uses adaptive screen ceilings and favors motion at game frame rates", () => {
  const track = {
    getSettings: () => ({ width: 1920, height: 1080, frameRate: 60 }),
  } as MediaStreamTrack;
  expect(videoEncoding(track, true)).toEqual({ maxBitrate: 20000000, maxFramerate: 60 });
  expect(track.contentHint).toBe("motion");
});
it("sets start bitrate once and preserves audio, RTX and sendonly sections", () => {
  const prefix = "m=audio 9 RTP/AVP 111\r\na=rtpmap:111 opus/48000/2\r\n";
  const video =
    "m=video 9 RTP/AVP 96 97\r\na=rtpmap:96 VP8/90000\r\na=rtpmap:97 rtx/90000\r\na=fmtp:97 apt=96\r\n";
  const end = video + "a=sendonly\r\n";
  const out = videoStartBitrate(prefix + video + end);
  expect(out).toBe(
    prefix + video.replace("VP8/90000", "VP8/90000\r\na=fmtp:96 x-google-start-bitrate=4000") + end,
  );
  expect(videoStartBitrate(out)).toBe(out);
});

it("allows 60 Mbps on a 4K60 screen", () => {
  const t = {
    getSettings: () => ({ width: 3840, height: 2160, frameRate: 60 }),
  } as MediaStreamTrack;
  expect(videoEncoding(t, true)).toEqual({ maxBitrate: 60000000, maxFramerate: 60 });
  expect(t.contentHint).toBe("detail");
});
it("reports interval rates and queue delay without carrying stale samples", () => {
  const sample = videoStats();
  const report = (t: number) =>
    new Map([
      [
        "id",
        {
          id: "id",
          kind: "video",
          type: "inbound-rtp",
          timestamp: 1000 * t,
          frameWidth: 1920,
          frameHeight: 1080,
          framesDecoded: 60 * t,
          bytesReceived: 1000000 * t,
          jitterBufferDelay: 3 * t,
          jitterBufferEmittedCount: 60 * t,
          totalDecodeTime: 0.12 * t,
        },
      ],
    ]) as unknown as RTCStatsReport;
  expect(sample(report(1))).toEqual([]);
  expect(sample(report(2))[0]).toContain("60 fps · 8.00 Mbps · buffer 50 ms · decode 2.0 ms");
  expect(sample(new Map() as unknown as RTCStatsReport)).toEqual([]);
  expect(sample(report(5))).toEqual([]);
});

it("backs off a sustained overloaded 4K screen without penalizing static content", () => {
  const sample = videoStats();
  let scale = 1;
  const sender = {
    track: { id: "screen" },
    getParameters: () => ({ encodings: [{ maxFramerate: 60 }] }),
    setParameters: async (p: RTCRtpSendParameters) => {
      scale = p.encodings[0].scaleResolutionDownBy ?? 1;
    },
  } as unknown as RTCRtpSender;
  for (let i = 0; i < 8; i++) {
    const stats = new Map<string, unknown>([
      ["source", { trackIdentifier: "screen" }],
      [
        "out",
        {
          id: "out",
          mediaSourceId: "source",
          kind: "video",
          type: "outbound-rtp",
          timestamp: 1000 * i,
          framesEncoded: i <= 4 ? i * 32 : 128 + (i - 4) * 10,
          qualityLimitationReason: "cpu",
          bytesSent: i * 1000,
          totalEncodeTime: Math.max(0, i - 4) * 0.8,
          frameWidth: 3840,
          frameHeight: 2160,
        },
      ],
    ]);
    sample(stats as unknown as RTCStatsReport, sender);
    expect(scale).toBe(i < 7 ? 1 : 1.5);
  }
});

it("recovers resolution only with sustained headroom and preserves the requested bitrate", () => {
  const sample = videoStats();
  const encoding = { maxBitrate: 60000000, maxFramerate: 60, scaleResolutionDownBy: 1.5 };
  const sender = {
    track: { id: "screen" },
    getParameters: () => ({ encodings: [encoding] }),
    setParameters: async () => {},
  } as unknown as RTCRtpSender;
  for (let i = 0; i <= 20; i++) {
    const report = new Map<string, unknown>([
      ["source", { trackIdentifier: "screen" }],
      [
        "out",
        {
          id: "out",
          kind: "video",
          type: "outbound-rtp",
          mediaSourceId: "source",
          frameWidth: 2560,
          frameHeight: 1440,
          timestamp: i * 1000,
          framesEncoded: Math.max(0, i - 10) * 60,
          bytesSent: i * 20000,
          totalEncodeTime: Math.max(0, i - 10) * 0.3,
          qualityLimitationReason: i > 10 && i <= 12 ? "bandwidth" : "none",
        },
      ],
    ]);
    sample(report as unknown as RTCStatsReport, sender);
    expect(encoding.scaleResolutionDownBy).toBe(i < 20 ? 1.5 : 1.125);
    expect(encoding.maxBitrate).toBe(60000000);
  }
});

it("honors a negotiated H264-first offer without inventing unsupported codecs", () => {
  const offer =
    "v=0\r\nm=video 9 UDP/TLS/RTP/SAVPF 102 96\r\na=rtpmap:102 H264/90000\r\na=rtpmap:96 VP8/90000\r\n";
  const answer = offer.replace("102 96", "96 102");
  expect(videoStartBitrate(answer, offer)).toContain("SAVPF 102 96");
  expect(videoStartBitrate(answer, offer)).toContain("x-google-start-bitrate=12000");
  const vp8 = answer.replace("96 102", "96").replace("a=rtpmap:102 H264/90000\r\n", "");
  expect(videoStartBitrate(vp8, offer)).not.toContain("102");
});

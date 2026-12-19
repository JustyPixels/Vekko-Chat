import { videoStats } from "./videoStats";
import { it, expect } from "vitest";
import { videoStartBitrate, videoEncoding } from "./videoQuality";
it("uses adaptive screen ceilings and favors motion at game frame rates", () => {
  const track = {
    getSettings: () => ({ width: 1920, height: 1080, frameRate: 60 }),
  } as MediaStreamTrack;
  expect(videoEncoding(track, true)).toEqual({ maxBitrate: 12000000, maxFramerate: 60 });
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

it("allows 30 Mbps on a 4K60 screen", () => {
  const t = {
    getSettings: () => ({ width: 3840, height: 2160, frameRate: 60 }),
  } as MediaStreamTrack;
  expect(videoEncoding(t, true)).toEqual({ maxBitrate: 30000000, maxFramerate: 60 });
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
          framesEncoded: i * 10,
          bytesSent: i * 1000,
          totalEncodeTime: Math.max(0, i - 4) * 0.8,
          frameWidth: 3840,
          frameHeight: 2160,
        },
      ],
    ]);
    sample(stats as unknown as RTCStatsReport, sender);
    expect(scale).toBe(i < 7 ? 1 : 2);
  }
});

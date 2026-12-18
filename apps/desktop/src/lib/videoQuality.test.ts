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

// WebRTC still adapts to congestion. These values are ceilings in bits per second.
export function videoEncoding(track: MediaStreamTrack, screen: boolean): RTCRtpEncodingParameters {
  const { width = 1920, height = 1080, frameRate = 30 } = track.getSettings?.() ?? {};
  if (screen) track.contentHint = frameRate >= 30 && height <= 1440 ? "motion" : "detail";
  const pixels = width * height;
  const mbps = screen
    ? pixels <= 640 * 360
      ? 2
      : pixels <= 1280 * 720
        ? 5
        : pixels <= 1920 * 1080
          ? 8
          : pixels <= 2560 * 1440
            ? 14
            : 20
    : pixels <= 1280 * 720
      ? 2.5
      : 4;
  const highFpsScale = !screen ? 1.5 : pixels > 2560 * 1440 ? 3 : 2.5;
  return {
    maxBitrate: Math.round(mbps * 1_000_000 * (frameRate > 30 ? highFpsScale : 1)),
    maxFramerate: Math.min(60, Math.max(1, Math.round(frameRate))),
  };
}

// Chromium can start a detailed screen track at voice-call bitrates. Give it
// an initial estimate without a minimum that would prevent backing off.
export function videoStartBitrate(sdp: string): string {
  return sdp
    .split(/(?=^m=)/m)
    .map((section) => {
      if (
        !section.startsWith("m=video ") ||
        section.startsWith("m=video 0 ") ||
        /^a=(sendonly|inactive)\r?$/m.test(section)
      )
        return section;
      const start = "x-google-start-bitrate=4000";
      const newline = section.includes("\r\n") ? "\r\n" : "\n";
      return section
        .replace(/^a=rtpmap:(\d+) (?:VP8|VP9|H264|AV1)\/90000(?=\r?$)/gim, (line, pt) => {
          return section.includes("a=fmtp:" + pt + " ")
            ? line
            : line + newline + "a=fmtp:" + pt + " " + start;
        })
        .replace(/^a=fmtp:(\d+) [^\r\n]+/gm, (line, pt) => {
          if (
            line.includes("x-google-start-bitrate") ||
            !new RegExp("^a=rtpmap:" + pt + " (VP8|VP9|H264|AV1)/90000", "mi").test(section)
          )
            return line;
          return line + ";" + start;
        });
    })
    .join("");
}

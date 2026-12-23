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
export function videoStartBitrate(sdp: string, localOffer?: string): string {
  const offered = localOffer?.split(/(?=^m=)/m);
  return sdp
    .split(/(?=^m=)/m)
    .map((section, index) => {
      if (
        !section.startsWith("m=video ") ||
        section.startsWith("m=video 0 ") ||
        /^a=(sendonly|inactive)\r?$/m.test(section)
      )
        return section;
      // str0m returns VP8 first even for a Windows H.264-first screen offer.
      // Preserve only an accepted first choice, without dropping fallback codecs.
      const offer = offered?.[index];
      const first = offer?.match(/^m=video [^ ]+ [^ ]+ (\d+)/)?.[1];
      const preferH264 =
        first &&
        offer?.includes("a=rtpmap:" + first + " H264/90000") &&
        section.includes("a=rtpmap:" + first + " H264/90000");
      if (first && preferH264) {
        section = section.replace(
          /^(m=video [^ ]+ [^ ]+ )([\d ]+)/,
          (line, prefix, formats: string) => {
            const pts = formats.split(" ");
            return pts.includes(first)
              ? prefix + [first, ...pts.filter((pt) => pt !== first)].join(" ")
              : line;
          },
        );
      }
      const start = preferH264 ? "x-google-start-bitrate=12000" : "x-google-start-bitrate=4000";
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

// WebView2 can expose NVENC via H.264 even when MediaCapabilities reports software.
export function addScreenVideo(
  pc: RTCPeerConnection,
  track: MediaStreamTrack,
  stream: MediaStream,
  direction: RTCRtpTransceiverDirection,
) {
  const encoding = videoEncoding(track, true);
  const transceiver = pc.addTransceiver(track, {
    direction,
    streams: [stream],
    sendEncodings: [encoding],
  });
  if (
    transceiver.setCodecPreferences &&
    typeof RTCRtpSender !== "undefined" &&
    /Windows/i.test(navigator.userAgent)
  ) {
    const codecs = RTCRtpSender.getCapabilities?.("video")?.codecs ?? [];
    const preferred = codecs.filter(
      (c) =>
        c.mimeType.toLowerCase() === "video/h264" &&
        c.sdpFmtpLine?.includes("packetization-mode=1"),
    );
    if (preferred.length) {
      try {
        transceiver.setCodecPreferences([
          ...preferred,
          ...codecs.filter((c) => !preferred.includes(c)),
        ]);
        track.contentHint = "detail";
      } catch {
        console.warn("Screen codec preference unavailable. Using default negotiation.");
      }
    }
  }
  return transceiver.sender;
}

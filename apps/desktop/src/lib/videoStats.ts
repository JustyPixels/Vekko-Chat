type Sample = Omit<RTCInboundRtpStreamStats, "type"> & Omit<RTCOutboundRtpStreamStats, "type">;
export function videoStats() {
  let previous = new Map<string, Sample>();
  let overload = 0;
  let lastTrack: MediaStreamTrack | null = null;
  return (report: RTCStatsReport, screen?: RTCRtpSender | null) => {
    if (lastTrack !== screen?.track) {
      overload = 0;
      lastTrack = screen?.track ?? null;
    }
    const next = new Map<string, Sample>();
    const lines: string[] = [];
    let rtt: number | undefined;
    report.forEach((s) => {
      if (s.type === "candidate-pair" && s.nominated && s.currentRoundTripTime != null)
        rtt = s.currentRoundTripTime;
      if (s.kind !== "video" || !["inbound-rtp", "outbound-rtp"].includes(s.type)) return;
      const old = previous.get(s.id);
      next.set(s.id, s);
      const incoming = s.type === "inbound-rtp";
      const bytes = incoming ? "bytesReceived" : "bytesSent";
      const frames = incoming ? "framesDecoded" : "framesEncoded";
      if (!old || s.timestamp <= old.timestamp || !s.frameWidth) return;
      const elapsed = s.timestamp - old.timestamp;
      const prevFrames = old[frames],
        prevBytes = old[bytes];
      if (prevFrames == null || prevBytes == null || s[frames] == null || s[bytes] == null) return;
      const count = s[frames] - prevFrames;
      if (count < 0 || s[bytes] < prevBytes) return;
      const mbps = ((s[bytes] - prevBytes) * 0.008) / elapsed;
      const parts = [
        incoming ? "Receive" : "Send",
        s.frameWidth + "×" + s.frameHeight,
        Math.round((count * 1000) / elapsed) + " fps",
        mbps.toFixed(2) + " Mbps",
      ];
      if (incoming) {
        if (s.jitter != null) parts.push("jitter " + Math.round(s.jitter * 1000) + " ms");
        if (s.packetsLost != null) parts.push(s.packetsLost + " packets lost");
        if (s.framesDropped != null) parts.push(s.framesDropped + " frames dropped");
        const emitted = s.jitterBufferEmittedCount - (old.jitterBufferEmittedCount ?? 0);
        if (emitted > 0 && s.jitterBufferDelay != null && old.jitterBufferDelay != null)
          parts.push(
            "buffer " +
              Math.round((1000 * (s.jitterBufferDelay - old.jitterBufferDelay)) / emitted) +
              " ms",
          );
        if (count > 0 && s.totalDecodeTime != null && old.totalDecodeTime != null)
          parts.push(
            "decode " +
              ((1000 * (s.totalDecodeTime - old.totalDecodeTime)) / count).toFixed(1) +
              " ms",
          );
      } else if (s.qualityLimitationReason && s.qualityLimitationReason !== "none")
        parts.push("limited by " + s.qualityLimitationReason);
      if (
        !incoming &&
        screen?.track &&
        report.get(s.mediaSourceId)?.trackIdentifier === screen.track.id
      ) {
        const params = screen.getParameters();
        const encoding = params.encodings[0];
        const target = encoding?.maxFramerate ?? 30;
        const fps = (count * 1000) / elapsed;
        const cost =
          count > 0 && old.totalEncodeTime != null && s.totalEncodeTime != null
            ? ((s.totalEncodeTime - old.totalEncodeTime) * 1000) / count
            : 0;
        if (cost > 0) parts.push("encode " + cost.toFixed(1) + " ms");
        // Idle desktops also emit few frames. Require sustained encoder load before scaling.
        const slow =
          s.frameHeight > 1080 &&
          fps < target * 0.65 &&
          (cost > 1000 / target || s.qualityLimitationReason === "cpu");
        overload = slow ? overload + 1 : 0;
        if (overload >= 3 && encoding) {
          overload = 0;
          encoding.scaleResolutionDownBy =
            ((encoding.scaleResolutionDownBy ?? 1) * s.frameHeight) / 1080;
          encoding.maxBitrate = target > 30 ? 12000000 : 8000000;
          void screen
            .setParameters(params)
            .catch(() => console.warn("Screen encoder could not switch to 1080p"));
        }
      }
      lines.push(parts.join(" · "));
    });
    previous = next;
    if (lines.length && rtt != null) lines.unshift("RTT " + Math.round(1000 * rtt) + " ms");
    return lines;
  };
}

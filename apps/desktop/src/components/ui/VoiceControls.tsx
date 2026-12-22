import {
  Headphones,
  HeadphoneOff,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Video,
  VideoOff,
} from "lucide-react";

import { cn } from "../../lib/cn";
import { Tooltip } from "./Tooltip";

export interface VoiceControlsProps {
  muted: boolean;
  deafened: boolean;
  cameraOn?: boolean;
  screenSharing?: boolean;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  onToggleCamera?: () => void;
  onToggleScreenShare?: () => void;
  onDisconnect: () => void;
  compact?: boolean;
}

export function VoiceControls({
  muted,
  deafened,
  cameraOn = false,
  screenSharing = false,
  onToggleMute,
  onToggleDeafen,
  onToggleCamera,
  onToggleScreenShare,
  onDisconnect,
  compact = false,
}: VoiceControlsProps) {
  const btnSize = compact ? "h-8 w-8" : "h-10 w-10";

  return (
    <div
      role="group"
      aria-label="Call controls"
      className="flex flex-wrap justify-center items-center gap-2 rounded-3xl bg-[var(--vekko-bg-elevated)] border border-[var(--vekko-border-strong)] p-2 shadow-lg"
    >
      <Tooltip content={muted ? "Unmute Microphone" : "Mute Microphone"}>
        <button
          type="button"
          onClick={onToggleMute}
          aria-label={muted ? "Unmute" : "Mute"}
          aria-pressed={muted}
          className={cn(
            "inline-flex items-center justify-center rounded-full border transition-colors cursor-pointer",
            btnSize,
            muted
              ? "bg-[var(--vekko-danger)]/20 border-[var(--vekko-danger)]/50 text-[var(--vekko-danger)]"
              : "bg-[var(--vekko-bg-elevated)] border-[var(--vekko-border-subtle)] text-[var(--vekko-text-primary)] hover:border-[var(--vekko-accent)]",
          )}
        >
          {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
      </Tooltip>

      <Tooltip content={deafened ? "Undeafen Audio" : "Deafen Audio"}>
        <button
          type="button"
          onClick={onToggleDeafen}
          aria-label={deafened ? "Undeafen" : "Deafen"}
          aria-pressed={deafened}
          className={cn(
            "inline-flex items-center justify-center rounded-full border transition-colors cursor-pointer",
            btnSize,
            deafened
              ? "bg-[var(--vekko-danger)]/20 border-[var(--vekko-danger)]/50 text-[var(--vekko-danger)]"
              : "bg-[var(--vekko-bg-elevated)] border-[var(--vekko-border-subtle)] text-[var(--vekko-text-primary)] hover:border-[var(--vekko-accent)]",
          )}
        >
          {deafened ? <HeadphoneOff className="h-4 w-4" /> : <Headphones className="h-4 w-4" />}
        </button>
      </Tooltip>

      {onToggleCamera && (
        <Tooltip content={cameraOn ? "Turn Off Camera" : "Turn On Camera"}>
          <button
            type="button"
            onClick={onToggleCamera}
            aria-label={cameraOn ? "Turn Off Camera" : "Turn On Camera"}
            aria-pressed={cameraOn}
            className={cn(
              "inline-flex items-center justify-center rounded-full border transition-colors cursor-pointer",
              btnSize,
              cameraOn
                ? "bg-[var(--vekko-accent-subtle)] border-[var(--vekko-accent)] text-[var(--vekko-ink)]"
                : "bg-[var(--vekko-bg-elevated)] border-[var(--vekko-border-subtle)] text-[var(--vekko-text-primary)] hover:border-[var(--vekko-accent)]",
            )}
          >
            {cameraOn ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
          </button>
        </Tooltip>
      )}

      {onToggleScreenShare && (
        <Tooltip content={screenSharing ? "Stop Screen Share" : "Share Screen"}>
          <button
            type="button"
            onClick={onToggleScreenShare}
            aria-label={screenSharing ? "Stop Screen Share" : "Share Screen"}
            aria-pressed={screenSharing}
            className={cn(
              "inline-flex items-center justify-center rounded-full border transition-colors cursor-pointer",
              compact ? btnSize : "min-h-10 px-3 gap-2 text-sm font-semibold",
              screenSharing
                ? "bg-[var(--vekko-accent-subtle)] border-[var(--vekko-accent)] text-[var(--vekko-ink)]"
                : "bg-[var(--vekko-bg-elevated)] border-[var(--vekko-border-subtle)] text-[var(--vekko-text-primary)] hover:border-[var(--vekko-accent)]",
            )}
          >
            <MonitorUp className="h-4 w-4" />
            {!compact && <span>{screenSharing ? "Stop sharing" : "Share screen"}</span>}
          </button>
        </Tooltip>
      )}

      <Tooltip content="Disconnect Voice">
        <button
          type="button"
          onClick={onDisconnect}
          aria-label="Disconnect Voice"
          className={cn(
            "inline-flex items-center justify-center rounded-full bg-[var(--vekko-danger)] text-white hover:opacity-90 transition-opacity cursor-pointer",
            btnSize,
          )}
        >
          <PhoneOff className="h-4 w-4" />
        </button>
      </Tooltip>
    </div>
  );
}

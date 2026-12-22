import { Hash, Volume2 } from "lucide-react";

import { cn } from "../../lib/cn";
import { NotificationBadge } from "./NotificationBadge";

export interface ChannelItemProps {
  name: string;
  kind: "text" | "voice";
  active?: boolean;
  unread?: boolean;
  mentionCount?: number;
  connectedCount?: number;
  onClick: () => void;
}

export function ChannelItem({
  name,
  kind,
  active = false,
  unread = false,
  mentionCount = 0,
  connectedCount = 0,
  onClick,
}: ChannelItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex w-full items-center gap-2 rounded-[var(--vekko-radius-sm)] px-3 py-2 text-sm transition-colors cursor-pointer text-left",
        active
          ? "bg-[var(--vekko-bg-active)] text-[var(--vekko-text-primary)] font-medium"
          : unread
            ? "text-[var(--vekko-text-primary)] font-medium hover:bg-[var(--vekko-bg-hover)]"
            : "text-[var(--vekko-text-secondary)] hover:text-[var(--vekko-text-primary)] hover:bg-[var(--vekko-bg-hover)]",
      )}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute left-0 h-5 w-1 rounded-r-full bg-[var(--vekko-ink)]"
        />
      )}
      {unread && !active && (
        <span
          aria-hidden="true"
          className="absolute left-0.5 h-2 w-1 rounded-full bg-[var(--vekko-accent)]"
        />
      )}
      {kind === "text" ? (
        <Hash className="h-4 w-4 shrink-0 group-aria-[current=page]:text-[var(--vekko-ink)] text-[var(--vekko-text-muted)]" />
      ) : (
        <Volume2 className="h-4 w-4 shrink-0 group-aria-[current=page]:text-[var(--vekko-ink)] text-[var(--vekko-text-muted)]" />
      )}
      <span className="truncate flex-1">{name}</span>
      {mentionCount > 0 && <NotificationBadge count={mentionCount} />}
      {kind === "voice" && connectedCount > 0 && (
        <span className="text-[11px] font-mono text-[var(--vekko-success)]">{connectedCount}</span>
      )}
    </button>
  );
}

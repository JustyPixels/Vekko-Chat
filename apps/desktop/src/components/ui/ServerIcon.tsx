import type { ReactNode } from "react";

import { cn } from "../../lib/cn";
import { NotificationBadge } from "./NotificationBadge";
import { Tooltip } from "./Tooltip";

export interface ServerIconProps {
  name: string;
  initials?: string;
  imageUrl?: string;
  accentColor?: string;
  active?: boolean;
  unreadCount?: number;
  hasUnread?: boolean;
  onClick: () => void;
  icon?: ReactNode;
}

export function ServerIcon({
  name,
  initials,
  imageUrl,
  accentColor,
  active = false,
  unreadCount = 0,
  hasUnread = false,
  onClick,
  icon,
}: ServerIconProps) {
  return (
    <div className="relative flex items-center justify-center w-full">
      <span
        aria-hidden="true"
        className={cn(
          "absolute left-0 w-1 rounded-r-full bg-[var(--vekko-accent)] transition-[height,opacity]",
          active ? "h-8 opacity-100" : hasUnread ? "h-2.5 opacity-80" : "h-0 opacity-0",
        )}
      />
      <Tooltip content={name} side="right">
        <button
          type="button"
          onClick={onClick}
          aria-label={name}
          aria-current={active ? "page" : undefined}
          className={cn(
            "relative flex h-11 w-11 items-center justify-center font-semibold text-sm transition-[background-color,border-color,color,border-radius] cursor-pointer select-none border",
            active
              ? "rounded-[14px] bg-[var(--vekko-accent)] text-[var(--vekko-accent-fg)] border-[var(--vekko-accent-hover)] shadow-sm"
              : "rounded-[22px] hover:rounded-[14px] bg-[var(--vekko-bg-elevated)] text-[var(--vekko-text-primary)] border-[var(--vekko-border-subtle)] hover:border-[var(--vekko-accent)]",
          )}
          style={!active && accentColor ? { borderColor: `${accentColor}55` } : undefined}
        >
          {icon ??
            (imageUrl ? (
              <img
                src={imageUrl}
                alt={name}
                className="h-full w-full rounded-[inherit] object-cover"
              />
            ) : (
              <span>{initials ?? name.slice(0, 2).toUpperCase()}</span>
            ))}
          {unreadCount > 0 && (
            <NotificationBadge
              count={unreadCount}
              className="absolute -bottom-1 -right-1 ring-2 ring-[var(--vekko-bg-canvas)]"
            />
          )}
        </button>
      </Tooltip>
    </div>
  );
}

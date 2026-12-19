import { BellOff, CheckCheck } from "lucide-react";

import { cn } from "../../lib/cn";
import { navigateToNotification } from "../../lib/notificationJump";
import { useAuthStore } from "../../stores/authStore";
import { type LiveNotificationItem, useNotificationStore } from "../../stores/notificationStore";
import { useUiStore } from "../../stores/uiStore";
import { Button, EmptyState, ErrorState, LoadingState } from "../ui";

export function NotificationsView() {
  const { user } = useAuthStore();
  const isLive = user != null;
  const { viewMode, setViewMode, notifications, markAllNotificationsRead } = useUiStore();
  const { items: liveItems, markAllRead: markAllLiveRead } = useNotificationStore();

  if (!isLive && viewMode === "loading") {
    return <LoadingState label="Loading notifications..." />;
  }

  if (!isLive && viewMode === "error") {
    return (
      <ErrorState
        title="Unable to load notifications (Preview)"
        message="Simulated error state. Click Retry to restore."
        onRetry={() => setViewMode("normal")}
      />
    );
  }

  const visible = isLive ? liveItems : viewMode === "empty" ? [] : notifications;
  const unreadCount = visible.filter((n) => !n.read).length;

  return (
    <div className="flex flex-1 flex-col min-h-0 bg-[var(--vekko-bg-surface)] p-5 gap-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-[var(--vekko-text-secondary)]">
          {unreadCount} unread notification{unreadCount === 1 ? "" : "s"}
          {isLive ? "" : " (UI Preview)"}
        </p>
        <Button
          variant="secondary"
          size="sm"
          disabled={unreadCount === 0}
          onClick={isLive ? markAllLiveRead : markAllNotificationsRead}
        >
          <CheckCheck className="h-3.5 w-3.5" />
          <span>Mark all read</span>
        </Button>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={<BellOff className="h-6 w-6" />}
          title="You're all caught up"
          description="Mentions, direct messages, incoming calls, and friend requests will appear here."
          action={
            !isLive && viewMode === "empty" ? (
              <Button variant="secondary" size="sm" onClick={() => setViewMode("normal")}>
                Restore Notifications
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="flex-1 overflow-y-auto space-y-2.5">
          {visible.map((notif) => (
            <div
              key={notif.id}
              onClick={() => {
                if (isLive) {
                  void navigateToNotification(notif as LiveNotificationItem);
                }
              }}
              className={cn(
                "rounded-[var(--vekko-radius-md)] border p-3.5 transition-colors",
                isLive ? "cursor-pointer hover:border-[var(--vekko-accent)]/70" : "",
                notif.read
                  ? "border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)]/40"
                  : "border-[var(--vekko-accent)]/50 bg-[var(--vekko-accent-subtle)]",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">{notif.title}</h3>
                <span className="text-[11px] text-[var(--vekko-text-muted)]">
                  {notif.timestamp}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--vekko-text-secondary)]">{notif.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

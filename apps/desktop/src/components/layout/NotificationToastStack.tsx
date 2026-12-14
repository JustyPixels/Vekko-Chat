import { AtSign, Bell, MessageSquare, PhoneCall, UserPlus, X } from "lucide-react";

import { navigateToNotification } from "../../lib/notificationJump";
import { useNotificationStore } from "../../stores/notificationStore";

export function NotificationToastStack() {
  const toasts = useNotificationStore((s) => s.toasts);
  const dismissToast = useNotificationStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2 pointer-events-none"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.kind === "mention"
            ? AtSign
            : toast.kind === "dm" || toast.kind === "message"
              ? MessageSquare
              : toast.kind === "friend_request"
                ? UserPlus
                : toast.kind === "call"
                  ? PhoneCall
                  : Bell;

        return (
          <div
            key={toast.id}
            role="button"
            tabIndex={0}
            onClick={() => void navigateToNotification(toast)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                void navigateToNotification(toast);
              }
            }}
            className="pointer-events-auto group flex items-start gap-2.5 rounded-[var(--vox-radius-md)] border border-[var(--vox-accent)]/40 bg-[var(--vox-bg-elevated)]/95 p-3 shadow-xl backdrop-blur-md transition-all hover:border-[var(--vox-accent)] hover:bg-[var(--vox-bg-elevated)] cursor-pointer vox-anim-modal-in"
          >
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--vox-accent-subtle)] text-[var(--vox-accent)]">
              <Icon className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-semibold text-[var(--vox-text-primary)]">
                  {toast.title}
                </p>
                <span className="shrink-0 text-[10px] text-[var(--vox-text-muted)]">
                  {toast.timestamp}
                </span>
              </div>
              <p className="mt-0.5 line-clamp-2 text-xs text-[var(--vox-text-secondary)]">
                {toast.body}
              </p>
              <p className="mt-1 text-[10px] font-medium text-[var(--vox-accent)]">
                Click to jump to message
              </p>
            </div>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={(e) => {
                e.stopPropagation();
                dismissToast(toast.id);
              }}
              className="rounded p-0.5 text-[var(--vox-text-muted)] hover:bg-[var(--vox-bg-hover)] hover:text-[var(--vox-text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

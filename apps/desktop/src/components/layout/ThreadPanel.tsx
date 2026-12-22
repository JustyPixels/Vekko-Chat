import { useState } from "react";
import { MessageSquare, SendHorizontal, Smile, X } from "lucide-react";

import { playMessageSendSound } from "../../lib/sounds";
import { useAuthStore } from "../../stores/authStore";
import { useMessageStore } from "../../stores/messageStore";
import { useThemeStore } from "../../stores/themeStore";
import { Button, EmojiGifPicker, MessageCard } from "../ui";

function formatThreadTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function ThreadPanel({ channelId }: { channelId: string }) {
  const { user } = useAuthStore();
  const compactMode = useThemeStore((s) => s.density === "compact");
  const {
    activeThreadChannelId,
    activeThreadRootId,
    threadRootById,
    threadMessagesByRootId,
    threadLoading,
    closeThread,
    sendThreadReply,
    editMessage,
    deleteMessage,
    toggleReaction,
  } = useMessageStore();

  const [draft, setDraft] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);

  if (!user || !activeThreadRootId || activeThreadChannelId !== channelId) {
    return null;
  }

  const root = threadRootById[activeThreadRootId];
  const replies = threadMessagesByRootId[activeThreadRootId] ?? [];

  const handleSend = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    setDraft("");
    void sendThreadReply(channelId, activeThreadRootId, trimmed);
    playMessageSendSound();
  };

  return (
    <aside className="flex w-80 lg:w-96 shrink-0 flex-col border-l border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)]">
      <div className="flex h-12 items-center justify-between border-b border-[var(--vekko-border-subtle)] px-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--vekko-text-primary)]">
          <MessageSquare className="h-4 w-4 text-[var(--vekko-accent)]" />
          <span>Thread</span>
        </div>
        <Button size="sm" variant="icon" aria-label="Close thread" onClick={closeThread}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-3 space-y-2">
        {threadLoading && !root ? (
          <p className="py-6 text-center text-xs text-[var(--vekko-text-muted)]">
            Loading thread...
          </p>
        ) : (
          <>
            {root && (
              <div className="border-b border-[var(--vekko-border-subtle)] pb-2">
                <MessageCard
                  id={root.id}
                  communityId={root.community_id}
                  authorId={root.author_id}
                  authorAvatarKey={root.author_avatar_key}
                  authorName={root.author_display_name}
                  timestamp={formatThreadTime(root.created_at)}
                  embedsAllowed={root.embeds_allowed}
                  content={root.content}
                  edited={root.edited_at != null}
                  compact={compactMode}
                  attachments={root.attachments ?? []}
                  reactions={root.reactions.map((r) => ({
                    emoji: r.emoji,
                    count: r.count,
                    reactedByMe: r.reacted_by_me,
                  }))}
                  onToggleReaction={(id, emoji) => {
                    const existing = root.reactions.find((r) => r.emoji === emoji);
                    void toggleReaction(channelId, id, emoji, Boolean(existing?.reacted_by_me));
                  }}
                />
              </div>
            )}

            {replies.length === 0 ? (
              <p className="py-4 text-center text-xs text-[var(--vekko-text-muted)]">
                No replies yet. Start the thread below.
              </p>
            ) : (
              replies.map((msg) => (
                <MessageCard
                  key={msg.id}
                  id={msg.id}
                  communityId={msg.community_id}
                  authorId={msg.author_id}
                  authorAvatarKey={msg.author_avatar_key}
                  authorName={msg.author_display_name}
                  timestamp={formatThreadTime(msg.created_at)}
                  embedsAllowed={msg.embeds_allowed}
                  content={msg.content}
                  edited={msg.edited_at != null}
                  compact={compactMode}
                  canEdit={msg.author_id === user.id}
                  canDelete={msg.author_id === user.id}
                  attachments={msg.attachments ?? []}
                  reactions={msg.reactions.map((r) => ({
                    emoji: r.emoji,
                    count: r.count,
                    reactedByMe: r.reacted_by_me,
                  }))}
                  onToggleReaction={(id, emoji) => {
                    const existing = msg.reactions.find((r) => r.emoji === emoji);
                    void toggleReaction(channelId, id, emoji, Boolean(existing?.reacted_by_me));
                  }}
                  onEdit={(id, next) => void editMessage(channelId, id, next)}
                  onDelete={(id) => void deleteMessage(channelId, id)}
                />
              ))
            )}
          </>
        )}
      </div>

      <div className="relative border-t border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] p-2.5">
        {pickerOpen && (
          <div className="absolute bottom-14 right-2 z-40">
            <EmojiGifPicker
              mode="composer"
              communityId={root?.community_id}
              onSelectEmoji={(em) => setDraft((prev) => `${prev}${em}`)}
              onSelectGifUrl={(url) => {
                void sendThreadReply(channelId, activeThreadRootId, url);
                playMessageSendSound();
              }}
              onClose={() => setPickerOpen(false)}
            />
          </div>
        )}
        <div className="flex items-end gap-1.5 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-2.5 py-1.5">
          <textarea
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Reply in thread..."
            className="max-h-28 flex-1 resize-none bg-transparent text-xs text-[var(--vekko-text-primary)] outline-none placeholder:text-[var(--vekko-text-muted)]"
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-label="Insert emoji in thread"
            onClick={() => setPickerOpen((o) => !o)}
          >
            <Smile className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant={draft.trim() ? "primary" : "ghost"}
            disabled={!draft.trim()}
            aria-label="Send thread reply"
            onClick={handleSend}
          >
            <SendHorizontal className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </aside>
  );
}

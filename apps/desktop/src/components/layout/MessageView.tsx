import { VekkoLogo } from "../VekkoLogo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  AlertCircle,
  Clock,
  FileText,
  Hash,
  HelpCircle,
  Paperclip,
  RefreshCw,
  SendHorizontal,
  Smile,
  X,
} from "lucide-react";

import { formatSlowmodeLabel } from "../../lib/communityMedia";
import { formatDayDivider, formatMessageTime, getCalendarDayKey } from "../../lib/dateFormat";
import {
  type AttachmentDto,
  attachmentUpload,
  clipboardReadFiles,
  hasPermission,
  isTauriRuntime,
  VEKKO_PERMISSIONS,
} from "../../lib/ipc";
import { playMessageSendSound } from "../../lib/sounds";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useMessageStore } from "../../stores/messageStore";
import { useThemeStore } from "../../stores/themeStore";
import { useUiStore } from "../../stores/uiStore";
import {
  Button,
  EmojiGifPicker,
  EmptyState,
  ErrorState,
  FormattingGuidePopover,
  LoadingState,
  MessageCard,
} from "../ui";
import { ThreadPanel } from "./ThreadPanel";

export interface MessageViewProps {
  channelId: string;
  channelLabel: string;
}

export function MessageView({ channelId, channelLabel }: MessageViewProps) {
  const { user } = useAuthStore();
  const isLive = user != null;

  const {
    messagesByChannel: previewMessagesByChannel,
    sendPreviewMessage,
    toggleReaction: togglePreviewReaction,
    viewMode,
    setViewMode,
  } = useUiStore();
  const compactMode = useThemeStore((s) => s.density === "compact");

  const {
    messagesByChannel: liveMessagesByChannel,
    hasMoreByChannel,
    outboxByChannel,
    typingByChannel,
    highlightedMessageId,
    highlightOrigin,
    gatewayStatus,
    offlineChannel,
    gatewayDetail,
    loadingChannelId,
    historyFailure,
    loadMessages,
    loadOlderMessages,
    loadPins,
    pinMessage,
    unpinMessage,
    openThread,
    sendMessage,
    retryOutbox,
    discardOutbox,
    editMessage,
    deleteMessage,
    toggleReaction: toggleLiveReaction,
    sendTyping,
    pruneExpiredTyping,
    setHighlightedMessageId,
  } = useMessageStore();
  const { detailsById } = useCommunityStore();
  const { activeScope } = useUiStore();
  const activeSlowmodeLabel = formatSlowmodeLabel(
    isLive
      ? detailsById[activeScope]?.channels.find((c) => c.id === channelId)?.slowmode_seconds
      : undefined,
  );

  const [draft, setDraft] = useState("");
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<AttachmentDto[]>([]);
  const [pendingPreviews, setPendingPreviews] = useState<Record<string, string>>({});
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [formatGuideOpen, setFormatGuideOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const lastTypingSentRef = useRef<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef<number>(0);

  const activeCommunityId = activeScope !== "home" ? activeScope : null;
  const memberAvatarByUserId = useMemo(() => {
    const map: Record<string, string> = {};
    if (user?.avatar_key) {
      map[user.id] = user.avatar_key;
    }
    const members = activeCommunityId ? (detailsById[activeCommunityId]?.members ?? []) : [];
    for (const m of members) {
      if (m.avatar_key) {
        map[m.user_id] = m.avatar_key;
      }
    }
    return map;
  }, [activeCommunityId, detailsById, user]);
  const myPerms = activeCommunityId
    ? (detailsById[activeCommunityId]?.community.my_permissions ?? 0)
    : 0;
  const canPinMessages =
    activeCommunityId == null || hasPermission(myPerms, VEKKO_PERMISSIONS.MANAGE_MESSAGES);

  useEffect(() => {
    if (!isLive || !channelId) return;
    void loadMessages(channelId);
    void loadPins(channelId).catch(() => {});
  }, [isLive, channelId, loadMessages, loadPins]);

  useEffect(() => {
    if (!isLive) return;
    const timer = window.setInterval(() => pruneExpiredTyping(), 1500);
    return () => window.clearInterval(timer);
  }, [isLive, pruneExpiredTyping]);

  const previewMessages = previewMessagesByChannel[channelId] ?? [];
  const liveMessages = useMemo(
    () => liveMessagesByChannel[channelId] ?? [],
    [liveMessagesByChannel, channelId],
  );
  const outboxItems = outboxByChannel[channelId] ?? [];
  const typingUsers = typingByChannel[channelId] ?? [];
  const hasMore = Boolean(hasMoreByChannel[channelId]);
  const isLoading = isLive && loadingChannelId === channelId;
  const useVirtualizedList = isLive && liveMessages.length > 40;

  const virtualizer = useVirtualizer({
    count: useVirtualizedList ? liveMessages.length : 0,
    getScrollElement: () => scrollContainerRef.current,
    estimateSize: () => (compactMode ? 52 : 76),
    overscan: 8,
  });

  useEffect(() => {
    const count = isLive ? liveMessages.length : previewMessages.length;
    const prev = prevMsgCountRef.current;
    prevMsgCountRef.current = count;
    const el = scrollContainerRef.current;
    if (!el || count <= prev) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 140 || prev === 0) {
      el.scrollTop = el.scrollHeight;
    }
  }, [isLive, liveMessages.length, previewMessages.length, channelId]);

  useEffect(() => {
    if (!highlightedMessageId) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const idx = liveMessages.findIndex((m) => m.id === highlightedMessageId);
    if (isLive && idx < 0) {
      // Wait for channel history fetch to populate liveMessages before scrolling/clearing.
      return;
    }

    if (useVirtualizedList && idx >= 0) {
      virtualizer.scrollToIndex(idx, { align: "center" });
    }
    const raf = window.requestAnimationFrame(() => {
      const target = container.querySelector<HTMLElement>(
        `[data-message-id="${highlightedMessageId}"]`,
      );
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
    const timer = window.setTimeout(() => setHighlightedMessageId(null), 4500);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [
    highlightedMessageId,
    channelId,
    isLive,
    liveMessages,
    useVirtualizedList,
    virtualizer,
    setHighlightedMessageId,
  ]);

  const replyPreview = isLive
    ? liveMessages.find((m) => m.id === replyToId)
    : previewMessages.find((m) => m.id === replyToId);

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (isLive && value.trim()) {
      const now = Date.now();
      if (now - lastTypingSentRef.current > 2500) {
        lastTypingSentRef.current = now;
        void sendTyping(channelId);
      }
    }
  };

  const handleFilesSelected = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files || files.length === 0 || !isLive) return;
      setActionError(null);
      setUploadingAttachment(true);
      try {
        for (const file of Array.from(files)) {
          const buf = await file.arrayBuffer();
          const uploaded = await attachmentUpload(
            channelId,
            file.name || `pasted-${Date.now()}.bin`,
            new Uint8Array(buf),
            file.type || undefined,
          );
          if (file.type.startsWith("image/")) {
            const previewUrl = URL.createObjectURL(file);
            setPendingPreviews((prev) => ({ ...prev, [uploaded.id]: previewUrl }));
          }
          setPendingAttachments((prev) => [...prev, uploaded]);
        }
      } catch (err) {
        setActionError(String(err));
      } finally {
        setUploadingAttachment(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    },
    [channelId, isLive],
  );

  const handlePasteClipboard = useCallback(
    (clipboardData: DataTransfer | null, preventDefault: () => void) => {
      if (!isLive) return;
      const seen = new Set<string>();
      const collected: File[] = [];

      if (clipboardData) {
        for (const file of Array.from(clipboardData.files ?? [])) {
          const key = `${file.name}:${file.size}:${file.type}`;
          if (!seen.has(key)) {
            seen.add(key);
            collected.push(file);
          }
        }
        for (const item of Array.from(clipboardData.items ?? [])) {
          if (item.kind === "file") {
            const f = item.getAsFile();
            if (f) {
              const key = `${f.name}:${f.size}:${f.type}`;
              if (!seen.has(key)) {
                seen.add(key);
                collected.push(f);
              }
            }
          }
        }
      }

      if (collected.length > 0) {
        preventDefault();
        void handleFilesSelected(collected);
        return;
      }

      const plainText = clipboardData?.getData("text/plain") ?? "";
      if (!plainText && isTauriRuntime()) {
        void clipboardReadFiles().then((dtos) => {
          if (dtos.length === 0) return;
          const explorerFiles = dtos.map(
            (dto) => new File([new Uint8Array(dto.bytes)], dto.name, { type: dto.mime_type }),
          );
          void handleFilesSelected(explorerFiles);
        });
      }
    },
    [isLive, handleFilesSelected],
  );

  useEffect(() => {
    if (!isLive) return;
    const onWindowPaste = (e: ClipboardEvent) => {
      const active = document.activeElement;
      if (active === composerRef.current) return;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) {
        return;
      }
      if (useUiStore.getState().settingsOpen || useUiStore.getState().quickSwitcherOpen) {
        return;
      }
      handlePasteClipboard(e.clipboardData, () => e.preventDefault());
    };
    window.addEventListener("paste", onWindowPaste);
    return () => window.removeEventListener("paste", onWindowPaste);
  }, [isLive, handlePasteClipboard]);

  const handleSend = () => {
    const trimmed = draft.trim();
    if (!trimmed && pendingAttachments.length === 0) return;
    setActionError(null);
    if (isLive) {
      setDraft("");
      const targetReply = replyToId;
      const attIds = pendingAttachments.map((a) => a.id);
      setReplyToId(null);
      setPendingAttachments([]);
      Object.values(pendingPreviews).forEach((url) => URL.revokeObjectURL(url));
      setPendingPreviews({});
      void sendMessage(channelId, trimmed, targetReply, attIds);
      playMessageSendSound();
    } else {
      sendPreviewMessage(channelId, trimmed);
      playMessageSendSound();
      setDraft("");
      setReplyToId(null);
    }
  };

  const handleCopy = (content: string) => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(content);
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 1800);
    }
  };

  if (!isLive && viewMode === "loading") {
    return <LoadingState label={`Loading ${channelLabel} history...`} />;
  }

  if (!isLive && viewMode === "error") {
    return (
      <ErrorState
        title="Connection Interrupted"
        message="Unable to reach the Vekko server for this channel."
        onRetry={() => setViewMode("normal")}
      />
    );
  }

  const renderDayDivider = (iso: string) => (
    <div className="my-3 flex items-center gap-3 px-2 select-none" aria-hidden="true">
      <div className="h-px flex-1 bg-[var(--vekko-border-subtle)]" />
      <span className="text-[11px] font-medium text-[var(--vekko-text-muted)]">
        {formatDayDivider(iso)}
      </span>
      <div className="h-px flex-1 bg-[var(--vekko-border-subtle)]" />
    </div>
  );

  const renderLiveMessage = (msg: (typeof liveMessages)[number]) => (
    <MessageCard
      id={msg.id}
      communityId={msg.community_id}
      authorId={msg.author_id}
      authorAvatarKey={msg.author_avatar_key ?? memberAvatarByUserId[msg.author_id]}
      authorName={msg.author_display_name}
      timestamp={formatMessageTime(msg.created_at)}
      embedsAllowed={msg.embeds_allowed}
      content={msg.content}
      edited={msg.edited_at != null}
      pinned={msg.pinned_at != null}
      highlighted={highlightedMessageId === msg.id}
      highlightOrigin={highlightedMessageId === msg.id ? highlightOrigin : null}
      threadReplyCount={msg.thread_reply_count ?? 0}
      compact={compactMode}
      canEdit={user != null && msg.author_id === user.id}
      canDelete={user != null && msg.author_id === user.id}
      canPin={canPinMessages}
      replyTo={
        msg.reply_preview
          ? {
              authorName: msg.reply_preview.author_display_name,
              snippet: msg.reply_preview.content_preview,
            }
          : undefined
      }
      reactions={msg.reactions.map((r) => ({
        emoji: r.emoji,
        count: r.count,
        reactedByMe: r.reacted_by_me,
      }))}
      attachments={msg.attachments ?? []}
      onToggleReaction={(id, emoji) => {
        const existing = msg.reactions.find((r) => r.emoji === emoji);
        void toggleLiveReaction(channelId, id, emoji, Boolean(existing?.reacted_by_me)).catch(
          (err) => setActionError(String(err)),
        );
      }}
      onReply={(id) => setReplyToId(id)}
      onOpenThread={(id) => void openThread(channelId, id)}
      onTogglePin={(id, isPinned) => {
        const action = isPinned ? unpinMessage(channelId, id) : pinMessage(channelId, id);
        void action.catch((err) => setActionError(String(err)));
      }}
      onEdit={(id, newContent) => {
        void editMessage(channelId, id, newContent).catch((err) => setActionError(String(err)));
      }}
      onDelete={(id) => {
        void deleteMessage(channelId, id).catch((err) => setActionError(String(err)));
      }}
      onCopy={handleCopy}
    />
  );

  return (
    <div key={channelId} className="vekko-animate-view flex flex-1 min-h-0 min-w-0">
      <div className="flex flex-1 flex-col min-w-0">
        <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 py-4">
          {!isLive ? (
            <div className="vekko-preview mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--vekko-border-strong)] p-4">
              <VekkoLogo variant="mark" className="h-11 w-11 text-[var(--vekko-ink)]" />
              <div className="mr-auto">
                <h2 className="font-semibold">Offline preview</h2>
                <p className="text-sm text-[var(--vekko-text-secondary)]">
                  Try a message or reaction here. Only you can see it.
                </p>
              </div>
              <Button onClick={() => useAuthStore.setState({ previewBypass: false })}>
                Back to setup
              </Button>
            </div>
          ) : (
            (gatewayStatus === "disconnected" || gatewayStatus === "reconnecting") && (
              <div className="mb-4 flex items-center justify-between gap-2 rounded-[var(--vekko-radius-md)] border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300">
                <span>
                  Gateway {gatewayStatus}. Messages will queue until reconnected.
                  {gatewayDetail ? ` (${gatewayDetail})` : ""}
                </span>
              </div>
            )
          )}

          {isLive && historyFailure?.channelId === channelId && (
            <div
              role="alert"
              className="rounded-lg bg-[var(--vekko-bg-elevated)] px-3 py-2 text-sm"
            >
              {historyFailure.denied
                ? "Your role needs Read Message History to see earlier messages. Ask a community admin for access."
                : "Could not load message history."}
              <Button variant="ghost" size="sm" onClick={() => void loadMessages(channelId)}>
                Retry
              </Button>
            </div>
          )}
          {isLive && offlineChannel === channelId && (
            <p role="status">Offline · Showing cached messages</p>
          )}
          {isLive && hasMore && (
            <div className="mb-3 flex justify-center">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void loadOlderMessages(channelId)}
              >
                Load older messages
              </Button>
            </div>
          )}

          {isLoading && liveMessages.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--vekko-text-muted)]">
              Loading messages...
            </div>
          ) : isLive ? (
            liveMessages.length === 0 && outboxItems.length === 0 ? (
              historyFailure?.channelId === channelId ? null : (
                <EmptyState
                  icon={<Hash className="h-6 w-6" />}
                  title={`Welcome to ${channelLabel}`}
                  description="This is the start of the channel. Send the first message below."
                />
              )
            ) : (
              <div className="space-y-0.5">
                {useVirtualizedList ? (
                  <div
                    style={{
                      height: `${virtualizer.getTotalSize()}px`,
                      width: "100%",
                      position: "relative",
                    }}
                  >
                    {virtualizer.getVirtualItems().map((virtualItem) => {
                      const msg = liveMessages[virtualItem.index];
                      const prev =
                        virtualItem.index > 0 ? liveMessages[virtualItem.index - 1] : null;
                      const showDivider =
                        !prev ||
                        getCalendarDayKey(prev.created_at) !== getCalendarDayKey(msg.created_at);
                      return (
                        <div
                          key={msg.id}
                          data-index={virtualItem.index}
                          ref={virtualizer.measureElement}
                          style={{
                            position: "absolute",
                            top: 0,
                            left: 0,
                            width: "100%",
                            transform: `translateY(${virtualItem.start}px)`,
                          }}
                        >
                          {showDivider && renderDayDivider(msg.created_at)}
                          {renderLiveMessage(msg)}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  liveMessages.map((msg, idx) => {
                    const prev = idx > 0 ? liveMessages[idx - 1] : null;
                    const showDivider =
                      !prev ||
                      getCalendarDayKey(prev.created_at) !== getCalendarDayKey(msg.created_at);
                    return (
                      <div key={msg.id} className="vekko-animate-msg">
                        {showDivider && renderDayDivider(msg.created_at)}
                        {renderLiveMessage(msg)}
                      </div>
                    );
                  })
                )}

                {outboxItems.map((item) => (
                  <div
                    key={item.client_nonce}
                    className="flex items-center justify-between gap-2 rounded-[var(--vekko-radius-sm)] border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-medium text-amber-300">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>
                          {item.status === "failed" ? "Failed to send" : "Pending delivery"}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-[var(--vekko-text-primary)]">
                        {item.content}
                      </p>
                      {item.last_error && (
                        <p className="text-[11px] text-rose-300">{item.last_error}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button size="sm" variant="secondary" onClick={() => void retryOutbox(item)}>
                        <RefreshCw className="h-3 w-3 mr-1" />
                        Retry
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void discardOutbox(channelId, item.client_nonce)}
                      >
                        Discard
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : !isLive && (viewMode === "empty" || previewMessages.length === 0) ? (
            <EmptyState
              icon={<Hash className="h-6 w-6" />}
              title={`Welcome to ${channelLabel}`}
              description="This is the start of the channel preview. Send a message below to test the composer."
            />
          ) : (
            <div className="space-y-0.5">
              {previewMessages.map((msg) => (
                <MessageCard
                  key={msg.id}
                  id={msg.id}
                  authorName={msg.authorName}
                  authorRole={msg.authorRole}
                  authorColor={msg.authorColor}
                  timestamp={msg.timestamp}
                  content={msg.content}
                  edited={msg.edited}
                  replyTo={msg.replyTo}
                  reactions={msg.reactions}
                  compact={compactMode}
                  onToggleReaction={(id, emoji) => togglePreviewReaction(channelId, id, emoji)}
                  onReply={(id) => setReplyToId(id)}
                  onCopy={handleCopy}
                />
              ))}
            </div>
          )}
        </div>

        {/* Composer */}
        <div className="relative border-t border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-4 py-3">
          {actionError && (
            <div className="mb-1.5 flex items-center justify-between text-xs text-rose-400">
              <span>{actionError}</span>
              <button
                type="button"
                onClick={() => setActionError(null)}
                className="ml-2 text-[var(--vekko-text-muted)] hover:text-[var(--vekko-text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {copiedNotice && (
            <div className="mb-1.5 text-[11px] text-emerald-400">Copied message text</div>
          )}
          {isLive && typingUsers.length > 0 && (
            <div className="mb-1.5 flex items-center gap-2 text-[11px] text-[var(--vekko-text-muted)]">
              <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                <span className="vekko-typing-dot" />
                <span className="vekko-typing-dot" />
                <span className="vekko-typing-dot" />
              </span>
              <span>
                <strong className="font-medium text-[var(--vekko-text-secondary)]">
                  {typingUsers.map((t) => t.display_name).join(", ")}
                </strong>{" "}
                {typingUsers.length === 1 ? "is" : "are"} typing...
              </span>
            </div>
          )}

          {replyPreview && (
            <div className="mb-2 flex items-center justify-between rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-3 py-1.5 text-xs">
              <span className="truncate text-[var(--vekko-text-secondary)]">
                Replying to{" "}
                <strong className="text-[var(--vekko-text-primary)]">
                  {"author_display_name" in replyPreview
                    ? replyPreview.author_display_name
                    : replyPreview.authorName}
                </strong>
                : {replyPreview.content}
              </span>
              <button
                type="button"
                aria-label="Cancel reply"
                onClick={() => setReplyToId(null)}
                className="ml-2 text-[var(--vekko-text-muted)] hover:text-[var(--vekko-text-primary)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {pendingAttachments.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2">
              {pendingAttachments.map((att) => (
                <div
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-2.5 py-1 text-xs"
                >
                  {pendingPreviews[att.id] ? (
                    <img
                      src={pendingPreviews[att.id]}
                      alt={att.original_name}
                      className="h-7 w-7 rounded object-cover"
                    />
                  ) : (
                    <FileText className="h-3.5 w-3.5 text-[var(--vekko-accent)]" />
                  )}
                  <span className="max-w-[160px] truncate">{att.original_name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${att.original_name}`}
                    onClick={() => {
                      setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id));
                      if (pendingPreviews[att.id]) {
                        URL.revokeObjectURL(pendingPreviews[att.id]);
                        setPendingPreviews((prev) => {
                          const next = { ...prev };
                          delete next[att.id];
                          return next;
                        });
                      }
                    }}
                    className="text-[var(--vekko-text-muted)] hover:text-[var(--vekko-text-primary)] cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {formatGuideOpen && (
            <div className="absolute bottom-16 right-4 z-40">
              <FormattingGuidePopover
                onInsert={(snippet) => {
                  setDraft((prev) => (prev ? `${prev} ${snippet}` : snippet));
                  composerRef.current?.focus();
                }}
                onClose={() => setFormatGuideOpen(false)}
              />
            </div>
          )}

          {emojiPickerOpen && (
            <div className="absolute bottom-16 right-4 z-40">
              <EmojiGifPicker
                mode="composer"
                communityId={activeCommunityId}
                onSelectEmoji={(em) => {
                  setDraft((prev) => `${prev}${em}`);
                  composerRef.current?.focus();
                }}
                onSelectGifUrl={(url) => {
                  if (isLive) {
                    void sendMessage(channelId, url);
                  } else {
                    sendPreviewMessage(channelId, url);
                  }
                  playMessageSendSound();
                }}
                onUploadGifFile={
                  isLive
                    ? (file) => {
                        void handleFilesSelected([file]);
                      }
                    : undefined
                }
                onClose={() => setEmojiPickerOpen(false)}
              />
            </div>
          )}

          <form
            onDragOver={(e) => {
              if (isLive) e.preventDefault();
            }}
            onDrop={(e) => {
              if (!isLive) return;
              e.preventDefault();
              void handleFilesSelected(e.dataTransfer.files);
            }}
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex items-end gap-1 rounded-2xl border border-[var(--vekko-border-strong)] bg-[var(--vekko-bg-elevated)] px-3 py-2.5 focus-within:ring-2 focus-within:ring-[var(--vekko-accent-subtle)] focus-within:border-[var(--vekko-accent)] transition-colors"
          >
            {isLive && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => void handleFilesSelected(e.target.files)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={uploadingAttachment}
                  aria-label="Attach file"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Paperclip className="h-4 w-4" />
                </Button>
              </>
            )}
            <textarea
              ref={composerRef}
              rows={1}
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              onPaste={(e) => handlePasteClipboard(e.clipboardData, () => e.preventDefault())}
              placeholder={
                uploadingAttachment ? "Uploading attachment..." : `Message ${channelLabel}`
              }
              aria-label={`Message ${channelLabel}`}
              className="[field-sizing:content] min-h-8 max-h-36 min-w-0 flex-1 resize-none bg-transparent py-1 text-[0.9375rem] leading-6 text-[var(--vekko-text-primary)] placeholder:text-[var(--vekko-text-muted)] outline-none"
            />
            {activeSlowmodeLabel && (
              <span
                title={`Slowmode enabled: ${activeSlowmodeLabel} between messages`}
                className="inline-flex shrink-0 items-center gap-1 self-center rounded bg-[var(--vekko-bg-canvas)] px-1.5 py-0.5 text-[11px] text-[var(--vekko-text-muted)]"
              >
                <Clock className="h-3 w-3" />
                <span>{activeSlowmodeLabel}</span>
              </span>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label="Chat formatting guide"
              aria-expanded={formatGuideOpen}
              title="Formatting guide"
              className="vekko-icon-pop-hover"
              onClick={() => {
                setEmojiPickerOpen(false);
                setFormatGuideOpen((o) => !o);
              }}
            >
              <HelpCircle className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-label="Open emoji and GIF picker"
              aria-expanded={emojiPickerOpen}
              title="Emoji and GIFs"
              className="vekko-icon-pop-hover"
              onClick={() => {
                setFormatGuideOpen(false);
                setEmojiPickerOpen((o) => !o);
              }}
            >
              <Smile className="h-4 w-4" />
            </Button>
            <Button
              type="submit"
              size="sm"
              variant={draft.trim() || pendingAttachments.length > 0 ? "primary" : "ghost"}
              disabled={!draft.trim() && pendingAttachments.length === 0}
              aria-label="Send message"
              title="Enter to send · Shift+Enter for a new line"
              className="rounded-xl h-8"
            >
              <SendHorizontal className="h-4 w-4" />
            </Button>
          </form>
        </div>
      </div>
      {isLive && <ThreadPanel channelId={channelId} />}
    </div>
  );
}

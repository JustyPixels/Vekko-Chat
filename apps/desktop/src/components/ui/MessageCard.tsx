import { useEffect, useState } from "react";
import {
  Copy,
  Download,
  FileAudio,
  FileText,
  FileVideo,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Play,
  Reply,
  SmilePlus,
  Trash2,
} from "lucide-react";

import { cn } from "../../lib/cn";
import {
  attachmentDownload,
  attachmentFetchMediaBytes,
  type AttachmentDto,
  isTauriRuntime,
} from "../../lib/ipc";
import { Avatar } from "./Avatar";
import { Button } from "./Button";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator } from "./ContextMenu";
import { EmojiGifPicker } from "./EmojiGifPicker";
import { ImageLightbox } from "./ImageLightbox";
import { GifPreview } from "./LinkEmbedCard";
import { VekkoAudioPlayer, VekkoVideoPlayer } from "./MediaPlayers";
import { RichMessageContent } from "./RichMessageContent";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function AttachmentItem({ att }: { att: AttachmentDto }) {
  const [mediaUrl, setMediaUrl] = useState<string | null>(null);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [dlError, setDlError] = useState<string | null>(null);

  const isAudio = att.mime_type.startsWith("audio/");
  const isVideo = att.mime_type.startsWith("video/");
  const isPlayable = att.is_inline_image || isAudio || isVideo;
  const shouldAutoLoad =
    att.is_inline_image ||
    (isAudio && att.size_bytes <= 8 * 1024 * 1024) ||
    (isVideo && att.size_bytes <= 10 * 1024 * 1024);

  const loadInlineMedia = async (signal: { cancelled: boolean }) => {
    if (!isTauriRuntime()) return;
    setLoadingMedia(true);
    setMediaError(null);
    try {
      const bytes = await attachmentFetchMediaBytes(att.id);
      if (signal.cancelled) return;
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const url = URL.createObjectURL(new Blob([copy.buffer], { type: att.mime_type }));
      setMediaUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err) {
      if (!signal.cancelled) {
        setMediaError(String(err));
      }
    } finally {
      if (!signal.cancelled) setLoadingMedia(false);
    }
  };

  useEffect(() => {
    if (!shouldAutoLoad || !isTauriRuntime()) return;
    const signal = { cancelled: false };
    void loadInlineMedia(signal);
    return () => {
      signal.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [att.id, shouldAutoLoad]);

  useEffect(() => {
    return () => {
      if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    };
  }, [mediaUrl]);

  const handleDownload = () => {
    if (!isTauriRuntime() || downloading) return;
    setDownloading(true);
    setDlError(null);
    void attachmentDownload(att.id)
      .then((dest) => setSavedPath(dest))
      .catch((err) => setDlError(String(err)))
      .finally(() => setDownloading(false));
  };

  const MediaIcon = isAudio ? FileAudio : isVideo ? FileVideo : FileText;

  return (
    <div className="mt-2 max-w-md rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-2.5">
      {att.is_inline_image && mediaUrl && (
        <>
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            className="mb-2 block overflow-hidden rounded-[var(--vekko-radius-sm)] cursor-zoom-in"
          >
            {att.mime_type === "image/gif" ? (
              <GifPreview key={mediaUrl} url={mediaUrl} alt={att.original_name} />
            ) : (
              <img
                src={mediaUrl}
                alt={att.original_name}
                className="max-h-64 w-auto rounded-[var(--vekko-radius-sm)] object-contain"
              />
            )}
          </button>
          <ImageLightbox
            open={lightboxOpen}
            src={mediaUrl}
            alt={att.original_name}
            onClose={() => setLightboxOpen(false)}
            onDownload={handleDownload}
          />
        </>
      )}

      {isAudio && mediaUrl && (
        <VekkoAudioPlayer src={mediaUrl} label={`Play ${att.original_name}`} />
      )}

      {isVideo && mediaUrl && (
        <VekkoVideoPlayer src={mediaUrl} label={`Watch ${att.original_name}`} />
      )}

      {isPlayable && !mediaUrl && !shouldAutoLoad && isTauriRuntime() && (
        <div className="mb-2 flex items-center justify-between rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2.5 py-2">
          <span className="text-[11px] text-[var(--vekko-text-secondary)]">
            {isVideo ? "Video ready to stream in Vekko" : "Audio ready to play in Vekko"}
          </span>
          <Button
            size="sm"
            variant="primary"
            disabled={loadingMedia}
            onClick={() => void loadInlineMedia({ cancelled: false })}
          >
            <Play className="h-3 w-3" />
            <span>{loadingMedia ? "Loading..." : isVideo ? "Watch" : "Play"}</span>
          </Button>
        </div>
      )}

      {mediaError && <p className="mb-1.5 text-[11px] text-rose-400">{mediaError}</p>}

      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <MediaIcon className="h-4 w-4 shrink-0 text-[var(--vekko-ink)]" />
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-[var(--vekko-text-primary)]">
              {att.original_name}
            </p>
            <p className="text-[11px] text-[var(--vekko-text-muted)]">
              {formatFileSize(att.size_bytes)} · {att.mime_type}
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="secondary"
          disabled={downloading}
          onClick={handleDownload}
          aria-label={`Download ${att.original_name}`}
        >
          <Download className="h-3.5 w-3.5" />
          <span>{downloading ? "Saving..." : "Download"}</span>
        </Button>
      </div>
      {savedPath && (
        <p className="mt-1 truncate text-[11px] text-emerald-400">Saved to {savedPath}</p>
      )}
      {dlError && <p className="mt-1 text-[11px] text-rose-400">{dlError}</p>}
    </div>
  );
}

export interface MessageReaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

export interface MessageCardProps {
  id: string;
  communityId?: string | null;
  authorId?: string;
  authorAvatarKey?: string;
  authorName: string;
  authorRole?: string;
  authorColor?: string;
  timestamp: string;
  embedsAllowed?: boolean;
  content: string;
  edited?: boolean;
  pinned?: boolean;
  highlighted?: boolean;
  highlightOrigin?: "notification" | "search" | null;
  threadReplyCount?: number;
  replyTo?: { authorName: string; snippet: string };
  reactions?: MessageReaction[];
  attachments?: AttachmentDto[];
  compact?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canPin?: boolean;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  onReply?: (messageId: string) => void;
  onOpenThread?: (messageId: string) => void;
  onTogglePin?: (messageId: string, pinned: boolean) => void;
  onEdit?: (messageId: string, content: string) => void;
  onDelete?: (messageId: string) => void;
  onCopy?: (content: string) => void;
}

export function MessageCard({
  id,
  communityId,
  authorId,
  authorAvatarKey,
  authorName,
  authorRole,
  authorColor,
  timestamp,
  embedsAllowed,
  content,
  edited = false,
  pinned = false,
  highlighted = false,
  highlightOrigin = null,
  threadReplyCount = 0,
  replyTo,
  reactions = [],
  attachments = [],
  compact = false,
  canEdit = false,
  canDelete = false,
  canPin = false,
  onToggleReaction,
  onReply,
  onOpenThread,
  onTogglePin,
  onEdit,
  onDelete,
  onCopy,
}: MessageCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(content);
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);

  const commitEdit = () => {
    const trimmed = draft.trim();
    if (trimmed && trimmed !== content) {
      onEdit?.(id, trimmed);
    }
    setEditing(false);
  };

  const card = (
    <article
      data-message-id={id}
      className={cn(
        "group relative flex gap-3 rounded-[var(--vekko-radius-sm)] px-3 hover:bg-[var(--vekko-bg-hover)] transition-all duration-300",
        compact ? "py-1.5" : "py-2.5",
        highlighted &&
          "bg-[var(--vekko-accent)]/15 ring-2 ring-[var(--vekko-accent)]/75 shadow-[0_0_24px_-8px_var(--vekko-accent)] before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-1 before:rounded-full before:bg-[var(--vekko-accent)]",
      )}
    >
      {highlighted && (
        <span className="pointer-events-none absolute right-3 -top-2.5 z-10 rounded-full border border-[var(--vekko-accent)]/60 bg-[var(--vekko-bg-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--vekko-ink)] shadow-sm">
          {highlightOrigin === "notification" ? "From notification" : "Highlighted"}
        </span>
      )}
      <div className="pt-0.5">
        <Avatar
          name={authorName}
          userId={authorId}
          avatarKey={authorAvatarKey}
          color={authorColor}
          size={compact ? "sm" : "md"}
        />
      </div>

      <div className="min-w-0 flex-1">
        {replyTo && (
          <div className="mb-1 flex items-center gap-1.5 text-xs text-[var(--vekko-text-muted)]">
            <Reply className="h-3 w-3 shrink-0" />
            <span className="font-medium text-[var(--vekko-text-secondary)]">
              {replyTo.authorName}
            </span>
            <span className="truncate">{replyTo.snippet}</span>
          </div>
        )}

        <div className="flex flex-wrap items-baseline gap-2">
          <span
            className="text-sm font-semibold"
            style={authorColor ? { color: authorColor } : undefined}
          >
            {authorName}
          </span>
          {authorRole && (
            <span className="rounded bg-[var(--vekko-accent-subtle)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--vekko-ink)]">
              {authorRole}
            </span>
          )}
          <time className="text-xs text-[var(--vekko-text-muted)]">{timestamp}</time>
          {pinned && (
            <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
              <Pin className="h-2.5 w-2.5" />
              Pinned
            </span>
          )}
        </div>

        {editing ? (
          <div className="mt-1 space-y-1">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitEdit();
                } else if (e.key === "Escape") {
                  setDraft(content);
                  setEditing(false);
                }
              }}
              autoFocus
              className="w-full rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-accent)] bg-[var(--vekko-bg-canvas)] px-2.5 py-1 text-sm text-[var(--vekko-text-primary)] outline-none"
            />
            <p className="text-[11px] text-[var(--vekko-text-muted)]">
              Press Enter to save, Escape to cancel
            </p>
          </div>
        ) : (
          <>
            <RichMessageContent
              embedsAllowed={embedsAllowed}
              content={content}
              edited={edited}
              communityId={communityId}
            />
          </>
        )}

        {attachments.length > 0 && (
          <div className="space-y-1.5">
            {attachments.map((att) => (
              <AttachmentItem key={att.id} att={att} />
            ))}
          </div>
        )}

        {reactions.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                onClick={() => onToggleReaction?.(id, reaction.emoji)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-colors cursor-pointer",
                  reaction.reactedByMe
                    ? "border-[var(--vekko-accent)] bg-[var(--vekko-accent-subtle)] text-[var(--vekko-ink)] font-medium"
                    : "border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] text-[var(--vekko-text-secondary)] hover:border-[var(--vekko-border-strong)]",
                )}
              >
                <span>{reaction.emoji}</span>
                <span className="font-mono text-[11px] tabular-nums">{reaction.count}</span>
              </button>
            ))}
          </div>
        )}
        {threadReplyCount > 0 && onOpenThread && (
          <div className="mt-1.5">
            <button
              type="button"
              onClick={() => onOpenThread(id)}
              className="inline-flex items-center gap-1.5 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--vekko-ink)] hover:border-[var(--vekko-accent)] transition-colors cursor-pointer"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>
                {threadReplyCount} {threadReplyCount === 1 ? "reply" : "replies"}
              </span>
            </button>
          </div>
        )}
      </div>

      <div className="relative opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 self-start rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-0.5 shadow-sm">
        <Button
          variant="icon"
          aria-label="Add thumbs up reaction"
          onClick={() => onToggleReaction?.(id, "👍")}
        >
          <span className="text-xs leading-none">👍</span>
        </Button>
        <Button
          variant="icon"
          aria-label="Add emoji reaction"
          onClick={() => setReactionPickerOpen((open) => !open)}
        >
          <SmilePlus className="h-3.5 w-3.5" />
        </Button>
        <Button variant="icon" aria-label="Reply to message" onClick={() => onReply?.(id)}>
          <Reply className="h-3.5 w-3.5" />
        </Button>
        {onOpenThread && (
          <Button variant="icon" aria-label="Open thread" onClick={() => onOpenThread(id)}>
            <MessageSquare className="h-3.5 w-3.5" />
          </Button>
        )}
        {canPin && onTogglePin && (
          <Button
            variant="icon"
            aria-label={pinned ? "Unpin message" : "Pin message"}
            onClick={() => onTogglePin(id, pinned)}
          >
            {pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
          </Button>
        )}
        {canEdit && onEdit && (
          <Button
            variant="icon"
            aria-label="Edit message"
            onClick={() => {
              setDraft(content);
              setEditing(true);
            }}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        )}
        {canDelete && onDelete && (
          <Button variant="icon" aria-label="Delete message" onClick={() => onDelete(id)}>
            <Trash2 className="h-3.5 w-3.5 text-[var(--vekko-danger)]" />
          </Button>
        )}
        <Button variant="icon" aria-label="Copy message" onClick={() => onCopy?.(content)}>
          <Copy className="h-3.5 w-3.5" />
        </Button>
        {reactionPickerOpen && (
          <div className="absolute right-0 top-8 z-40">
            <EmojiGifPicker
              mode="reaction"
              communityId={communityId}
              onSelectEmoji={(emoji) => onToggleReaction?.(id, emoji)}
              onClose={() => setReactionPickerOpen(false)}
            />
          </div>
        )}
      </div>
    </article>
  );

  return (
    <ContextMenu
      items={
        <>
          <ContextMenuItem
            icon={<SmilePlus className="h-3.5 w-3.5" />}
            onSelect={() => onToggleReaction?.(id, "👍")}
          >
            Toggle 👍 Reaction
          </ContextMenuItem>
          <ContextMenuItem icon={<Reply className="h-3.5 w-3.5" />} onSelect={() => onReply?.(id)}>
            Reply
          </ContextMenuItem>
          {onOpenThread && (
            <ContextMenuItem
              icon={<MessageSquare className="h-3.5 w-3.5" />}
              onSelect={() => onOpenThread(id)}
            >
              View Thread
            </ContextMenuItem>
          )}
          {canPin && onTogglePin && (
            <ContextMenuItem
              icon={pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
              onSelect={() => onTogglePin(id, pinned)}
            >
              {pinned ? "Unpin Message" : "Pin Message"}
            </ContextMenuItem>
          )}
          {canEdit && onEdit && (
            <ContextMenuItem
              icon={<Pencil className="h-3.5 w-3.5" />}
              onSelect={() => {
                setDraft(content);
                setEditing(true);
              }}
            >
              Edit Message
            </ContextMenuItem>
          )}
          {canDelete && onDelete && (
            <ContextMenuItem
              destructive
              icon={<Trash2 className="h-3.5 w-3.5" />}
              onSelect={() => onDelete(id)}
            >
              Delete Message
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem
            icon={<Copy className="h-3.5 w-3.5" />}
            onSelect={() => onCopy?.(content)}
          >
            Copy Text
          </ContextMenuItem>
        </>
      }
    >
      {card}
    </ContextMenu>
  );
}

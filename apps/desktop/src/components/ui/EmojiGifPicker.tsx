import { useRef, useState } from "react";
import { ImagePlus, Search, Smile, Sparkles, Star } from "lucide-react";

import { cn } from "../../lib/cn";
import { useEmojiStore } from "../../stores/emojiStore";
import { Button } from "./Button";

const UNICODE_CATEGORIES: { label: string; emojis: string[] }[] = [
  {
    label: "Smileys",
    emojis: [
      "😀",
      "😃",
      "😄",
      "😁",
      "😆",
      "😅",
      "😂",
      "🤣",
      "😊",
      "😇",
      "🙂",
      "😉",
      "😍",
      "🥰",
      "😘",
      "😋",
      "😛",
      "😜",
      "🤪",
      "🤨",
      "🧐",
      "🤓",
      "😎",
      "🥳",
      "😏",
      "😒",
      "😞",
      "😔",
      "😟",
      "😕",
      "🙁",
      "😣",
      "😖",
      "😫",
      "😩",
      "🥺",
      "😢",
      "😭",
      "😤",
      "😠",
      "😡",
      "🤬",
      "🤯",
      "😳",
      "🥵",
      "🥶",
      "😱",
      "😨",
      "😰",
      "🤗",
      "🤔",
      "🤭",
      "🤫",
      "🤥",
      "😶",
      "😐",
      "😑",
      "😬",
      "🙄",
      "😴",
    ],
  },
  {
    label: "Gestures & Hearts",
    emojis: [
      "👍",
      "👎",
      "👌",
      "🤌",
      "🤏",
      "✌️",
      "🤞",
      "🤟",
      "🤘",
      "🤙",
      "👈",
      "👉",
      "👆",
      "👇",
      "☝️",
      "👋",
      "🤚",
      "🖐️",
      "✋",
      "👏",
      "🙌",
      "👐",
      "🤲",
      "🤝",
      "🙏",
      "💪",
      "❤️",
      "🧡",
      "💛",
      "💚",
      "💙",
      "💜",
      "🖤",
      "🤍",
      "💔",
      "❤️‍🔥",
      "💕",
      "💖",
      "💗",
      "💘",
    ],
  },
  {
    label: "Activities & Objects",
    emojis: [
      "🔥",
      "✨",
      "⭐",
      "🌟",
      "💫",
      "⚡",
      "💥",
      "🎉",
      "🎊",
      "🎈",
      "🎁",
      "🏆",
      "🥇",
      "🎮",
      "🕹️",
      "🎧",
      "🎤",
      "🎵",
      "🎶",
      "📸",
      "🎬",
      "💻",
      "⌨️",
      "🖥️",
      "📱",
      "🚀",
      "🛸",
      "🌈",
      "☀️",
      "🌙",
      "☕",
      "🍕",
      "🍔",
      "🍟",
      "🌮",
      "🍿",
      "🍩",
      "🍺",
      "🥂",
      "✅",
      "❌",
      "⚠️",
      "📌",
      "🔒",
      "💡",
    ],
  },
];

const FAVORITE_GIFS_KEY = "vox.favorite_gifs.v1";

function loadFavoriteGifs(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITE_GIFS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export interface EmojiGifPickerProps {
  communityId?: string | null;
  mode: "composer" | "reaction";
  onSelectEmoji: (emoji: string) => void;
  onSelectGifUrl?: (url: string) => void;
  onUploadGifFile?: (file: File) => void;
  onClose?: () => void;
}

export function EmojiGifPicker({
  communityId,
  mode,
  onSelectEmoji,
  onSelectGifUrl,
  onUploadGifFile,
  onClose,
}: EmojiGifPickerProps) {
  const [tab, setTab] = useState<"emoji" | "gif">("emoji");
  const [filter, setFilter] = useState("");
  const [gifUrlInput, setGifUrlInput] = useState("");
  const [gifError, setGifError] = useState<string | null>(null);
  const [favoriteGifs, setFavoriteGifs] = useState<string[]>(() => loadFavoriteGifs());
  const gifFileRef = useRef<HTMLInputElement | null>(null);

  const { emojisByCommunity, imageDataUrlById } = useEmojiStore();
  const communityEmojis = communityId ? (emojisByCommunity[communityId] ?? []) : [];

  const q = filter.trim().toLowerCase();
  const filteredCustom = q
    ? communityEmojis.filter((e) => e.name.toLowerCase().includes(q))
    : communityEmojis;

  const saveGifFavorite = (url: string) => {
    const next = [url, ...favoriteGifs.filter((g) => g !== url)].slice(0, 24);
    setFavoriteGifs(next);
    try {
      localStorage.setItem(FAVORITE_GIFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleInsertGifUrl = () => {
    const trimmed = gifUrlInput.trim();
    if (!trimmed) return;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        setGifError("GIF URL must start with https:// or http://");
        return;
      }
      setGifError(null);
      saveGifFavorite(trimmed);
      onSelectGifUrl?.(trimmed);
      setGifUrlInput("");
      onClose?.();
    } catch {
      setGifError("Enter a valid GIF URL.");
    }
  };

  return (
    <div className="w-80 rounded-[var(--vox-radius-md)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-surface)] p-2.5 shadow-2xl">
      <div className="mb-2 flex items-center gap-1 border-b border-[var(--vox-border-subtle)] pb-2">
        <button
          type="button"
          onClick={() => setTab("emoji")}
          className={cn(
            "inline-flex items-center gap-1 rounded-[var(--vox-radius-sm)] px-2.5 py-1 text-xs font-medium cursor-pointer",
            tab === "emoji"
              ? "bg-[var(--vox-accent-subtle)] text-[var(--vox-accent)]"
              : "text-[var(--vox-text-secondary)] hover:text-[var(--vox-text-primary)]",
          )}
        >
          <Smile className="h-3.5 w-3.5" />
          <span>Emojis</span>
        </button>
        {mode === "composer" && (
          <button
            type="button"
            onClick={() => setTab("gif")}
            className={cn(
              "inline-flex items-center gap-1 rounded-[var(--vox-radius-sm)] px-2.5 py-1 text-xs font-medium cursor-pointer",
              tab === "gif"
                ? "bg-[var(--vox-accent-subtle)] text-[var(--vox-accent)]"
                : "text-[var(--vox-text-secondary)] hover:text-[var(--vox-text-primary)]",
            )}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>GIFs</span>
          </button>
        )}
      </div>

      {tab === "emoji" ? (
        <div>
          <div className="mb-2 flex items-center gap-1.5 rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-2 py-1">
            <Search className="h-3.5 w-3.5 text-[var(--vox-text-muted)]" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search custom emojis..."
              className="w-full bg-transparent text-xs text-[var(--vox-text-primary)] outline-none placeholder:text-[var(--vox-text-muted)]"
            />
          </div>

          <div className="max-h-60 space-y-2.5 overflow-y-auto pr-1">
            {filteredCustom.length > 0 && (
              <div>
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--vox-text-muted)]">
                  Server Emojis
                </p>
                <div className="grid grid-cols-7 gap-1">
                  {filteredCustom.map((ce) => {
                    const src = imageDataUrlById[ce.id];
                    return (
                      <button
                        key={ce.id}
                        type="button"
                        title={`:${ce.name}:`}
                        onClick={() => {
                          onSelectEmoji(`:${ce.name}:`);
                          onClose?.();
                        }}
                        className="flex h-8 w-8 items-center justify-center rounded hover:bg-[var(--vox-bg-hover)] cursor-pointer"
                      >
                        {src ? (
                          <img src={src} alt={`:${ce.name}:`} className="h-6 w-6 object-contain" />
                        ) : (
                          <span className="text-[10px] truncate">{ce.name}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {UNICODE_CATEGORIES.map((cat) => (
              <div key={cat.label}>
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--vox-text-muted)]">
                  {cat.label}
                </p>
                <div className="grid grid-cols-8 gap-1">
                  {cat.emojis.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => {
                        onSelectEmoji(em);
                        onClose?.();
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded text-lg hover:bg-[var(--vox-bg-hover)] cursor-pointer"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {onUploadGifFile && (
            <div>
              <input
                ref={gifFileRef}
                type="file"
                accept="image/gif,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    onUploadGifFile(file);
                    onClose?.();
                  }
                  e.target.value = "";
                }}
              />
              <Button
                size="sm"
                variant="secondary"
                className="w-full"
                onClick={() => gifFileRef.current?.click()}
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span>Upload GIF to Server</span>
              </Button>
            </div>
          )}

          <div className="space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--vox-text-muted)]">
              Send GIF by URL
            </p>
            <div className="flex gap-1.5">
              <input
                type="url"
                value={gifUrlInput}
                onChange={(e) => setGifUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleInsertGifUrl();
                  }
                }}
                placeholder="https://example.com/party.gif"
                className="flex-1 rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] px-2 py-1 text-xs text-[var(--vox-text-primary)] outline-none"
              />
              <Button size="sm" variant="primary" onClick={handleInsertGifUrl}>
                Send
              </Button>
            </div>
            {gifError && <p className="text-[11px] text-rose-400">{gifError}</p>}
          </div>

          <div>
            <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--vox-text-muted)]">
              <Star className="h-3 w-3" />
              <span>Saved GIFs</span>
            </p>
            {favoriteGifs.length === 0 ? (
              <p className="py-4 text-center text-[11px] text-[var(--vox-text-muted)]">
                GIF URLs you send appear here for quick reuse.
              </p>
            ) : (
              <div className="grid max-h-40 grid-cols-2 gap-1.5 overflow-y-auto">
                {favoriteGifs.map((gifUrl) => (
                  <button
                    key={gifUrl}
                    type="button"
                    onClick={() => {
                      onSelectGifUrl?.(gifUrl);
                      onClose?.();
                    }}
                    className="overflow-hidden rounded-[var(--vox-radius-sm)] border border-[var(--vox-border-subtle)] bg-[var(--vox-bg-canvas)] hover:border-[var(--vox-accent)] cursor-pointer"
                  >
                    <img src={gifUrl} alt="Saved GIF" className="h-20 w-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

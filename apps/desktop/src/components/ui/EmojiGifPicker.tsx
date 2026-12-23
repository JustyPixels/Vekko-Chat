import { useEffect, useMemo, useRef, useState } from "react";
import { ImagePlus, Search, Smile, Sparkles, Star } from "lucide-react";

import { cn } from "../../lib/cn";
import { type GifItemDto, gifsSearch, isTauriRuntime } from "../../lib/ipc";
import { useEmojiStore } from "../../stores/emojiStore";
import { Button } from "./Button";
import { SlidingTabs } from "./SlidingTabs";

interface UnicodeEmojiEntry {
  emoji: string;
  name: string;
}

interface UnicodeEmojiGroup {
  name: string;
  slug: string;
  emojis: UnicodeEmojiEntry[];
}

const FALLBACK_EMOJI_GROUPS: UnicodeEmojiGroup[] = [
  {
    name: "Smileys & Emotion",
    slug: "smileys_emotion",
    emojis: [
      { emoji: "😀", name: "grinning face" },
      { emoji: "😂", name: "face with tears of joy" },
      { emoji: "🤣", name: "rolling on the floor laughing" },
      { emoji: "😊", name: "smiling face with smiling eyes" },
      { emoji: "😍", name: "smiling face with heart eyes" },
      { emoji: "🥳", name: "partying face" },
      { emoji: "😎", name: "smiling face with sunglasses" },
      { emoji: "🤔", name: "thinking face" },
      { emoji: "😭", name: "loudly crying face" },
      { emoji: "🔥", name: "fire" },
      { emoji: "❤️", name: "red heart" },
      { emoji: "👍", name: "thumbs up" },
      { emoji: "🎉", name: "party popper" },
      { emoji: "🚀", name: "rocket" },
    ],
  },
];

const RECENT_EMOJIS_KEY = "vox.recent_emojis.v1";
const FAVORITE_GIFS_KEY = "vox.favorite_gifs.v1";

const GIF_QUICK_CHIPS = [
  { id: "trending", label: "Trending", query: "" },
  { id: "reactions", label: "Reactions", query: "reaction" },
  { id: "laugh", label: "Laugh", query: "laugh" },
  { id: "celebrate", label: "Celebrate", query: "celebrate" },
  { id: "gaming", label: "Gaming", query: "gaming" },
  { id: "cats", label: "Cats", query: "cat" },
  { id: "saved", label: "Saved", query: "__saved__" },
] as const;

function loadRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_EMOJIS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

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
  const [activeGroup, setActiveGroup] = useState<string>("all");
  const [emojiGroups, setEmojiGroups] = useState<UnicodeEmojiGroup[]>(FALLBACK_EMOJI_GROUPS);
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => loadRecentEmojis());

  const [gifSearch, setGifSearch] = useState("");
  const [gifChip, setGifChip] = useState<string>("trending");
  const [gifResults, setGifResults] = useState<GifItemDto[]>([]);
  const [gifLoading, setGifLoading] = useState(false);
  const [gifConfigured, setGifConfigured] = useState<boolean | null>(null);
  const [gifProvider, setGifProvider] = useState<string>("none");
  const [gifSearchError, setGifSearchError] = useState<string | null>(null);

  const [gifUrlInput, setGifUrlInput] = useState("");
  const [gifError, setGifError] = useState<string | null>(null);
  const [favoriteGifs, setFavoriteGifs] = useState<string[]>(() => loadFavoriteGifs());
  const gifFileRef = useRef<HTMLInputElement | null>(null);

  const { emojisByCommunity, imageDataUrlById } = useEmojiStore();
  const communityEmojis = communityId ? (emojisByCommunity[communityId] ?? []) : [];

  useEffect(() => {
    let cancelled = false;
    import("unicode-emoji-json/data-by-group.json")
      .then((mod) => {
        if (cancelled) return;
        const raw = (mod.default ?? mod) as UnicodeEmojiGroup[];
        if (Array.isArray(raw) && raw.length > 0) {
          setEmojiGroups(raw);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (tab !== "gif" || gifChip === "saved" || !isTauriRuntime()) return;
    let cancelled = false;
    const trimmed = gifSearch.trim();
    const chipEntry = GIF_QUICK_CHIPS.find((c) => c.id === gifChip);
    const effectiveQuery =
      trimmed || (chipEntry && chipEntry.query !== "__saved__" ? chipEntry.query : "");

    const timer = window.setTimeout(() => {
      setGifLoading(true);
      setGifSearchError(null);
      void gifsSearch(effectiveQuery || undefined)
        .then((res) => {
          if (cancelled) return;
          setGifConfigured(res.configured);
          setGifProvider(res.provider);
          setGifResults(res.items);
        })
        .catch((err) => {
          if (!cancelled) {
            setGifSearchError(String(err));
          }
        })
        .finally(() => {
          if (!cancelled) setGifLoading(false);
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tab, gifSearch, gifChip]);

  const q = filter.trim().toLowerCase();
  const filteredCustom = q
    ? communityEmojis.filter((e) => e.name.toLowerCase().includes(q))
    : communityEmojis;

  const filteredGroups = useMemo(() => {
    if (q) {
      return emojiGroups
        .map((grp) => ({
          ...grp,
          emojis: grp.emojis.filter((em) => em.name.toLowerCase().includes(q)).slice(0, 64),
        }))
        .filter((grp) => grp.emojis.length > 0);
    }
    if (activeGroup !== "all") {
      return emojiGroups.filter((grp) => grp.slug === activeGroup);
    }
    return emojiGroups;
  }, [emojiGroups, q, activeGroup]);

  const recordRecentEmoji = (emoji: string) => {
    const next = [emoji, ...recentEmojis.filter((e) => e !== emoji)].slice(0, 24);
    setRecentEmojis(next);
    try {
      localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  };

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

  const tabItems =
    mode === "composer"
      ? [
          { id: "emoji" as const, label: "Emojis", icon: <Smile className="h-3.5 w-3.5" /> },
          { id: "gif" as const, label: "GIFs", icon: <Sparkles className="h-3.5 w-3.5" /> },
        ]
      : [{ id: "emoji" as const, label: "Emojis", icon: <Smile className="h-3.5 w-3.5" /> }];

  return (
    <div className="w-88 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)] p-2.5 shadow-2xl">
      <div className="mb-2 border-b border-[var(--vekko-border-subtle)] pb-2">
        <SlidingTabs
          aria-label="Picker mode"
          items={tabItems}
          value={tab}
          onChange={setTab}
          className="inline-flex"
        />
      </div>

      {tab === "emoji" ? (
        <div>
          <div className="mb-2 flex items-center gap-1.5 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2 py-1">
            <Search className="h-3.5 w-3.5 text-[var(--vekko-text-muted)]" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Search all emojis (smile, rocket, cat...)"
              className="w-full bg-transparent text-xs text-[var(--vekko-text-primary)] outline-none placeholder:text-[var(--vekko-text-muted)]"
            />
          </div>

          {!q && (
            <div className="mb-2 flex items-center gap-1 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setActiveGroup("all")}
                className={cn(
                  "shrink-0 rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer",
                  activeGroup === "all"
                    ? "bg-[var(--vekko-accent-subtle)] text-[var(--vekko-accent)]"
                    : "text-[var(--vekko-text-muted)] hover:text-[var(--vekko-text-primary)]",
                )}
              >
                All
              </button>
              {emojiGroups.map((grp) => (
                <button
                  key={grp.slug}
                  type="button"
                  onClick={() => setActiveGroup(grp.slug)}
                  className={cn(
                    "shrink-0 rounded px-2 py-0.5 text-[10px] font-medium cursor-pointer",
                    activeGroup === grp.slug
                      ? "bg-[var(--vekko-accent-subtle)] text-[var(--vekko-accent)]"
                      : "text-[var(--vekko-text-muted)] hover:text-[var(--vekko-text-primary)]",
                  )}
                >
                  {grp.emojis[0]?.emoji} {grp.name.split(" ")[0]}
                </button>
              ))}
            </div>
          )}

          <div className="max-h-64 space-y-2.5 overflow-y-auto pr-1">
            {!q && activeGroup === "all" && recentEmojis.length > 0 && (
              <div>
                <p className="mb-1 text-[11px] font-medium text-[var(--vekko-text-muted)]">
                  Recently Used
                </p>
                <div className="grid grid-cols-8 gap-1 [content-visibility:auto] [contain-intrinsic-size:auto_360px]">
                  {recentEmojis.map((em) => (
                    <button
                      key={`recent-${em}`}
                      type="button"
                      onClick={() => {
                        recordRecentEmoji(em);
                        onSelectEmoji(em);
                        onClose?.();
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded text-lg hover:bg-[var(--vekko-bg-hover)] cursor-pointer"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredCustom.length > 0 && (
              <div>
                <p className="mb-1 text-[11px] font-medium text-[var(--vekko-text-muted)]">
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
                        className="flex h-8 w-8 items-center justify-center rounded hover:bg-[var(--vekko-bg-hover)] cursor-pointer"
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

            {filteredGroups.map((cat) => (
              <div key={cat.slug}>
                <p className="mb-1 text-[11px] font-medium text-[var(--vekko-text-muted)]">
                  {cat.name}
                </p>
                <div className="grid grid-cols-8 gap-1">
                  {cat.emojis.map((em) => (
                    <button
                      key={`${cat.slug}-${em.emoji}`}
                      type="button"
                      title={em.name}
                      onClick={() => {
                        recordRecentEmoji(em.emoji);
                        onSelectEmoji(em.emoji);
                        onClose?.();
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded text-lg hover:bg-[var(--vekko-bg-hover)] cursor-pointer"
                    >
                      {em.emoji}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          <div className="flex items-center gap-1.5 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2 py-1">
            <Search className="h-3.5 w-3.5 text-[var(--vekko-text-muted)]" />
            <input
              type="text"
              value={gifSearch}
              onChange={(e) => {
                setGifSearch(e.target.value);
                if (gifChip === "saved" && e.target.value.trim()) {
                  setGifChip("trending");
                }
              }}
              placeholder="Search GIFs..."
              className="w-full bg-transparent text-xs text-[var(--vekko-text-primary)] outline-none placeholder:text-[var(--vekko-text-muted)]"
            />
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {GIF_QUICK_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  setGifChip(chip.id);
                  if (chip.id === "saved") setGifSearch("");
                }}
                className={cn(
                  "shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-medium cursor-pointer transition-colors",
                  gifChip === chip.id
                    ? "bg-[var(--vekko-accent-subtle)] text-[var(--vekko-accent)]"
                    : "bg-[var(--vekko-bg-elevated)] text-[var(--vekko-text-secondary)] hover:text-[var(--vekko-text-primary)]",
                )}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {gifChip !== "saved" && isTauriRuntime() ? (
            <div className="max-h-48 overflow-y-auto pr-0.5">
              {gifLoading ? (
                <p className="py-6 text-center text-[11px] text-[var(--vekko-text-muted)]">
                  Searching GIFs...
                </p>
              ) : gifSearchError ? (
                <p className="py-4 text-center text-[11px] text-rose-400">{gifSearchError}</p>
              ) : gifConfigured === false ? (
                <div className="rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3 text-center text-[11px] text-[var(--vekko-text-secondary)] space-y-1">
                  <p className="font-medium text-[var(--vekko-text-primary)]">
                    GIF Search Not Configured on Server
                  </p>
                  <p>
                    Server admins can configure Klipy or GIPHY to enable live GIF search. You can
                    still upload GIFs or paste URLs below.
                  </p>
                </div>
              ) : gifResults.length === 0 ? (
                <p className="py-6 text-center text-[11px] text-[var(--vekko-text-muted)]">
                  No GIFs matched your search.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  {gifResults.map((gif) => (
                    <button
                      key={gif.id}
                      type="button"
                      title={gif.title}
                      onClick={() => {
                        saveGifFavorite(gif.url);
                        onSelectGifUrl?.(gif.url);
                        onClose?.();
                      }}
                      className="overflow-hidden rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] hover:border-[var(--vekko-accent)] cursor-pointer"
                    >
                      <img
                        referrerPolicy="no-referrer"
                        src={gif.preview_url}
                        alt={gif.title}
                        loading="lazy"
                        className="h-24 w-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
              {gifConfigured && (
                <p className="mt-1 text-right text-[9px] text-[var(--vekko-text-muted)]">
                  Powered by {gifProvider}
                </p>
              )}
            </div>
          ) : (
            <div>
              <p className="mb-1 flex items-center gap-1 text-[11px] font-medium text-[var(--vekko-text-muted)]">
                <Star className="h-3 w-3" />
                <span>Saved GIFs</span>
              </p>
              {favoriteGifs.length === 0 ? (
                <p className="py-4 text-center text-[11px] text-[var(--vekko-text-muted)]">
                  GIFs you send appear here for quick reuse.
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
                      className="overflow-hidden rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] hover:border-[var(--vekko-accent)] cursor-pointer"
                    >
                      <img
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        src={gifUrl}
                        alt="Saved GIF"
                        className="h-20 w-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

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
                <span>Upload GIF File</span>
              </Button>
            </div>
          )}

          <div className="space-y-1 border-t border-[var(--vekko-border-subtle)] pt-2">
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
                placeholder="Paste GIF URL (https://...)"
                className="flex-1 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2 py-1 text-xs text-[var(--vekko-text-primary)] outline-none"
              />
              <Button size="sm" variant="primary" onClick={handleInsertGifUrl}>
                Send
              </Button>
            </div>
            {gifError && <p className="text-[11px] text-rose-400">{gifError}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

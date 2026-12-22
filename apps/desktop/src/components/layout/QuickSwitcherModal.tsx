import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useMemo, useRef, useState } from "react";
import { Bell, Hash, MessageSquare, Search, Settings, Users, Volume2 } from "lucide-react";

import { cn } from "../../lib/cn";
import { PREVIEW_COMMUNITIES, PREVIEW_DMS } from "../../mock/previewData";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useMessageStore } from "../../stores/messageStore";
import { useUiStore } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";

export interface QuickSwitcherItem {
  id: string;
  kind: "channel" | "voice" | "dm" | "community" | "view";
  label: string;
  subtitle: string;
  keywords?: string;
  onSelect: () => void;
}

export function rankQuickSwitcherItems(
  items: QuickSwitcherItem[],
  query: string,
): QuickSwitcherItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.slice(0, 14);
  return items
    .map((item) => {
      const label = item.label.toLowerCase();
      const subtitle = item.subtitle.toLowerCase();
      const extra = (item.keywords ?? "").toLowerCase();
      let score = 0;
      if (label === q) score = 100;
      else if (label.startsWith(q)) score = 80;
      else if (label.includes(q)) score = 60;
      else if (subtitle.includes(q) || extra.includes(q)) score = 30;
      return { item, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label))
    .slice(0, 14)
    .map((entry) => entry.item);
}

export function QuickSwitcherModal() {
  const { user } = useAuthStore();
  const { communities, detailsById, loadCommunityDetails } = useCommunityStore();
  const { dms } = useMessageStore();
  const { joinVoiceChannel } = useVoiceStore();
  const {
    quickSwitcherOpen,
    setQuickSwitcherOpen,
    selectCommunity,
    selectChannel,
    selectDm,
    selectHome,
    openSettings,
  } = useUiStore();

  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const selectedRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!quickSwitcherOpen) return;
    setQuery("");
    setSelectedIndex(0);
  }, [quickSwitcherOpen]);

  const allItems = useMemo<QuickSwitcherItem[]>(() => {
    const close = () => setQuickSwitcherOpen(false);
    const items: QuickSwitcherItem[] = [
      {
        id: "view-friends",
        kind: "view",
        label: "Friends",
        subtitle: "Home",
        onSelect: () => {
          selectHome("friends");
          close();
        },
      },
      {
        id: "view-notifications",
        kind: "view",
        label: "Notifications",
        subtitle: "Home",
        onSelect: () => {
          selectHome("notifications");
          close();
        },
      },
      {
        id: "view-settings",
        kind: "view",
        label: "Settings",
        subtitle: "Appearance, Voice, Desktop, Hotkeys, Updates",
        onSelect: () => {
          openSettings("appearance");
          close();
        },
      },
    ];

    if (user) {
      for (const dm of dms) {
        items.push({
          id: `dm-${dm.channel_id}`,
          kind: "dm",
          label: dm.peer_display_name,
          subtitle: `Direct message · @${dm.peer_username}`,
          keywords: dm.peer_username,
          onSelect: () => {
            selectDm(dm.channel_id);
            close();
          },
        });
      }
      for (const comm of communities) {
        items.push({
          id: `comm-${comm.id}`,
          kind: "community",
          label: comm.name,
          subtitle: "Community",
          onSelect: () => {
            selectCommunity(comm.id);
            void loadCommunityDetails(comm.id);
            close();
          },
        });
        const details = detailsById[comm.id];
        if (details) {
          for (const ch of details.channels) {
            items.push({
              id: `ch-${ch.id}`,
              kind: ch.kind === "voice" ? "voice" : "channel",
              label: ch.kind === "voice" ? ch.name : `#${ch.name}`,
              subtitle: comm.name,
              keywords: ch.topic,
              onSelect: () => {
                selectCommunity(comm.id);
                if (ch.kind === "voice") {
                  void joinVoiceChannel(ch.id, ch.name, comm.name);
                } else {
                  selectChannel(ch.id);
                }
                close();
              },
            });
          }
        }
      }
    } else {
      for (const dm of PREVIEW_DMS) {
        items.push({
          id: `dm-${dm.id}`,
          kind: "dm",
          label: dm.peerName,
          subtitle: "Direct message preview",
          onSelect: () => {
            selectDm(dm.id);
            close();
          },
        });
      }
      for (const comm of PREVIEW_COMMUNITIES) {
        items.push({
          id: `comm-${comm.id}`,
          kind: "community",
          label: comm.name,
          subtitle: "Community preview",
          onSelect: () => {
            selectCommunity(comm.id);
            close();
          },
        });
        for (const ch of comm.channels) {
          items.push({
            id: `ch-${ch.id}`,
            kind: ch.kind === "voice" ? "voice" : "channel",
            label: ch.kind === "voice" ? ch.name : `#${ch.name}`,
            subtitle: comm.name,
            onSelect: () => {
              selectCommunity(comm.id);
              selectChannel(ch.id);
              close();
            },
          });
        }
      }
    }

    return items;
  }, [
    user,
    dms,
    communities,
    detailsById,
    setQuickSwitcherOpen,
    selectHome,
    openSettings,
    selectDm,
    selectCommunity,
    loadCommunityDetails,
    joinVoiceChannel,
    selectChannel,
  ]);

  const results = useMemo(() => rankQuickSwitcherItems(allItems, query), [allItems, query]);

  useEffect(() => {
    selectedRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [selectedIndex, query, quickSwitcherOpen]);
  if (!quickSwitcherOpen) return null;

  const renderIcon = (item: QuickSwitcherItem) => {
    if (item.kind === "voice") return <Volume2 className="h-4 w-4 text-[var(--vekko-accent)]" />;
    if (item.kind === "channel") return <Hash className="h-4 w-4 text-[var(--vekko-text-muted)]" />;
    if (item.kind === "dm") return <MessageSquare className="h-4 w-4 text-[var(--vekko-accent)]" />;
    if (item.id === "view-friends")
      return <Users className="h-4 w-4 text-[var(--vekko-text-secondary)]" />;
    if (item.id === "view-notifications")
      return <Bell className="h-4 w-4 text-[var(--vekko-text-secondary)]" />;
    if (item.id === "view-settings")
      return <Settings className="h-4 w-4 text-[var(--vekko-text-secondary)]" />;
    return <Hash className="h-4 w-4 text-[var(--vekko-text-muted)]" />;
  };

  return (
    <Dialog.Root open={quickSwitcherOpen} onOpenChange={setQuickSwitcherOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="vekko-animate-backdrop fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content
          aria-describedby={undefined}
          className="vekko-animate-modal fixed left-1/2 -translate-x-1/2 top-[min(10vh,5rem)] z-50 w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-[var(--vekko-radius-lg)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)] shadow-[var(--vekko-shadow-lg)]"
        >
          <Dialog.Title className="sr-only">Quick Switcher</Dialog.Title>
          <div className="flex items-center gap-2.5 border-b border-[var(--vekko-border-subtle)] px-3.5 py-3">
            <Search className="h-4 w-4 text-[var(--vekko-text-muted)] shrink-0" />
            <input
              role="combobox"
              aria-expanded="true"
              aria-autocomplete="list"
              aria-controls="quick-results"
              aria-activedescendant={results[selectedIndex] ? "quick-" + selectedIndex : undefined}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Escape") {
                  e.preventDefault();
                  setQuickSwitcherOpen(false);
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setSelectedIndex((idx) => (results.length > 0 ? (idx + 1) % results.length : 0));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setSelectedIndex((idx) =>
                    results.length > 0 ? (idx - 1 + results.length) % results.length : 0,
                  );
                } else if (e.key === "Enter" && results[selectedIndex]) {
                  e.preventDefault();
                  results[selectedIndex].onSelect();
                }
              }}
              placeholder="Jump to channel, DM, community, or settings"
              aria-label="Jump to channel, DM, community, or settings"
              className="flex-1 bg-transparent text-sm text-[var(--vekko-text-primary)] placeholder:text-[var(--vekko-text-muted)] outline-none"
            />
            <kbd className="rounded border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--vekko-text-muted)]">
              Esc
            </kbd>
          </div>

          <div
            role="listbox"
            aria-label="Destinations"
            id="quick-results"
            className="max-h-[min(18rem,60vh)] overflow-y-auto p-1.5"
          >
            {results.length === 0 ? (
              <p role="status" className="py-8 text-center text-xs text-[var(--vekko-text-muted)]">
                No matching channels, DMs, or views
              </p>
            ) : (
              results.map((item, idx) => {
                const active = idx === selectedIndex;
                return (
                  <button
                    key={item.id}
                    ref={active ? selectedRef : null}
                    role="option"
                    id={"quick-" + idx}
                    aria-selected={active}
                    tabIndex={-1}
                    type="button"
                    onMouseMove={() => {
                      if (!active) setSelectedIndex(idx);
                    }}
                    onClick={item.onSelect}
                    className={cn(
                      "flex w-full items-center justify-between gap-3 rounded-[var(--vekko-radius-sm)] px-3 py-2 text-left transition-colors cursor-pointer",
                      active
                        ? "bg-[var(--vekko-bg-active)] text-[var(--vekko-text-primary)]"
                        : "text-[var(--vekko-text-secondary)] hover:bg-[var(--vekko-bg-hover)]",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {renderIcon(item)}
                      <span className="truncate text-sm font-medium text-[var(--vekko-text-primary)]">
                        {item.label}
                      </span>
                    </div>
                    <span className="shrink-0 truncate text-xs text-[var(--vekko-text-muted)]">
                      {item.subtitle}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between border-t border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-3.5 py-2 text-[11px] text-[var(--vekko-text-muted)]">
            <span>Use arrow keys and Enter to switch</span>
            <div className="flex items-center gap-1.5">
              <kbd className="rounded border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-1.5 py-0.5 font-mono text-[10px]">
                Ctrl K
              </kbd>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

import { useState } from "react";
import { Bell, Hash, PhoneCall, Pin, PinOff, Search, Users, Volume2, X } from "lucide-react";

import { cn } from "../../lib/cn";
import { hasPermission, VEKKO_PERMISSIONS } from "../../lib/ipc";
import { formatUserHandle } from "../../lib/profileMedia";
import { PREVIEW_COMMUNITIES, PREVIEW_DMS } from "../../mock/previewData";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useMessageStore } from "../../stores/messageStore";
import { useUiStore } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";
import { Button, Input, Tooltip } from "../ui";

export function ChannelHeader() {
  const {
    activeScope,
    homeView,
    activeChannelId,
    activeDmId,
    memberListOpen,
    searchQuery,
    toggleMemberList,
    setSearchQuery,
    selectChannel,
  } = useUiStore();

  const { user } = useAuthStore();
  const { detailsById } = useCommunityStore();
  const {
    dms,
    pinsByChannel,
    searchResults,
    searchLoading,
    loadPins,
    unpinMessage,
    searchMessages,
    clearSearch,
    setHighlightedMessageId,
  } = useMessageStore();
  const { activeCall, startCall } = useVoiceStore();

  const [pinsOpen, setPinsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchScope, setSearchScope] = useState<"channel" | "community">("channel");
  const [hasAttachmentsOnly, setHasAttachmentsOnly] = useState(false);

  const serverChannel = user
    ? detailsById[activeScope]?.channels.find((c) => c.id === activeChannelId)
    : undefined;
  const community = PREVIEW_COMMUNITIES.find((c) => c.id === activeScope);
  const channel = user ? serverChannel : community?.channels.find((c) => c.id === activeChannelId);
  const previewDm = PREVIEW_DMS.find((d) => d.id === activeDmId);
  const liveDm = user ? dms.find((d) => d.channel_id === activeDmId) : undefined;

  let title = "Friends";
  let subtitle: string | undefined;
  let icon = <Users className="h-4 w-4 text-[var(--vekko-accent)]" />;

  if (activeScope === "home") {
    if (homeView === "notifications") {
      title = "Notifications";
      icon = <Bell className="h-4 w-4 text-[var(--vekko-accent)]" />;
    } else if (homeView === "dm") {
      if (user && liveDm) {
        title = liveDm.peer_display_name;
        subtitle = formatUserHandle(liveDm.peer_username, liveDm.peer_tag);
        icon = <Hash className="h-4 w-4 text-[var(--vekko-accent)]" />;
      } else if (!user && previewDm) {
        title = previewDm.peerName;
        subtitle = "Direct Message Preview";
        icon = <Hash className="h-4 w-4 text-[var(--vekko-accent)]" />;
      }
    }
  } else if (channel) {
    title = channel.name;
    subtitle = channel.topic;
    icon =
      channel.kind === "voice" ? (
        <Volume2 className="h-4 w-4 text-[var(--vekko-accent)]" />
      ) : (
        <Hash className="h-4 w-4 text-[var(--vekko-text-muted)]" />
      );
  }

  const activeChatChannelId =
    activeScope === "home" && homeView === "dm"
      ? activeDmId
      : activeScope !== "home" && channel?.kind === "text"
        ? channel.id
        : null;
  const activeCommunityId = activeScope !== "home" ? activeScope : null;
  const pins = activeChatChannelId ? (pinsByChannel[activeChatChannelId] ?? []) : [];
  const canUnpin =
    activeCommunityId == null ||
    hasPermission(
      detailsById[activeCommunityId]?.community.my_permissions ?? 0,
      VEKKO_PERMISSIONS.MANAGE_MESSAGES,
    );

  const runSearch = (nextHasAtt = hasAttachmentsOnly, nextScope = searchScope) => {
    if (!user || !searchQuery.trim()) return;
    setSearchOpen(true);
    void searchMessages({
      channelId: nextScope === "channel" ? activeChatChannelId : null,
      communityId: nextScope === "community" ? activeCommunityId : null,
      query: searchQuery,
      hasAttachments: nextHasAtt || undefined,
    });
  };

  return (
    <header className="relative flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)] px-4">
      <div className="flex min-w-0 items-center gap-2.5">
        {icon}
        <h1 className="truncate text-sm font-semibold text-[var(--vekko-text-primary)]">{title}</h1>
        {subtitle && (
          <span className="hidden md:inline truncate border-l border-[var(--vekko-border-subtle)] pl-2.5 text-xs text-[var(--vekko-text-secondary)]">
            {subtitle}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">
        {user && activeScope === "home" && homeView === "dm" && liveDm && !activeCall && (
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Start voice call with ${liveDm.peer_display_name}`}
            onClick={() => void startCall(liveDm.channel_id, [liveDm.peer_user_id]).catch(() => {})}
          >
            <PhoneCall className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Call</span>
          </Button>
        )}

        {user && activeChatChannelId && (
          <Tooltip content="Pinned Messages">
            <Button
              variant="icon"
              aria-label="Pinned Messages"
              onClick={() => {
                const next = !pinsOpen;
                setPinsOpen(next);
                setSearchOpen(false);
                if (next) void loadPins(activeChatChannelId).catch(() => {});
              }}
              className={cn(pinsOpen && "text-[var(--vekko-accent)]")}
            >
              <Pin className="h-4 w-4" />
              {pins.length > 0 && (
                <span className="ml-0.5 text-[10px] font-semibold">{pins.length}</span>
              )}
            </Button>
          </Tooltip>
        )}

        <div className="hidden sm:block w-48">
          <Input
            aria-label="Search messages"
            placeholder="Search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (!e.target.value.trim()) {
                setSearchOpen(false);
                clearSearch();
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && user && searchQuery.trim()) {
                e.preventDefault();
                runSearch();
              } else if (e.key === "Escape") {
                setSearchOpen(false);
              }
            }}
            leadingIcon={<Search className="h-3.5 w-3.5" />}
            className="h-7 text-xs"
          />
        </div>

        {activeScope !== "home" && (
          <Tooltip content={memberListOpen ? "Hide Member List" : "Show Member List"}>
            <Button
              variant="icon"
              aria-label="Toggle Member List"
              aria-pressed={memberListOpen}
              onClick={toggleMemberList}
              className={cn(memberListOpen && "text-[var(--vekko-accent)]")}
            >
              <Users className="h-4 w-4" />
            </Button>
          </Tooltip>
        )}
      </div>

      {pinsOpen && activeChatChannelId && (
        <div className="absolute right-4 top-12 z-40 w-96 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between border-b border-[var(--vekko-border-subtle)] pb-2">
            <span className="text-xs font-semibold text-[var(--vekko-text-primary)]">
              Pinned Messages ({pins.length})
            </span>
            <Button
              size="sm"
              variant="icon"
              aria-label="Close pins"
              onClick={() => setPinsOpen(false)}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
          {pins.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--vekko-text-muted)]">
              No pinned messages in this channel.
            </p>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {pins.map((msg) => (
                <div
                  key={msg.id}
                  className="rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--vekko-text-primary)]">
                      {msg.author_display_name}
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setHighlightedMessageId(msg.id);
                          setPinsOpen(false);
                        }}
                      >
                        Jump
                      </Button>
                      {canUnpin && (
                        <Button
                          size="sm"
                          variant="icon"
                          aria-label="Unpin"
                          onClick={() => void unpinMessage(activeChatChannelId, msg.id)}
                        >
                          <PinOff className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  </div>
                  <p className="mt-1 line-clamp-3 text-[var(--vekko-text-secondary)]">
                    {msg.content || "[Attachment]"}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {searchOpen && user && (
        <div className="absolute right-4 top-12 z-40 w-[26rem] rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)] p-3 shadow-2xl">
          <div className="mb-2 flex items-center justify-between gap-2 border-b border-[var(--vekko-border-subtle)] pb-2">
            <div className="flex items-center gap-1.5 text-xs">
              {activeCommunityId && (
                <button
                  type="button"
                  onClick={() => {
                    const next = searchScope === "channel" ? "community" : "channel";
                    setSearchScope(next);
                    runSearch(hasAttachmentsOnly, next);
                  }}
                  className="rounded border border-[var(--vekko-border-subtle)] px-2 py-0.5 text-[11px] text-[var(--vekko-text-secondary)] hover:text-[var(--vekko-text-primary)] cursor-pointer"
                >
                  Scope: {searchScope === "channel" ? "This Channel" : "All Channels"}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const next = !hasAttachmentsOnly;
                  setHasAttachmentsOnly(next);
                  runSearch(next, searchScope);
                }}
                className={cn(
                  "rounded border px-2 py-0.5 text-[11px] cursor-pointer",
                  hasAttachmentsOnly
                    ? "border-[var(--vekko-accent)] bg-[var(--vekko-accent-subtle)] text-[var(--vekko-accent)]"
                    : "border-[var(--vekko-border-subtle)] text-[var(--vekko-text-secondary)]",
                )}
              >
                Has files
              </button>
            </div>
            <Button
              size="sm"
              variant="icon"
              aria-label="Close search"
              onClick={() => setSearchOpen(false)}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
          {searchLoading ? (
            <p className="py-6 text-center text-xs text-[var(--vekko-text-muted)]">Searching...</p>
          ) : searchResults.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--vekko-text-muted)]">
              No matching messages found.
            </p>
          ) : (
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {searchResults.map((msg) => (
                <div
                  key={msg.id}
                  className="rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--vekko-text-primary)]">
                      {msg.author_display_name}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        if (msg.channel_id !== activeChatChannelId && activeCommunityId) {
                          selectChannel(msg.channel_id);
                        }
                        setHighlightedMessageId(msg.id);
                        setSearchOpen(false);
                      }}
                    >
                      Jump
                    </Button>
                  </div>
                  <p className="mt-1 line-clamp-3 text-[var(--vekko-text-secondary)]">
                    {msg.content || "[Attachment]"}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </header>
  );
}

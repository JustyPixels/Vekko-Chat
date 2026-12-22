import { useEffect, useRef } from "react";

import {
  desktopUpdateTaskbarControls,
  gatewayConnect,
  gatewayDisconnect,
  listenAudioLevel,
  listenGatewayEvent,
  listenGatewayStatus,
  listenHotkeyAction,
  listenNotificationClicked,
  listenPttState,
  listenVoiceDiagnostics,
} from "../../lib/ipc";
import { navigateToNotification } from "../../lib/notificationJump";
import { PREVIEW_COMMUNITIES, PREVIEW_DMS } from "../../mock/previewData";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useEmojiStore } from "../../stores/emojiStore";
import { useFriendsStore } from "../../stores/friendsStore";
import { useMessageStore } from "../../stores/messageStore";
import { useNotificationStore } from "../../stores/notificationStore";
import { useThemeStore } from "../../stores/themeStore";
import { useUiStore } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";
import { AddCommunityModal } from "../communities/AddCommunityModal";
import { SettingsModal } from "../settings/SettingsModal";
import { ChannelHeader } from "./ChannelHeader";
import { FriendsView } from "./FriendsView";
import { IncomingCallModal } from "./IncomingCallModal";
import { MemberList } from "./MemberList";
import { MessageView } from "./MessageView";
import { NotificationsView } from "./NotificationsView";
import { QuickSwitcherModal } from "./QuickSwitcherModal";
import { ServerRail } from "./ServerRail";
import { Sidebar } from "./Sidebar";
import { VoiceStageView } from "./VoiceStageView";

export function AppShell() {
  const { user } = useAuthStore();
  const { detailsById, fetchCommunities, loadCommunityDetails } = useCommunityStore();
  const { loadCommunityEmojis, reset: resetEmojis } = useEmojiStore();
  const {
    dms,
    fetchDms,
    fetchReadStates,
    loadMessages,
    flushOutbox,
    applyGatewayEvent,
    setGatewayStatus,
    reset: resetMessages,
  } = useMessageStore();
  const {
    fetchFriends,
    applyGatewayEvent: applyFriendsGatewayEvent,
    reset: resetFriends,
  } = useFriendsStore();
  const {
    activeCall,
    sfuSession,
    muted: voiceMuted,
    deafened: voiceDeafened,
    cameraOn,
    handlePttState,
    loadCommunityVoiceStates,
    setAudioLevel,
    setDiagnostics,
    applyGatewayEvent: applyVoiceGatewayEvent,
    reset: resetVoice,
  } = useVoiceStore();
  const {
    loadPreferences: loadNotificationPreferences,
    handleGatewayEvent: handleNotificationGatewayEvent,
    reset: resetNotifications,
  } = useNotificationStore();
  const {
    activeScope,
    homeView,
    activeChannelId,
    activeDmId,
    voiceSession,
    addCommunityModalOpen,
    setAddCommunityModalOpen,
    quickSwitcherOpen,
    setQuickSwitcherOpen,
    selectCommunity,
    selectChannel,
    selectHome,
    memberListOpen,
    toggleMemberList,
  } = useUiStore();
  const { sidebarWidth, memberListWidth, setSidebarWidth, setMemberListWidth } = useThemeStore();
  const workspaceRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace || typeof ResizeObserver === "undefined") return;
    let narrow = false;
    const observer = new ResizeObserver(([entry]) => {
      const compact =
        entry.contentRect.width <=
        38 * parseFloat(getComputedStyle(document.documentElement).fontSize);
      if (compact && !narrow && useUiStore.getState().memberListOpen) toggleMemberList();
      narrow = compact;
    });
    observer.observe(workspace);
    return () => observer.disconnect();
  }, [toggleMemberList]);
  const sidebarDragRef = useRef<{ startX: number; startW: number } | null>(null);
  const memberDragRef = useRef<{ startX: number; startW: number } | null>(null);

  const startSidebarResize = (e: React.MouseEvent) => {
    e.preventDefault();
    sidebarDragRef.current = { startX: e.clientX, startW: sidebarWidth };
    const onMove = (ev: MouseEvent) => {
      if (!sidebarDragRef.current) return;
      const delta = ev.clientX - sidebarDragRef.current.startX;
      setSidebarWidth(sidebarDragRef.current.startW + delta);
    };
    const onUp = () => {
      sidebarDragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const startMemberResize = (e: React.MouseEvent) => {
    e.preventDefault();
    memberDragRef.current = { startX: e.clientX, startW: memberListWidth };
    const onMove = (ev: MouseEvent) => {
      if (!memberDragRef.current) return;
      const next = memberDragRef.current.startW - (ev.clientX - memberDragRef.current.startX);
      if (next < 130) {
        if (useUiStore.getState().memberListOpen) {
          toggleMemberList();
        }
      } else {
        setMemberListWidth(next);
      }
    };
    const onUp = () => {
      memberDragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickSwitcherOpen(!quickSwitcherOpen);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [quickSwitcherOpen, setQuickSwitcherOpen]);

  useEffect(() => {
    let unlistenHotkey: (() => void) | undefined;
    void listenHotkeyAction((payload) => {
      const voice = useVoiceStore.getState();
      if (payload.action === "toggle_mute") {
        if (user) {
          void voice.toggleMute();
        } else {
          useUiStore.getState().toggleMute();
        }
      } else if (payload.action === "toggle_deafen") {
        if (user) {
          void voice.toggleDeafen();
        } else {
          useUiStore.getState().toggleDeafen();
        }
      } else if (payload.action === "toggle_camera") {
        if (user && (voice.activeCall || voice.sfuSession)) {
          void voice.toggleCamera();
        }
      } else if (payload.action === "disconnect_call") {
        if (user) {
          if (voice.sfuSession?.mode === "channel") {
            void voice.leaveVoiceChannel();
          } else if (voice.activeCall || voice.sfuSession) {
            void voice.hangupCall();
          }
        }
      }
    }).then((fn) => {
      unlistenHotkey = fn;
    });
    return () => {
      unlistenHotkey?.();
    };
  }, [user]);

  useEffect(() => {
    let unlistenNotif: (() => void) | undefined;
    void listenNotificationClicked((payload) => {
      void navigateToNotification({
        id: payload.message_id ?? payload.channel_id ?? "os-notif",
        title: "",
        body: "",
        timestamp: "",
        read: false,
        kind:
          payload.kind === "dm" ||
          payload.kind === "mention" ||
          payload.kind === "friend_request" ||
          payload.kind === "call"
            ? payload.kind
            : "message",
        channelId: payload.channel_id ?? undefined,
        communityId: payload.community_id ?? null,
        messageId: payload.message_id ?? undefined,
      });
    }).then((fn) => {
      unlistenNotif = fn;
    });
    return () => {
      unlistenNotif?.();
    };
  }, []);

  useEffect(() => {
    const inCall = Boolean(user && (activeCall || sfuSession));
    void desktopUpdateTaskbarControls({
      in_call: inCall,
      muted: user ? voiceMuted : Boolean(voiceSession?.muted),
      deafened: user ? voiceDeafened : Boolean(voiceSession?.deafened),
      camera_on: Boolean(inCall && cameraOn),
    });
  }, [user, activeCall, sfuSession, voiceMuted, voiceDeafened, voiceSession, cameraOn]);

  useEffect(() => {
    if (!user) {
      resetMessages();
      resetFriends();
      resetVoice();
      resetNotifications();
      resetEmojis();
      void gatewayDisconnect();
      return;
    }

    let cancelled = false;
    let unlisteners: Array<() => void> = [];

    let prevGatewayStatus: string | null = null;
    void (async () => {
      const fns = await Promise.all([
        listenGatewayStatus((status) => {
          setGatewayStatus(status);
          const reconnected =
            status.status === "connected" &&
            (prevGatewayStatus === "reconnecting" || status.resync_required);
          prevGatewayStatus = status.status;
          if (status.status === "connected") void flushOutbox().catch(() => {});
          if (reconnected) {
            void fetchReadStates().catch(() => {});
            void fetchDms().catch(() => {});
            const uiState = useUiStore.getState();
            const activeId =
              uiState.activeScope === "home" && uiState.homeView === "dm"
                ? uiState.activeDmId
                : uiState.activeChannelId;
            if (activeId) {
              void loadMessages(activeId).catch(() => {});
              if (status.resync_required) {
                const messages = useMessageStore.getState();
                void messages.loadPins(activeId);
                if (messages.activeThreadRootId && messages.activeThreadChannelId === activeId)
                  void messages.openThread(activeId, messages.activeThreadRootId);
              }
            }
          }
        }),
        listenGatewayEvent((event) => {
          applyGatewayEvent(event, user.id);
          applyFriendsGatewayEvent(event);
          applyVoiceGatewayEvent(event, user.id);
          const uiState = useUiStore.getState();
          const focusedChannel =
            uiState.activeScope === "home" && uiState.homeView === "dm"
              ? uiState.activeDmId
              : uiState.activeChannelId;
          handleNotificationGatewayEvent(event, {
            currentUserId: user.id,
            userStatus: user.status,
            activeChannelId: focusedChannel,
            windowFocused: typeof document !== "undefined" ? document.hasFocus() : false,
          });
          if (event.t === "FRIEND_UPDATE" && event.d.kind === "friend_added") {
            void fetchFriends().catch(() => {});
          }
        }),
        listenAudioLevel((lvl) => setAudioLevel(lvl)),
        listenVoiceDiagnostics((diag) => setDiagnostics(diag)),
        listenPttState((ptt) => handlePttState(ptt.active)),
      ]);
      if (cancelled) {
        fns.forEach((fn) => fn());
        return;
      }
      unlisteners = fns;
      void useVoiceStore.getState().loadDevicesAndSettings();
      void gatewayConnect().catch(() => {});
    })();

    void loadNotificationPreferences().catch(() => {});
    void fetchDms().catch(() => {});
    void fetchReadStates().catch(() => {});
    void fetchFriends().catch(() => {});

    void fetchCommunities()
      .then((list) => {
        if (list.length > 0) {
          const firstId = list[0].id;
          selectCommunity(firstId);
          void loadCommunityVoiceStates(firstId);
          return loadCommunityDetails(firstId).then((details) => {
            if (details.channels[0]) {
              selectChannel(details.channels[0].id);
            }
          });
        }
        selectHome("friends");
        return undefined;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      unlisteners.forEach((fn) => fn());
    };
  }, [
    user,
    fetchCommunities,
    loadCommunityDetails,
    selectCommunity,
    selectChannel,
    selectHome,
    fetchDms,
    fetchReadStates,
    loadMessages,
    flushOutbox,
    applyGatewayEvent,
    setGatewayStatus,
    resetMessages,
    fetchFriends,
    applyFriendsGatewayEvent,
    resetFriends,
    applyVoiceGatewayEvent,
    handlePttState,
    loadCommunityVoiceStates,
    setAudioLevel,
    setDiagnostics,
    resetVoice,
    loadNotificationPreferences,
    handleNotificationGatewayEvent,
    resetNotifications,
    resetEmojis,
  ]);

  useEffect(() => {
    if (user && activeScope !== "home") {
      void loadCommunityEmojis(activeScope);
    }
  }, [user, activeScope, loadCommunityEmojis]);

  const serverChannel = user
    ? detailsById[activeScope]?.channels.find((c) => c.id === activeChannelId)
    : undefined;
  const community = PREVIEW_COMMUNITIES.find((c) => c.id === activeScope);
  const channel = user ? serverChannel : community?.channels.find((c) => c.id === activeChannelId);
  const liveDm = user ? dms.find((d) => d.channel_id === activeDmId) : undefined;
  const previewDm = PREVIEW_DMS.find((d) => d.id === activeDmId);

  const renderMainContent = () => {
    if (
      user &&
      (activeCall || sfuSession?.mode === "call") &&
      activeScope === "home" &&
      homeView === "dm"
    ) {
      return (
        <VoiceStageView
          channelName={
            sfuSession?.mode === "call"
              ? sfuSession.channelName
              : liveDm
                ? `@${liveDm.peer_display_name}`
                : "P2P Call"
          }
        />
      );
    }

    if (user && sfuSession?.mode === "channel" && channel && channel.id === sfuSession.channelId) {
      return (
        <VoiceStageView
          channelName={channel.name}
          channelId={channel.id}
          communityName={detailsById[activeScope]?.community.name}
        />
      );
    }

    if (activeScope === "home") {
      if (homeView === "friends") return <FriendsView />;
      if (homeView === "notifications") return <NotificationsView />;
      if (homeView === "dm") {
        if (user && liveDm) {
          return (
            <MessageView
              channelId={liveDm.channel_id}
              channelLabel={`@${liveDm.peer_display_name}`}
            />
          );
        }
        if (!user && previewDm) {
          return <MessageView channelId={previewDm.id} channelLabel={`@${previewDm.peerName}`} />;
        }
      }
      return <FriendsView />;
    }

    if (channel?.kind === "voice") {
      return (
        <VoiceStageView
          channelName={channel.name}
          channelId={channel.id}
          communityName={detailsById[activeScope]?.community.name}
        />
      );
    }

    return (
      <MessageView
        channelId={channel?.id ?? activeChannelId}
        channelLabel={`#${channel?.name ?? "general"}`}
      />
    );
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--vekko-bg-canvas)] text-[var(--vekko-text-primary)]">
      <ServerRail />
      <Sidebar />
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize channel sidebar"
        onMouseDown={startSidebarResize}
        onDoubleClick={() => setSidebarWidth(240)}
        className="w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-[var(--vekko-accent)]/60 transition-colors"
      />

      <div className="flex flex-1 flex-col min-w-0">
        <ChannelHeader />
        <div ref={workspaceRef} className="vekko-workspace relative flex flex-1 min-h-0">
          {renderMainContent()}
          {memberListOpen && activeScope !== "home" && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize member list"
              onMouseDown={startMemberResize}
              onDoubleClick={() => setMemberListWidth(240)}
              className="vekko-member-resize w-1 shrink-0 cursor-col-resize bg-transparent hover:bg-[var(--vekko-accent)]/60 transition-colors"
            />
          )}
          <MemberList />
        </div>
      </div>

      <IncomingCallModal />
      <QuickSwitcherModal />
      <SettingsModal />
      <AddCommunityModal open={addCommunityModalOpen} onOpenChange={setAddCommunityModalOpen} />
    </div>
  );
}

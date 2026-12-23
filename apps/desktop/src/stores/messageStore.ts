import { create } from "zustand";

import {
  channelsMarkRead,
  dmsList,
  dmsOpen,
  messagesAddReaction,
  messagesDelete,
  messagesEdit,
  messagesGetThread,
  messagesList,
  messagesListPins,
  messagesPin,
  messagesRemoveReaction,
  messagesSearch,
  messagesSend,
  messagesSendTyping,
  messagesUnpin,
  outboxList,
  outboxRemove,
  outboxRetry,
  readStatesList,
  type DmThreadDto,
  type GatewayServerEvent,
  type GatewayStatusPayload,
  type MessageDto,
  type OutboxMessageDto,
  type ReadStateDto,
} from "../lib/ipc";
import { useEmojiStore } from "./emojiStore";

export interface TypingUser {
  user_id: string;
  display_name: string;
  expires_at: number;
}

interface MessageState {
  messagesByChannel: Record<string, MessageDto[]>;
  hasMoreByChannel: Record<string, boolean>;
  outboxByChannel: Record<string, OutboxMessageDto[]>;
  dms: DmThreadDto[];
  readStatesByChannel: Record<string, ReadStateDto>;
  typingByChannel: Record<string, TypingUser[]>;
  pinsByChannel: Record<string, MessageDto[]>;
  activeThreadChannelId: string | null;
  activeThreadRootId: string | null;
  threadRootById: Record<string, MessageDto>;
  threadMessagesByRootId: Record<string, MessageDto[]>;
  threadLoading: boolean;
  searchResults: MessageDto[];
  searchQueryActive: string;
  searchLoading: boolean;
  highlightedMessageId: string | null;
  highlightOrigin: "notification" | "search" | null;
  offlineChannel: string | null;
  gatewayStatus: GatewayStatusPayload["status"];
  gatewayDetail: string | null;
  resyncRequired: boolean;
  loadingChannelId: string | null;
  historyFailure: { channelId: string; denied: boolean } | null;
  error: string | null;

  loadMessages: (channelId: string) => Promise<void>;
  loadOlderMessages: (channelId: string) => Promise<void>;
  sendMessage: (
    channelId: string,
    content: string,
    replyToId?: string | null,
    attachmentIds?: string[],
    threadRootId?: string | null,
  ) => Promise<MessageDto | null>;
  loadPins: (channelId: string) => Promise<void>;
  pinMessage: (channelId: string, messageId: string) => Promise<void>;
  unpinMessage: (channelId: string, messageId: string) => Promise<void>;
  openThread: (channelId: string, rootMessageId: string) => Promise<void>;
  closeThread: () => void;
  sendThreadReply: (
    channelId: string,
    rootMessageId: string,
    content: string,
    attachmentIds?: string[],
  ) => Promise<MessageDto | null>;
  searchMessages: (params: {
    channelId?: string | null;
    communityId?: string | null;
    query: string;
    hasAttachments?: boolean;
  }) => Promise<void>;
  clearSearch: () => void;
  setHighlightedMessageId: (id: string | null, origin?: "notification" | "search" | null) => void;
  retryOutbox: (item: OutboxMessageDto) => Promise<void>;
  flushOutbox: () => Promise<void>;
  discardOutbox: (channelId: string, clientNonce: string) => Promise<void>;
  editMessage: (channelId: string, messageId: string, content: string) => Promise<void>;
  deleteMessage: (channelId: string, messageId: string) => Promise<void>;
  toggleReaction: (
    channelId: string,
    messageId: string,
    emoji: string,
    reactedByMe: boolean,
  ) => Promise<void>;
  sendTyping: (channelId: string) => Promise<void>;
  markRead: (channelId: string, lastReadMsgId: string) => Promise<void>;
  fetchReadStates: () => Promise<void>;
  fetchDms: () => Promise<DmThreadDto[]>;
  openDm: (targetUsernameOrId: {
    target_user_id?: string;
    target_username?: string;
  }) => Promise<DmThreadDto>;
  applyGatewayEvent: (event: GatewayServerEvent, currentUserId?: string) => void;
  setGatewayStatus: (status: GatewayStatusPayload) => void;
  pruneExpiredTyping: () => void;
  syncAuthorProfile: (profile: {
    id: string;
    display_name: string;
    avatar_key?: string | null;
  }) => void;
  reset: () => void;
}

function upsertMessage(list: MessageDto[], incoming: MessageDto): MessageDto[] {
  const idx = list.findIndex(
    (m) =>
      m.id === incoming.id ||
      (incoming.client_nonce != null && m.client_nonce === incoming.client_nonce),
  );
  if (idx >= 0) {
    const next = [...list];
    next[idx] = incoming;
    return next;
  }
  return [...list, incoming].sort((a, b) => a.id.localeCompare(b.id));
}

const latestLoad = new Map<string, symbol>();
export const useMessageStore = create<MessageState>((set, get) => ({
  historyFailure: null,
  messagesByChannel: {},
  hasMoreByChannel: {},
  outboxByChannel: {},
  dms: [],
  readStatesByChannel: {},
  typingByChannel: {},
  pinsByChannel: {},
  activeThreadChannelId: null,
  activeThreadRootId: null,
  threadRootById: {},
  threadMessagesByRootId: {},
  threadLoading: false,
  searchResults: [],
  searchQueryActive: "",
  searchLoading: false,
  highlightedMessageId: null,
  highlightOrigin: null,
  offlineChannel: null,
  gatewayStatus: "disconnected",
  gatewayDetail: null,
  resyncRequired: false,
  loadingChannelId: null,
  error: null,

  loadMessages: async (channelId) => {
    const request = Symbol();
    latestLoad.set(channelId, request);
    const initial = new Set(get().messagesByChannel[channelId]?.map((m) => m.id));
    set({ loadingChannelId: channelId, historyFailure: null, error: null });
    try {
      const [page, outbox] = await Promise.all([
        messagesList(channelId, { limit: 50 }),
        outboxList(channelId).catch(() => [] as OutboxMessageDto[]),
      ]);
      if (latestLoad.get(channelId) !== request) return;
      const pending = (get().messagesByChannel[channelId] ?? []).filter(
        (m) => !initial.has(m.id) && m.id > (page.items.at(-1)?.id ?? ""),
      );
      set((s) => ({
        loadingChannelId: s.loadingChannelId === channelId ? null : s.loadingChannelId,
        offlineChannel: page.offline ? channelId : null,
        messagesByChannel: {
          ...s.messagesByChannel,
          [channelId]: pending.reduce(upsertMessage, page.items),
        },
        hasMoreByChannel: { ...s.hasMoreByChannel, [channelId]: page.has_more },
        outboxByChannel: { ...s.outboxByChannel, [channelId]: outbox },
      }));
      if (!page.offline && page.items.length > 0) {
        const lastId = page.items[page.items.length - 1].id;
        void get()
          .markRead(channelId, lastId)
          .catch(() => {});
      }
    } catch (e) {
      if (latestLoad.get(channelId) !== request) return;
      set((s) => ({
        loadingChannelId: s.loadingChannelId === channelId ? null : s.loadingChannelId,
        historyFailure: {
          channelId,
          denied: /forbidden|permission|403|access denied/i.test(String(e)),
        },
        error: String(e),
        offlineChannel: null,
        messagesByChannel: { ...s.messagesByChannel, [channelId]: [] },
        pinsByChannel: { ...s.pinsByChannel, [channelId]: [] },
        activeThreadRootId: null,
        searchResults: [],
      }));
    } finally {
      if (latestLoad.get(channelId) === request) latestLoad.delete(channelId);
    }
  },

  loadOlderMessages: async (channelId) => {
    const current = get().messagesByChannel[channelId] ?? [];
    if (current.length === 0 || !get().hasMoreByChannel[channelId]) return;
    const oldestId = current[0].id;
    try {
      const page = await messagesList(channelId, { before: oldestId, limit: 50 });
      set((s) => ({
        messagesByChannel: {
          ...s.messagesByChannel,
          [channelId]: [...page.items, ...(s.messagesByChannel[channelId] ?? [])],
        },
        hasMoreByChannel: { ...s.hasMoreByChannel, [channelId]: page.has_more },
      }));
    } catch (e) {
      set({ error: String(e) });
    }
  },

  sendMessage: async (
    channelId,
    content,
    replyToId = null,
    attachmentIds = [],
    threadRootId = null,
  ) => {
    const trimmed = content.trim();
    if (!trimmed && attachmentIds.length === 0) return null;
    const clientNonce = crypto.randomUUID();
    try {
      const created = await messagesSend(channelId, {
        content: trimmed,
        reply_to_id: replyToId,
        client_nonce: clientNonce,
        attachment_ids: attachmentIds,
        thread_root_id: threadRootId,
      });
      if (threadRootId) {
        get().applyGatewayEvent({ t: "MESSAGE_CREATE", d: created }, created.author_id);
        return created;
      }
      set((s) => {
        return {
          error: null,
          messagesByChannel: {
            ...s.messagesByChannel,
            [channelId]: upsertMessage(s.messagesByChannel[channelId] ?? [], created),
          },
          outboxByChannel: {
            ...s.outboxByChannel,
            [channelId]: (s.outboxByChannel[channelId] ?? []).filter(
              (o) => o.client_nonce !== clientNonce,
            ),
          },
        };
      });
      return created;
    } catch (e) {
      const outbox = await outboxList(channelId).catch(() => [] as OutboxMessageDto[]);
      set((s) => ({
        error: String(e),
        outboxByChannel: { ...s.outboxByChannel, [channelId]: outbox },
      }));
      return null;
    }
  },

  loadPins: async (channelId) => {
    const pins = await messagesListPins(channelId);
    set((s) => ({
      pinsByChannel: { ...s.pinsByChannel, [channelId]: pins },
    }));
  },

  pinMessage: async (channelId, messageId) => {
    const updated = await messagesPin(channelId, messageId);
    set((s) => ({
      messagesByChannel: {
        ...s.messagesByChannel,
        [channelId]: upsertMessage(s.messagesByChannel[channelId] ?? [], updated),
      },
      pinsByChannel: {
        ...s.pinsByChannel,
        [channelId]: [
          updated,
          ...(s.pinsByChannel[channelId] ?? []).filter((m) => m.id !== updated.id),
        ],
      },
    }));
  },

  unpinMessage: async (channelId, messageId) => {
    await messagesUnpin(channelId, messageId);
    set((s) => ({
      messagesByChannel: {
        ...s.messagesByChannel,
        [channelId]: (s.messagesByChannel[channelId] ?? []).map((m) =>
          m.id === messageId ? { ...m, pinned_at: null, pinned_by: null } : m,
        ),
      },
      pinsByChannel: {
        ...s.pinsByChannel,
        [channelId]: (s.pinsByChannel[channelId] ?? []).filter((m) => m.id !== messageId),
      },
    }));
  },

  openThread: async (channelId, rootMessageId) => {
    set({
      activeThreadChannelId: channelId,
      activeThreadRootId: rootMessageId,
      threadLoading: true,
    });
    try {
      const res = await messagesGetThread(channelId, rootMessageId, { limit: 100 });
      set((s) => ({
        threadLoading: false,
        threadRootById: { ...s.threadRootById, [rootMessageId]: res.root },
        threadMessagesByRootId: { ...s.threadMessagesByRootId, [rootMessageId]: res.replies },
      }));
    } catch (e) {
      set({ threadLoading: false, error: String(e) });
    }
  },

  closeThread: () => set({ activeThreadChannelId: null, activeThreadRootId: null }),

  sendThreadReply: async (channelId, rootMessageId, content, attachmentIds = []) => {
    return get().sendMessage(channelId, content, null, attachmentIds, rootMessageId);
  },

  searchMessages: async ({ channelId, communityId, query, hasAttachments }) => {
    const trimmed = query.trim();
    if (!trimmed) {
      set({ searchResults: [], searchQueryActive: "" });
      return;
    }
    set({ searchLoading: true, searchQueryActive: trimmed });
    try {
      const res = await messagesSearch({
        channelId,
        communityId,
        query: trimmed,
        hasAttachments,
        limit: 25,
      });
      set({ searchResults: res.items, searchLoading: false });
    } catch (e) {
      set({ searchLoading: false, error: String(e) });
    }
  },

  clearSearch: () => set({ searchResults: [], searchQueryActive: "", searchLoading: false }),

  setHighlightedMessageId: (id, origin = null) =>
    set({ highlightedMessageId: id, highlightOrigin: id ? origin : null }),

  retryOutbox: async (item) => {
    try {
      const created = await outboxRetry(item.channel_id, item.client_nonce);
      get().applyGatewayEvent({ t: "MESSAGE_CREATE", d: created }, created.author_id);
      set((s) => ({
        error: null,
        outboxByChannel: {
          ...s.outboxByChannel,
          [item.channel_id]: (s.outboxByChannel[item.channel_id] ?? []).filter(
            (o) => o.client_nonce !== item.client_nonce,
          ),
        },
      }));
    } catch (e) {
      const outbox = await outboxList(item.channel_id).catch(() => [] as OutboxMessageDto[]);
      set((s) => ({
        error: String(e),
        outboxByChannel: { ...s.outboxByChannel, [item.channel_id]: outbox },
      }));
    }
  },

  discardOutbox: async (channelId, clientNonce) => {
    try {
      await outboxRemove(clientNonce);
    } catch (e) {
      set({ error: String(e) });
      return;
    }
    set((s) => ({
      outboxByChannel: {
        ...s.outboxByChannel,
        [channelId]: (s.outboxByChannel[channelId] ?? []).filter(
          (o) => o.client_nonce !== clientNonce,
        ),
      },
    }));
  },

  flushOutbox: async () => {
    const pending = await outboxList().catch(() => [] as OutboxMessageDto[]);
    for (const item of pending) {
      if (item.status !== "failed") await get().retryOutbox(item);
    }
  },

  editMessage: async (channelId, messageId, content) => {
    const updated = await messagesEdit(channelId, messageId, content);
    set((s) => ({
      messagesByChannel: {
        ...s.messagesByChannel,
        [channelId]: upsertMessage(s.messagesByChannel[channelId] ?? [], updated),
      },
    }));
  },

  deleteMessage: async (channelId, messageId) => {
    await messagesDelete(channelId, messageId);
    set((s) => ({
      messagesByChannel: {
        ...s.messagesByChannel,
        [channelId]: (s.messagesByChannel[channelId] ?? []).filter((m) => m.id !== messageId),
      },
    }));
  },

  toggleReaction: async (channelId, messageId, emoji, reactedByMe) => {
    if (reactedByMe) {
      await messagesRemoveReaction(channelId, messageId, emoji);
    } else {
      await messagesAddReaction(channelId, messageId, emoji);
    }
  },

  sendTyping: async (channelId) => {
    await messagesSendTyping(channelId).catch(() => {});
  },

  markRead: async (channelId, lastReadMsgId) => {
    const rs = await channelsMarkRead(channelId, lastReadMsgId);
    set((s) => ({
      readStatesByChannel: { ...s.readStatesByChannel, [channelId]: rs },
      dms: s.dms.map((dm) =>
        dm.channel_id === channelId ? { ...dm, unread_count: rs.unread_count } : dm,
      ),
    }));
  },

  fetchReadStates: async () => {
    const states = await readStatesList();
    const map: Record<string, ReadStateDto> = {};
    for (const rs of states) {
      map[rs.channel_id] = rs;
    }
    set({ readStatesByChannel: map });
  },

  fetchDms: async () => {
    const dms = await dmsList();
    set({ dms });
    return dms;
  },

  openDm: async (target) => {
    const dm = await dmsOpen(target);
    set((s) => {
      const exists = s.dms.some((d) => d.channel_id === dm.channel_id);
      return { dms: exists ? s.dms : [dm, ...s.dms] };
    });
    return dm;
  },

  applyGatewayEvent: (event, currentUserId) => {
    switch (event.t) {
      case "MESSAGE_CREATE": {
        const msg = event.d;
        set((s) => {
          const nextTyping = (s.typingByChannel[msg.channel_id] ?? []).filter(
            (t) => t.user_id !== msg.author_id,
          );
          if (msg.thread_root_id) {
            const rootId = msg.thread_root_id;
            const existingThread = s.threadMessagesByRootId[rootId] ?? [];
            const alreadyInThread = existingThread.some(
              (m) =>
                m.id === msg.id ||
                (msg.client_nonce != null && m.client_nonce === msg.client_nonce),
            );
            const nextChannelMsgs = (s.messagesByChannel[msg.channel_id] ?? []).map((m) =>
              m.id === rootId && !alreadyInThread
                ? {
                    ...m,
                    thread_reply_count: (m.thread_reply_count ?? 0) + 1,
                    thread_last_reply_at: msg.created_at,
                  }
                : m,
            );
            return {
              messagesByChannel: { ...s.messagesByChannel, [msg.channel_id]: nextChannelMsgs },
              threadMessagesByRootId: {
                ...s.threadMessagesByRootId,
                [rootId]: upsertMessage(existingThread, msg),
              },
              typingByChannel: { ...s.typingByChannel, [msg.channel_id]: nextTyping },
            };
          }
          const existingList = s.messagesByChannel[msg.channel_id] ?? [];
          const nextDms = s.dms.map((dm) =>
            dm.channel_id === msg.channel_id
              ? {
                  ...dm,
                  last_message_id: msg.id,
                  last_message_preview: msg.content.slice(0, 120),
                  last_message_at: msg.created_at,
                }
              : dm,
          );
          return {
            messagesByChannel: {
              ...s.messagesByChannel,
              [msg.channel_id]: upsertMessage(existingList, msg),
            },
            typingByChannel: {
              ...s.typingByChannel,
              [msg.channel_id]: nextTyping,
            },
            dms: nextDms,
          };
        });
        break;
      }
      case "MESSAGE_PIN_UPDATE": {
        const { channel_id, message_id, pinned_at, pinned_by } = event.d;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channel_id]: (s.messagesByChannel[channel_id] ?? []).map((m) =>
              m.id === message_id ? { ...m, pinned_at, pinned_by } : m,
            ),
          },
          pinsByChannel: pinned_at
            ? s.pinsByChannel
            : {
                ...s.pinsByChannel,
                [channel_id]: (s.pinsByChannel[channel_id] ?? []).filter(
                  (m) => m.id !== message_id,
                ),
              },
        }));
        break;
      }
      case "COMMUNITY_EMOJIS_UPDATE": {
        void useEmojiStore.getState().loadCommunityEmojis(event.d.community_id);
        break;
      }
      case "MESSAGE_UPDATE": {
        const msg = event.d;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [msg.channel_id]: upsertMessage(s.messagesByChannel[msg.channel_id] ?? [], msg),
          },
        }));
        break;
      }
      case "MESSAGE_DELETE": {
        const { id, channel_id } = event.d;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channel_id]: (s.messagesByChannel[channel_id] ?? []).filter((m) => m.id !== id),
          },
        }));
        break;
      }
      case "REACTION_ADD": {
        const { channel_id, message_id, user_id, emoji } = event.d;
        const isMe = currentUserId != null && user_id === currentUserId;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channel_id]: (s.messagesByChannel[channel_id] ?? []).map((m) => {
              if (m.id !== message_id) return m;
              const existing = m.reactions.find((r) => r.emoji === emoji);
              if (existing) {
                return {
                  ...m,
                  reactions: m.reactions.map((r) =>
                    r.emoji === emoji
                      ? { ...r, count: r.count + 1, reacted_by_me: r.reacted_by_me || isMe }
                      : r,
                  ),
                };
              }
              return {
                ...m,
                reactions: [...m.reactions, { emoji, count: 1, reacted_by_me: isMe }],
              };
            }),
          },
        }));
        break;
      }
      case "REACTION_REMOVE": {
        const { channel_id, message_id, user_id, emoji } = event.d;
        const isMe = currentUserId != null && user_id === currentUserId;
        set((s) => ({
          messagesByChannel: {
            ...s.messagesByChannel,
            [channel_id]: (s.messagesByChannel[channel_id] ?? []).map((m) => {
              if (m.id !== message_id) return m;
              return {
                ...m,
                reactions: m.reactions
                  .map((r) =>
                    r.emoji === emoji
                      ? {
                          ...r,
                          count: Math.max(0, r.count - 1),
                          reacted_by_me: isMe ? false : r.reacted_by_me,
                        }
                      : r,
                  )
                  .filter((r) => r.count > 0),
              };
            }),
          },
        }));
        break;
      }
      case "TYPING_START": {
        const { channel_id, user_id, display_name, expires_in_ms } = event.d;
        if (currentUserId && user_id === currentUserId) break;
        const expiresAt = Date.now() + expires_in_ms;
        set((s) => {
          const filtered = (s.typingByChannel[channel_id] ?? []).filter(
            (t) => t.user_id !== user_id,
          );
          return {
            typingByChannel: {
              ...s.typingByChannel,
              [channel_id]: [...filtered, { user_id, display_name, expires_at: expiresAt }],
            },
          };
        });
        break;
      }
      case "CHANNEL_READ_UPDATE": {
        const { channel_id, last_read_msg_id, unread_count, mention_count } = event.d;
        set((s) => ({
          readStatesByChannel: {
            ...s.readStatesByChannel,
            [channel_id]: { channel_id, last_read_msg_id, unread_count, mention_count },
          },
          dms: s.dms.map((dm) => (dm.channel_id === channel_id ? { ...dm, unread_count } : dm)),
        }));
        break;
      }
      case "DM_CREATE": {
        const dm = event.d;
        set((s) => {
          const exists = s.dms.some((d) => d.channel_id === dm.channel_id);
          return { dms: exists ? s.dms : [dm, ...s.dms] };
        });
        break;
      }
      case "PRESENCE_UPDATE": {
        const { user_id, status } = event.d;
        set((s) => ({
          dms: s.dms.map((dm) =>
            dm.peer_user_id === user_id ? { ...dm, peer_status: status } : dm,
          ),
        }));
        break;
      }
      default:
        break;
    }
  },

  setGatewayStatus: (payload) => {
    set({
      gatewayStatus: payload.status,
      gatewayDetail: payload.detail ?? null,
      resyncRequired: payload.resync_required,
    });
  },

  pruneExpiredTyping: () => {
    const now = Date.now();
    set((s) => {
      if (!Object.values(s.typingByChannel).some((list) => list.some((t) => t.expires_at <= now)))
        return s;
      const next: Record<string, TypingUser[]> = {};
      for (const [channelId, list] of Object.entries(s.typingByChannel)) {
        const active = list.filter((t) => t.expires_at > now);
        if (active.length > 0) {
          next[channelId] = active;
        }
      }
      return { typingByChannel: next };
    });
  },

  syncAuthorProfile: (profile) =>
    set((s) => {
      let changed = false;
      const nextByChannel: Record<string, MessageDto[]> = {};
      for (const [cid, list] of Object.entries(s.messagesByChannel)) {
        const hasAuthor = list.some((m) => m.author_id === profile.id);
        if (!hasAuthor) {
          nextByChannel[cid] = list;
          continue;
        }
        changed = true;
        nextByChannel[cid] = list.map((m) =>
          m.author_id === profile.id
            ? {
                ...m,
                author_display_name: profile.display_name,
                author_avatar_key: profile.avatar_key ?? undefined,
              }
            : m,
        );
      }
      return changed ? { messagesByChannel: nextByChannel } : s;
    }),

  reset: () => {
    latestLoad.clear();
    set({
      historyFailure: null,
      messagesByChannel: {},
      hasMoreByChannel: {},
      outboxByChannel: {},
      dms: [],
      readStatesByChannel: {},
      typingByChannel: {},
      pinsByChannel: {},
      activeThreadChannelId: null,
      activeThreadRootId: null,
      threadRootById: {},
      threadMessagesByRootId: {},
      threadLoading: false,
      searchResults: [],
      searchQueryActive: "",
      searchLoading: false,
      highlightedMessageId: null,
      highlightOrigin: null,
      offlineChannel: null,
      gatewayStatus: "disconnected",
      gatewayDetail: null,
      resyncRequired: false,
      loadingChannelId: null,
      error: null,
    });
  },
}));

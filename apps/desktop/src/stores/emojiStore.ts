import { create } from "zustand";

import {
  type CommunityEmojiDto,
  emojisDelete,
  emojisFetchImage,
  emojisList,
  emojisUpload,
  isTauriRuntime,
} from "../lib/ipc";

interface EmojiState {
  emojisByCommunity: Record<string, CommunityEmojiDto[]>;
  imageDataUrlById: Record<string, string>;
  loadingCommunityId: string | null;

  loadCommunityEmojis: (communityId: string) => Promise<void>;
  uploadEmoji: (
    communityId: string,
    name: string,
    fileName: string,
    bytes: Uint8Array,
  ) => Promise<CommunityEmojiDto>;
  deleteEmoji: (communityId: string, emojiId: string) => Promise<void>;
  ensureEmojiImage: (emojiId: string) => Promise<void>;
  reset: () => void;
}

const inflightFetches = new Set<string>();

export const useEmojiStore = create<EmojiState>((set, get) => ({
  emojisByCommunity: {},
  imageDataUrlById: {},
  loadingCommunityId: null,

  loadCommunityEmojis: async (communityId) => {
    if (!isTauriRuntime() || !communityId) return;
    set({ loadingCommunityId: communityId });
    try {
      const list = await emojisList(communityId);
      set((s) => ({
        loadingCommunityId: null,
        emojisByCommunity: { ...s.emojisByCommunity, [communityId]: list },
      }));
      for (const item of list) {
        void get().ensureEmojiImage(item.id);
      }
    } catch {
      set({ loadingCommunityId: null });
    }
  },

  uploadEmoji: async (communityId, name, fileName, bytes) => {
    const created = await emojisUpload(communityId, name, fileName, bytes);
    set((s) => ({
      emojisByCommunity: {
        ...s.emojisByCommunity,
        [communityId]: [...(s.emojisByCommunity[communityId] ?? []), created],
      },
    }));
    void get().ensureEmojiImage(created.id);
    return created;
  },

  deleteEmoji: async (communityId, emojiId) => {
    await emojisDelete(communityId, emojiId);
    set((s) => ({
      emojisByCommunity: {
        ...s.emojisByCommunity,
        [communityId]: (s.emojisByCommunity[communityId] ?? []).filter((e) => e.id !== emojiId),
      },
    }));
  },

  ensureEmojiImage: async (emojiId) => {
    if (!isTauriRuntime() || get().imageDataUrlById[emojiId] || inflightFetches.has(emojiId)) {
      return;
    }
    inflightFetches.add(emojiId);
    try {
      const data = await emojisFetchImage(emojiId);
      const url = `data:${data.mime_type};base64,${data.base64_data}`;
      set((s) => ({
        imageDataUrlById: { ...s.imageDataUrlById, [emojiId]: url },
      }));
    } catch {
      // Ignore transient fetch errors
    } finally {
      inflightFetches.delete(emojiId);
    }
  },

  reset: () => set({ emojisByCommunity: {}, imageDataUrlById: {}, loadingCommunityId: null }),
}));

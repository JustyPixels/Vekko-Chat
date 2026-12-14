import { create } from "zustand";

import {
  type AuditLogEntryDto,
  auditLogsList,
  bansList,
  categoriesCreate,
  categoriesDelete,
  categoriesUpdate,
  type ChannelOrderItem,
  channelsCreate,
  channelsDelete,
  channelsReorder,
  channelsUpdate,
  communitiesCreate,
  communitiesDelete,
  communitiesDeleteMedia,
  communitiesGet,
  communitiesLeave,
  communitiesList,
  communitiesUpdate,
  communitiesUploadMedia,
  type CommunityBanDto,
  type CommunityDetails,
  type CommunitySummary,
  formatError,
  type InviteDto,
  invitesCreate,
  invitesJoin,
  invitesList,
  membersAssignRole,
  membersBan,
  membersKick,
  membersRemoveRole,
  membersTimeout,
  membersUnban,
  rolesCreate,
  rolesDelete,
  rolesUpdate,
} from "../lib/ipc";

interface CommunityState {
  communities: CommunitySummary[];
  detailsById: Record<string, CommunityDetails>;
  invitesByCommunity: Record<string, InviteDto[]>;
  bansByCommunity: Record<string, CommunityBanDto[]>;
  auditLogsByCommunity: Record<string, AuditLogEntryDto[]>;
  loading: boolean;
  error: string | null;

  fetchCommunities: () => Promise<CommunitySummary[]>;
  loadCommunityDetails: (communityId: string) => Promise<CommunityDetails>;
  createCommunity: (name: string, description?: string) => Promise<CommunityDetails>;
  updateCommunity: (
    communityId: string,
    patch: { name?: string; description?: string },
  ) => Promise<CommunityDetails>;
  uploadCommunityMedia: (
    communityId: string,
    kind: "icon" | "banner",
    fileName: string,
    bytes: Uint8Array,
  ) => Promise<CommunityDetails>;
  deleteCommunityMedia: (communityId: string, kind: "icon" | "banner") => Promise<CommunityDetails>;
  deleteCommunity: (communityId: string) => Promise<void>;
  leaveCommunity: (communityId: string) => Promise<void>;
  createCategory: (communityId: string, name: string) => Promise<void>;
  updateCategory: (
    communityId: string,
    categoryId: string,
    patch: { name?: string; position?: number },
  ) => Promise<void>;
  deleteCategory: (communityId: string, categoryId: string) => Promise<void>;
  createChannel: (
    communityId: string,
    name: string,
    kind: "text" | "voice",
    topic?: string,
    categoryId?: string | null,
    slowmodeSeconds?: number,
  ) => Promise<void>;
  updateChannel: (
    communityId: string,
    channelId: string,
    patch: {
      name?: string;
      topic?: string;
      position?: number;
      category_id?: string | null;
      clear_category?: boolean;
      slowmode_seconds?: number;
    },
  ) => Promise<void>;
  reorderChannels: (communityId: string, items: ChannelOrderItem[]) => Promise<void>;
  deleteChannel: (communityId: string, channelId: string) => Promise<void>;
  createRole: (communityId: string, name: string, permissions: number) => Promise<void>;
  updateRole: (
    communityId: string,
    roleId: string,
    patch: { name?: string; permissions?: number },
  ) => Promise<void>;
  deleteRole: (communityId: string, roleId: string) => Promise<void>;
  toggleMemberRole: (
    communityId: string,
    userId: string,
    roleId: string,
    assign: boolean,
  ) => Promise<void>;
  kickMember: (communityId: string, userId: string) => Promise<void>;
  fetchBans: (communityId: string) => Promise<void>;
  banMember: (communityId: string, userId: string, reason?: string) => Promise<void>;
  unbanMember: (communityId: string, userId: string) => Promise<void>;
  timeoutMember: (
    communityId: string,
    userId: string,
    durationSeconds?: number | null,
    reason?: string,
  ) => Promise<void>;
  fetchAuditLogs: (communityId: string, action?: string) => Promise<void>;
  fetchInvites: (communityId: string) => Promise<void>;
  createInvite: (communityId: string, maxUses?: number) => Promise<InviteDto>;
  joinByInvite: (code: string) => Promise<CommunityDetails>;
  syncMemberProfile: (profile: import("../lib/ipc").UserProfile) => void;
  reset: () => void;
}

export const useCommunityStore = create<CommunityState>((set, get) => ({
  communities: [],
  detailsById: {},
  invitesByCommunity: {},
  bansByCommunity: {},
  auditLogsByCommunity: {},
  loading: false,
  error: null,

  fetchCommunities: async () => {
    set({ loading: true, error: null });
    try {
      const list = await communitiesList();
      set({ communities: list, loading: false });
      return list;
    } catch (err) {
      const msg = formatError(err, "Failed to load communities.");
      set({ loading: false, error: msg });
      throw err;
    }
  },

  loadCommunityDetails: async (communityId) => {
    const details = await communitiesGet(communityId);
    set((state) => ({
      detailsById: { ...state.detailsById, [communityId]: details },
      communities: state.communities.map((c) => (c.id === communityId ? details.community : c)),
    }));
    return details;
  },

  createCommunity: async (name, description) => {
    const details = await communitiesCreate({ name, description });
    set((state) => ({
      communities: [...state.communities, details.community],
      detailsById: { ...state.detailsById, [details.community.id]: details },
    }));
    return details;
  },

  updateCommunity: async (communityId, patch) => {
    const details = await communitiesUpdate(communityId, patch);
    set((state) => ({
      communities: state.communities.map((c) => (c.id === communityId ? details.community : c)),
      detailsById: { ...state.detailsById, [communityId]: details },
    }));
    return details;
  },

  uploadCommunityMedia: async (communityId, kind, fileName, bytes) => {
    const details = await communitiesUploadMedia(communityId, kind, fileName, bytes);
    set((state) => ({
      communities: state.communities.map((c) => (c.id === communityId ? details.community : c)),
      detailsById: { ...state.detailsById, [communityId]: details },
    }));
    return details;
  },

  deleteCommunityMedia: async (communityId, kind) => {
    const details = await communitiesDeleteMedia(communityId, kind);
    set((state) => ({
      communities: state.communities.map((c) => (c.id === communityId ? details.community : c)),
      detailsById: { ...state.detailsById, [communityId]: details },
    }));
    return details;
  },

  deleteCommunity: async (communityId) => {
    await communitiesDelete(communityId);
    set((state) => {
      const nextDetails = { ...state.detailsById };
      delete nextDetails[communityId];
      return {
        communities: state.communities.filter((c) => c.id !== communityId),
        detailsById: nextDetails,
      };
    });
  },

  leaveCommunity: async (communityId) => {
    await communitiesLeave(communityId);
    set((state) => {
      const nextDetails = { ...state.detailsById };
      delete nextDetails[communityId];
      return {
        communities: state.communities.filter((c) => c.id !== communityId),
        detailsById: nextDetails,
      };
    });
  },

  createCategory: async (communityId, name) => {
    await categoriesCreate(communityId, name);
    await get().loadCommunityDetails(communityId);
  },

  updateCategory: async (communityId, categoryId, patch) => {
    await categoriesUpdate(categoryId, patch);
    await get().loadCommunityDetails(communityId);
  },

  deleteCategory: async (communityId, categoryId) => {
    await categoriesDelete(categoryId);
    await get().loadCommunityDetails(communityId);
  },

  createChannel: async (communityId, name, kind, topic, categoryId, slowmodeSeconds) => {
    await channelsCreate(communityId, {
      name,
      kind,
      topic,
      category_id: categoryId ?? null,
      slowmode_seconds: slowmodeSeconds,
    });
    await get().loadCommunityDetails(communityId);
  },

  updateChannel: async (communityId, channelId, patch) => {
    await channelsUpdate(channelId, patch);
    await get().loadCommunityDetails(communityId);
  },

  reorderChannels: async (communityId, items) => {
    await channelsReorder(communityId, items);
    await get().loadCommunityDetails(communityId);
  },

  deleteChannel: async (communityId, channelId) => {
    await channelsDelete(channelId);
    await get().loadCommunityDetails(communityId);
  },

  createRole: async (communityId, name, permissions) => {
    await rolesCreate(communityId, { name, permissions });
    await get().loadCommunityDetails(communityId);
  },

  updateRole: async (communityId, roleId, patch) => {
    await rolesUpdate(roleId, patch);
    await get().loadCommunityDetails(communityId);
  },

  deleteRole: async (communityId, roleId) => {
    await rolesDelete(roleId);
    await get().loadCommunityDetails(communityId);
  },

  toggleMemberRole: async (communityId, userId, roleId, assign) => {
    if (assign) {
      await membersAssignRole(communityId, userId, roleId);
    } else {
      await membersRemoveRole(communityId, userId, roleId);
    }
    await get().loadCommunityDetails(communityId);
  },

  kickMember: async (communityId, userId) => {
    await membersKick(communityId, userId);
    await get().loadCommunityDetails(communityId);
  },

  fetchBans: async (communityId) => {
    const list = await bansList(communityId);
    set((state) => ({
      bansByCommunity: { ...state.bansByCommunity, [communityId]: list },
    }));
  },

  banMember: async (communityId, userId, reason) => {
    await membersBan(communityId, userId, reason);
    await Promise.all([get().loadCommunityDetails(communityId), get().fetchBans(communityId)]);
  },

  unbanMember: async (communityId, userId) => {
    await membersUnban(communityId, userId);
    await get().fetchBans(communityId);
  },

  timeoutMember: async (communityId, userId, durationSeconds, reason) => {
    await membersTimeout(communityId, userId, durationSeconds, reason);
    await get().loadCommunityDetails(communityId);
  },

  fetchAuditLogs: async (communityId, action) => {
    const list = await auditLogsList(communityId, action);
    set((state) => ({
      auditLogsByCommunity: { ...state.auditLogsByCommunity, [communityId]: list },
    }));
  },

  fetchInvites: async (communityId) => {
    const list = await invitesList(communityId);
    set((state) => ({
      invitesByCommunity: { ...state.invitesByCommunity, [communityId]: list },
    }));
  },

  createInvite: async (communityId, maxUses) => {
    const invite = await invitesCreate(communityId, { max_uses: maxUses });
    set((state) => ({
      invitesByCommunity: {
        ...state.invitesByCommunity,
        [communityId]: [invite, ...(state.invitesByCommunity[communityId] ?? [])],
      },
    }));
    return invite;
  },

  joinByInvite: async (code) => {
    const details = await invitesJoin(code);
    set((state) => {
      const exists = state.communities.some((c) => c.id === details.community.id);
      return {
        communities: exists
          ? state.communities.map((c) => (c.id === details.community.id ? details.community : c))
          : [...state.communities, details.community],
        detailsById: { ...state.detailsById, [details.community.id]: details },
      };
    });
    return details;
  },

  syncMemberProfile: (profile) =>
    set((state) => {
      let changed = false;
      const nextDetails: Record<string, CommunityDetails> = {};
      for (const [cid, details] of Object.entries(state.detailsById)) {
        const hasMember = details.members.some((m) => m.user_id === profile.id);
        if (!hasMember) {
          nextDetails[cid] = details;
          continue;
        }
        changed = true;
        nextDetails[cid] = {
          ...details,
          members: details.members.map((m) =>
            m.user_id === profile.id
              ? {
                  ...m,
                  username: profile.username,
                  tag: profile.tag ?? m.tag,
                  display_name: profile.display_name,
                  avatar_key: profile.avatar_key ?? undefined,
                  banner_key: profile.banner_key ?? undefined,
                  bio: profile.bio ?? undefined,
                  profile_style: profile.profile_style ?? m.profile_style,
                }
              : m,
          ),
        };
      }
      return changed ? { detailsById: nextDetails } : state;
    }),

  reset: () =>
    set({
      communities: [],
      detailsById: {},
      invitesByCommunity: {},
      bansByCommunity: {},
      auditLogsByCommunity: {},
      error: null,
    }),
}));

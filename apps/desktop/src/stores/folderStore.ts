import { create } from "zustand";

export type FolderIconId =
  "folder" | "gamepad" | "code" | "music" | "sparkles" | "shield" | "globe" | "users";

export interface CommunityFolder {
  id: string;
  name: string;
  color: string;
  icon: FolderIconId;
  communityIds: string[];
  collapsed: boolean;
}

const STORAGE_KEY = "vox.server_folders.v1";

function loadFolders(): CommunityFolder[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CommunityFolder[]) : [];
  } catch {
    return [];
  }
}

function saveFolders(folders: CommunityFolder[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(folders));
  } catch {
    // Ignore storage quota errors
  }
}

interface FolderState {
  folders: CommunityFolder[];
  createFolder: (opts: {
    name: string;
    color: string;
    icon: FolderIconId;
    initialCommunityId?: string;
  }) => string;
  updateFolder: (
    id: string,
    patch: Partial<Pick<CommunityFolder, "name" | "color" | "icon">>,
  ) => void;
  deleteFolder: (id: string) => void;
  toggleFolder: (id: string) => void;
  addCommunityToFolder: (folderId: string, communityId: string) => void;
  removeCommunityFromFolder: (communityId: string) => void;
}

export const useFolderStore = create<FolderState>((set, get) => ({
  folders: loadFolders(),

  createFolder: ({ name, color, icon, initialCommunityId }) => {
    const id = `folder-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const cleaned = get().folders.map((f) =>
      initialCommunityId
        ? { ...f, communityIds: f.communityIds.filter((cid) => cid !== initialCommunityId) }
        : f,
    );
    const next: CommunityFolder[] = [
      ...cleaned,
      {
        id,
        name: name.trim() || "Folder",
        color: color || "#585be8",
        icon,
        communityIds: initialCommunityId ? [initialCommunityId] : [],
        collapsed: false,
      },
    ];
    saveFolders(next);
    set({ folders: next });
    return id;
  },

  updateFolder: (id, patch) => {
    const next = get().folders.map((f) =>
      f.id === id
        ? {
            ...f,
            ...(patch.name !== undefined ? { name: patch.name.trim() || f.name } : {}),
            ...(patch.color !== undefined ? { color: patch.color } : {}),
            ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
          }
        : f,
    );
    saveFolders(next);
    set({ folders: next });
  },

  deleteFolder: (id) => {
    const next = get().folders.filter((f) => f.id !== id);
    saveFolders(next);
    set({ folders: next });
  },

  toggleFolder: (id) => {
    const next = get().folders.map((f) => (f.id === id ? { ...f, collapsed: !f.collapsed } : f));
    saveFolders(next);
    set({ folders: next });
  },

  addCommunityToFolder: (folderId, communityId) => {
    const next = get().folders.map((f) => {
      const without = f.communityIds.filter((cid) => cid !== communityId);
      if (f.id === folderId) {
        return { ...f, communityIds: [...without, communityId], collapsed: false };
      }
      return { ...f, communityIds: without };
    });
    saveFolders(next);
    set({ folders: next });
  },

  removeCommunityFromFolder: (communityId) => {
    const next = get().folders.map((f) => ({
      ...f,
      communityIds: f.communityIds.filter((cid) => cid !== communityId),
    }));
    saveFolders(next);
    set({ folders: next });
  },
}));

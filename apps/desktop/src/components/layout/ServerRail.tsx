import { useState } from "react";
import {
  Code2,
  Folder,
  FolderOpen,
  FolderPlus,
  Gamepad2,
  Globe,
  Music,
  Pencil,
  Plus,
  Shield,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";

import { useCommunityMediaUrl } from "../../lib/communityMedia";
import type { CommunitySummary } from "../../lib/ipc";
import { PREVIEW_COMMUNITIES, PREVIEW_DMS } from "../../mock/previewData";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { type CommunityFolder, type FolderIconId, useFolderStore } from "../../stores/folderStore";
import { useUiStore } from "../../stores/uiStore";
import { VekkoLogo } from "../VekkoLogo";
import {
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  Input,
  Modal,
  ServerIcon,
  Tooltip,
} from "../ui";

const FOLDER_ICONS: { id: FolderIconId; label: string; Icon: typeof Folder }[] = [
  { id: "folder", label: "Folder", Icon: Folder },
  { id: "gamepad", label: "Gaming", Icon: Gamepad2 },
  { id: "code", label: "Dev", Icon: Code2 },
  { id: "music", label: "Music", Icon: Music },
  { id: "sparkles", label: "Creative", Icon: Sparkles },
  { id: "shield", label: "Private", Icon: Shield },
  { id: "globe", label: "Global", Icon: Globe },
  { id: "users", label: "Friends", Icon: Users },
];

const FOLDER_COLORS = ["#585be8", "#10b981", "#f59e0b", "#f43f5e", "#06b6d4", "#a855f7"];

function renderFolderGlyph(icon: FolderIconId, collapsed: boolean, color: string) {
  if (!collapsed && icon === "folder") {
    return <FolderOpen className="h-5 w-5" style={{ color }} />;
  }
  const found = FOLDER_ICONS.find((entry) => entry.id === icon);
  const Icon = found?.Icon ?? Folder;
  return <Icon className="h-5 w-5" style={{ color }} />;
}

function LiveCommunityRailIcon({
  community,
  active,
  onSelect,
}: {
  community: CommunitySummary;
  active: boolean;
  onSelect: () => void;
}) {
  const iconUrl = useCommunityMediaUrl(community.id, "icon", community.icon_key);
  return (
    <ServerIcon
      name={community.name}
      initials={community.name.slice(0, 2).toUpperCase()}
      imageUrl={iconUrl}
      active={active}
      onClick={onSelect}
    />
  );
}

export function ServerRail() {
  const { user } = useAuthStore();
  const { communities, loadCommunityDetails } = useCommunityStore();
  const { activeScope, selectHome, selectCommunity, selectChannel, setAddCommunityModalOpen } =
    useUiStore();
  const {
    folders,
    createFolder,
    updateFolder,
    deleteFolder,
    toggleFolder,
    addCommunityToFolder,
    removeCommunityFromFolder,
  } = useFolderStore();

  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<CommunityFolder | null>(null);
  const [pendingCommunityId, setPendingCommunityId] = useState<string | undefined>(undefined);
  const [folderName, setFolderName] = useState("New Folder");
  const [folderColor, setFolderColor] = useState("#585be8");
  const [folderIcon, setFolderIcon] = useState<FolderIconId>("folder");

  const totalUnreadDms = user ? 0 : PREVIEW_DMS.reduce((acc, dm) => acc + dm.unreadCount, 0);

  const handleSelectServerCommunity = (id: string) => {
    selectCommunity(id);
    void loadCommunityDetails(id)
      .then((details) => {
        if (details.channels[0]) {
          selectChannel(details.channels[0].id);
        }
      })
      .catch(() => {});
  };

  const openCreateFolderModal = (initialCommunityId?: string) => {
    setEditingFolder(null);
    setPendingCommunityId(initialCommunityId);
    setFolderName("New Folder");
    setFolderColor("#585be8");
    setFolderIcon("folder");
    setFolderModalOpen(true);
  };

  const openEditFolderModal = (folder: CommunityFolder) => {
    setEditingFolder(folder);
    setPendingCommunityId(undefined);
    setFolderName(folder.name);
    setFolderColor(folder.color);
    setFolderIcon(folder.icon);
    setFolderModalOpen(true);
  };

  const allItems = user
    ? communities.map((c) => ({ kind: "live" as const, id: c.id, data: c }))
    : PREVIEW_COMMUNITIES.map((c) => ({ kind: "preview" as const, id: c.id, data: c }));

  const folderedIds = new Set(folders.flatMap((f) => f.communityIds));
  const ungroupedItems = allItems.filter((item) => !folderedIds.has(item.id));

  const renderCommunityWithMenu = (item: (typeof allItems)[number], inFolderId?: string) => {
    const iconEl =
      item.kind === "live" ? (
        <LiveCommunityRailIcon
          community={item.data}
          active={activeScope === item.id}
          onSelect={() => handleSelectServerCommunity(item.id)}
        />
      ) : (
        <ServerIcon
          name={item.data.name}
          initials={item.data.initials}
          accentColor={item.data.accentColor}
          active={activeScope === item.id}
          unreadCount={item.data.unreadCount}
          hasUnread={item.data.hasUnread}
          onClick={() => selectCommunity(item.id)}
        />
      );

    return (
      <ContextMenu
        key={item.id}
        items={
          <>
            <ContextMenuItem
              icon={<FolderPlus className="h-3.5 w-3.5" />}
              onSelect={() => openCreateFolderModal(item.id)}
            >
              New Folder with Server
            </ContextMenuItem>
            {folders
              .filter((f) => f.id !== inFolderId)
              .map((f) => (
                <ContextMenuItem
                  key={f.id}
                  icon={<Folder className="h-3.5 w-3.5" style={{ color: f.color }} />}
                  onSelect={() => addCommunityToFolder(f.id, item.id)}
                >
                  Move to {f.name}
                </ContextMenuItem>
              ))}
            {inFolderId && (
              <>
                <ContextMenuSeparator />
                <ContextMenuItem
                  destructive
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  onSelect={() => removeCommunityFromFolder(item.id)}
                >
                  Remove from Folder
                </ContextMenuItem>
              </>
            )}
          </>
        }
      >
        <div className="w-full">{iconEl}</div>
      </ContextMenu>
    );
  };

  return (
    <nav
      aria-label="Communities and Home"
      className="flex w-[68px] shrink-0 flex-col items-center gap-2.5 border-r border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] py-3 overflow-y-auto"
    >
      <ServerIcon
        name="Home & Direct Messages"
        active={activeScope === "home"}
        unreadCount={totalUnreadDms}
        onClick={() => selectHome()}
        icon={<VekkoLogo variant="mark" className="h-7 w-7" />}
      />

      <div className="h-px w-8 bg-[var(--vekko-border-subtle)]" />

      <div className="flex w-full flex-col items-center gap-2">
        {folders.map((folder) => {
          const members = folder.communityIds
            .map((cid) => allItems.find((item) => item.id === cid))
            .filter((item): item is (typeof allItems)[number] => Boolean(item));
          const hasActive = members.some((m) => m.id === activeScope);

          return (
            <div
              key={folder.id}
              className={
                folder.collapsed
                  ? "flex w-full flex-col items-center"
                  : "relative flex w-full flex-col items-center gap-2 py-1.5"
              }
            >
              {!folder.collapsed && (
                <div
                  aria-hidden="true"
                  style={{
                    backgroundColor: `${folder.color}18`,
                    borderColor: `${folder.color}55`,
                  }}
                  className="pointer-events-none absolute inset-y-0 left-1.5 right-1.5 rounded-2xl border"
                />
              )}
              <ContextMenu
                items={
                  <>
                    <ContextMenuItem
                      icon={<Pencil className="h-3.5 w-3.5" />}
                      onSelect={() => openEditFolderModal(folder)}
                    >
                      Edit Folder
                    </ContextMenuItem>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      destructive
                      icon={<Trash2 className="h-3.5 w-3.5" />}
                      onSelect={() => deleteFolder(folder.id)}
                    >
                      Delete Folder
                    </ContextMenuItem>
                  </>
                }
              >
                <div>
                  <Tooltip content={`${folder.name} (${members.length})`} side="right">
                    <button
                      type="button"
                      aria-label={`Toggle folder ${folder.name}`}
                      aria-expanded={!folder.collapsed}
                      onClick={() => toggleFolder(folder.id)}
                      style={{
                        backgroundColor: `${folder.color}24`,
                        borderColor: hasActive ? folder.color : `${folder.color}66`,
                      }}
                      className="relative flex h-11 w-11 items-center justify-center rounded-[16px] border transition-transform hover:scale-105 cursor-pointer"
                    >
                      {renderFolderGlyph(folder.icon, folder.collapsed, folder.color)}
                      {members.length > 0 && (
                        <span
                          style={{ backgroundColor: folder.color }}
                          className="absolute -bottom-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-bold text-white"
                        >
                          {members.length}
                        </span>
                      )}
                    </button>
                  </Tooltip>
                </div>
              </ContextMenu>

              {!folder.collapsed && members.map((m) => renderCommunityWithMenu(m, folder.id))}
            </div>
          );
        })}

        {ungroupedItems.map((item) => renderCommunityWithMenu(item))}
      </div>

      <div className="mt-1 flex flex-col items-center gap-2">
        <Tooltip content="New Server Folder" side="right">
          <button
            type="button"
            aria-label="Create Server Folder"
            onClick={() => openCreateFolderModal()}
            className="flex h-11 w-11 items-center justify-center rounded-[22px] hover:rounded-[14px] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] text-[var(--vekko-text-secondary)] hover:border-[var(--vekko-accent)] hover:text-[var(--vekko-accent)] transition-[background-color,border-color,color,border-radius] cursor-pointer"
          >
            <FolderPlus className="h-5 w-5" />
          </button>
        </Tooltip>

        <Tooltip content="Create or Join Community" side="right">
          <button
            type="button"
            aria-label="Add or Join Community"
            onClick={() => setAddCommunityModalOpen(true)}
            className="flex h-11 w-11 items-center justify-center rounded-[22px] hover:rounded-[14px] border border-dashed border-[var(--vekko-border-strong)] bg-[var(--vekko-bg-elevated)] text-[var(--vekko-accent)] hover:border-[var(--vekko-accent)] hover:bg-[var(--vekko-accent-subtle)] transition-[background-color,border-color,color,border-radius] cursor-pointer"
          >
            <Plus className="h-5 w-5" />
          </button>
        </Tooltip>
      </div>

      <Modal
        open={folderModalOpen}
        onOpenChange={setFolderModalOpen}
        title={editingFolder ? "Edit Server Folder" : "Create Server Folder"}
        description="Group communities together with a custom color and icon."
        className="max-w-sm"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (editingFolder) {
              updateFolder(editingFolder.id, {
                name: folderName,
                color: folderColor,
                icon: folderIcon,
              });
            } else {
              createFolder({
                name: folderName,
                color: folderColor,
                icon: folderIcon,
                initialCommunityId: pendingCommunityId,
              });
            }
            setFolderModalOpen(false);
          }}
          className="space-y-4"
        >
          <Input
            label="Folder Name"
            value={folderName}
            onChange={(e) => setFolderName(e.target.value)}
            maxLength={32}
            placeholder="Gaming, Work, Friends..."
          />

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[var(--vekko-text-secondary)]">Folder Color</p>
            <div className="flex items-center gap-2">
              {FOLDER_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  onClick={() => setFolderColor(c)}
                  style={{ backgroundColor: c }}
                  className={`h-6 w-6 rounded-full cursor-pointer transition-transform ${
                    folderColor === c
                      ? "ring-2 ring-white scale-110"
                      : "opacity-80 hover:opacity-100"
                  }`}
                />
              ))}
              <input
                type="color"
                aria-label="Custom folder color"
                value={folderColor}
                onChange={(e) => setFolderColor(e.target.value)}
                className="h-7 w-9 cursor-pointer rounded border border-[var(--vekko-border-subtle)] bg-transparent p-0.5"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[var(--vekko-text-secondary)]">Folder Icon</p>
            <div className="grid grid-cols-4 gap-1.5">
              {FOLDER_ICONS.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFolderIcon(id)}
                  className={`flex flex-col items-center gap-1 rounded-[var(--vekko-radius-sm)] border p-2 text-[10px] cursor-pointer transition-colors ${
                    folderIcon === id
                      ? "border-[var(--vekko-accent)] bg-[var(--vekko-accent-subtle)] text-[var(--vekko-accent)]"
                      : "border-[var(--vekko-border-subtle)] text-[var(--vekko-text-secondary)] hover:bg-[var(--vekko-bg-hover)]"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setFolderModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm">
              {editingFolder ? "Save Folder" : "Create Folder"}
            </Button>
          </div>
        </form>
      </Modal>
    </nav>
  );
}

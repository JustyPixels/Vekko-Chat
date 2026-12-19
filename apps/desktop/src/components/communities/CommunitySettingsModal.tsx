import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Clock,
  Copy,
  FolderPlus,
  Hash,
  Plus,
  ScrollText,
  Shield,
  Smile,
  Trash2,
  UserMinus,
  Users,
  Volume2,
} from "lucide-react";

import { useCommunityMediaUrl } from "../../lib/communityMedia";
import {
  type CommunityDetails,
  formatError,
  hasPermission,
  VEKKO_PERMISSIONS,
} from "../../lib/ipc";
import { formatUserHandle } from "../../lib/profileMedia";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useEmojiStore } from "../../stores/emojiStore";
import { useUiStore } from "../../stores/uiStore";
import { Button, ConfirmDialog, Input, Modal, SlidingTabs, Switch } from "../ui";

type CommunityTab =
  "overview" | "channels" | "roles" | "members" | "bans" | "audit" | "emojis" | "invites";

const SLOWMODE_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "Off" },
  { value: 5, label: "5s" },
  { value: 10, label: "10s" },
  { value: 30, label: "30s" },
  { value: 60, label: "1m" },
  { value: 300, label: "5m" },
  { value: 900, label: "15m" },
];

const TIMEOUT_OPTIONS: { value: number; label: string }[] = [
  { value: 60, label: "1m" },
  { value: 300, label: "5m" },
  { value: 600, label: "10m" },
  { value: 3600, label: "1h" },
  { value: 86400, label: "1d" },
];

const PERMISSION_GROUPS: {
  group: string;
  flags: { bit: number; label: string }[];
}[] = [
  {
    group: "General",
    flags: [
      { bit: VEKKO_PERMISSIONS.ADMINISTRATOR, label: "Administrator" },
      { bit: VEKKO_PERMISSIONS.MANAGE_SERVER, label: "Manage Server" },
      { bit: VEKKO_PERMISSIONS.MANAGE_CHANNELS, label: "Manage Channels" },
      { bit: VEKKO_PERMISSIONS.MANAGE_ROLES, label: "Manage Roles" },
      { bit: VEKKO_PERMISSIONS.MANAGE_EMOJIS, label: "Manage Emojis" },
      { bit: VEKKO_PERMISSIONS.VIEW_AUDIT_LOG, label: "View Audit Log" },
      { bit: VEKKO_PERMISSIONS.CREATE_INVITE, label: "Create Invites" },
    ],
  },
  {
    group: "Moderation",
    flags: [
      { bit: VEKKO_PERMISSIONS.KICK_MEMBERS, label: "Kick Members" },
      { bit: VEKKO_PERMISSIONS.BAN_MEMBERS, label: "Ban Members" },
      { bit: VEKKO_PERMISSIONS.MODERATE_MEMBERS, label: "Timeout Members" },
      { bit: VEKKO_PERMISSIONS.MANAGE_MEMBERS, label: "Manage Members" },
      { bit: VEKKO_PERMISSIONS.MANAGE_NICKNAMES, label: "Manage Nicknames" },
      { bit: VEKKO_PERMISSIONS.CHANGE_NICKNAME, label: "Change Own Nickname" },
    ],
  },
  {
    group: "Text & Chat",
    flags: [
      { bit: VEKKO_PERMISSIONS.SEND_MESSAGES, label: "Send Messages" },
      { bit: VEKKO_PERMISSIONS.READ_MESSAGE_HISTORY, label: "Read Message History" },
      { bit: VEKKO_PERMISSIONS.EMBED_LINKS, label: "Embed Links" },
      { bit: VEKKO_PERMISSIONS.ATTACH_FILES, label: "Attach Files" },
      { bit: VEKKO_PERMISSIONS.ADD_REACTIONS, label: "Add Reactions" },
      { bit: VEKKO_PERMISSIONS.EDIT_OWN_MESSAGES, label: "Edit Own Messages" },
      { bit: VEKKO_PERMISSIONS.DELETE_MESSAGES, label: "Delete Messages" },
      { bit: VEKKO_PERMISSIONS.MANAGE_MESSAGES, label: "Manage / Pin Messages" },
      { bit: VEKKO_PERMISSIONS.MENTION_EVERYONE, label: "Mention @everyone" },
    ],
  },
  {
    group: "Voice & Video",
    flags: [
      { bit: VEKKO_PERMISSIONS.CONNECT_VOICE, label: "Connect to Voice" },
      { bit: VEKKO_PERMISSIONS.SPEAK, label: "Speak in Voice" },
      { bit: VEKKO_PERMISSIONS.SHARE_SCREEN, label: "Share Screen" },
      { bit: VEKKO_PERMISSIONS.USE_CAMERA, label: "Use Camera" },
      { bit: VEKKO_PERMISSIONS.PRIORITY_SPEAKER, label: "Priority Speaker" },
      { bit: VEKKO_PERMISSIONS.MUTE_MEMBERS, label: "Mute Voice Members" },
      { bit: VEKKO_PERMISSIONS.DEAFEN_MEMBERS, label: "Deafen Voice Members" },
      { bit: VEKKO_PERMISSIONS.MOVE_MEMBERS, label: "Move Voice Members" },
    ],
  },
];

function PermissionMatrix({
  mask,
  onChange,
}: {
  mask: number;
  onChange: (nextMask: number) => void;
}) {
  return (
    <div className="space-y-3">
      {PERMISSION_GROUPS.map((grp) => (
        <div key={grp.group} className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vekko-text-muted)]">
            {grp.group}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
            {grp.flags.map((flag) => {
              const enabled = (mask & flag.bit) === flag.bit;
              return (
                <label
                  key={flag.bit}
                  className="flex items-center justify-between gap-2 rounded border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)]/50 px-2.5 py-1.5 cursor-pointer"
                >
                  <span className="truncate">{flag.label}</span>
                  <Switch
                    checked={enabled}
                    onCheckedChange={(on) => onChange(on ? mask | flag.bit : mask & ~flag.bit)}
                  />
                </label>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export function CommunitySettingsModal({
  open,
  onOpenChange,
  details,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  details: CommunityDetails;
}) {
  const { user } = useAuthStore();
  const {
    invitesByCommunity,
    bansByCommunity,
    auditLogsByCommunity,
    updateCommunity,
    uploadCommunityMedia,
    deleteCommunityMedia,
    deleteCommunity,
    leaveCommunity,
    createCategory,
    deleteCategory,
    createChannel,
    updateChannel,
    reorderChannels,
    deleteChannel,
    createRole,
    updateRole,
    deleteRole,
    toggleMemberRole,
    kickMember,
    fetchBans,
    banMember,
    unbanMember,
    timeoutMember,
    fetchAuditLogs,
    fetchInvites,
    createInvite,
  } = useCommunityStore();
  const { selectHome } = useUiStore();
  const { emojisByCommunity, imageDataUrlById, loadCommunityEmojis, uploadEmoji, deleteEmoji } =
    useEmojiStore();

  const [tab, setTab] = useState<CommunityTab>("overview");
  const [newEmojiName, setNewEmojiName] = useState("");
  const emojiFileRef = useRef<HTMLInputElement | null>(null);
  const iconFileRef = useRef<HTMLInputElement | null>(null);
  const bannerFileRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState(details.community.name);
  const [desc, setDesc] = useState(details.community.description ?? "");
  const [uploadingMedia, setUploadingMedia] = useState<"icon" | "banner" | null>(null);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newChannelName, setNewChannelName] = useState("");
  const [newChannelKind, setNewChannelKind] = useState<"text" | "voice">("text");
  const [newChannelCategoryId, setNewChannelCategoryId] = useState<string>("");
  const [newChannelSlowmode, setNewChannelSlowmode] = useState<number>(0);
  const [banReasonDraft, setBanReasonDraft] = useState("");
  const [auditActionFilter, setAuditActionFilter] = useState("");
  const [newRoleName, setNewRoleName] = useState("");
  const [newRolePerms, setNewRolePerms] = useState<number>(
    VEKKO_PERMISSIONS.SEND_MESSAGES |
      VEKKO_PERMISSIONS.ATTACH_FILES |
      VEKKO_PERMISSIONS.CONNECT_VOICE |
      VEKKO_PERMISSIONS.SPEAK |
      VEKKO_PERMISSIONS.SHARE_SCREEN |
      VEKKO_PERMISSIONS.USE_CAMERA,
  );
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [editingRolePerms, setEditingRolePerms] = useState<number>(0);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const perms = details.community.my_permissions;
  const isOwner = user?.id === details.community.owner_id;
  const canManageServer = hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_SERVER);
  const canManageChannels = hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_CHANNELS);
  const canManageRoles = hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_ROLES);
  const canKick =
    hasPermission(perms, VEKKO_PERMISSIONS.KICK_MEMBERS) ||
    hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_MEMBERS);
  const canBan =
    hasPermission(perms, VEKKO_PERMISSIONS.BAN_MEMBERS) ||
    hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_MEMBERS);
  const canTimeout =
    hasPermission(perms, VEKKO_PERMISSIONS.MODERATE_MEMBERS) ||
    hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_MEMBERS);
  const canAudit =
    hasPermission(perms, VEKKO_PERMISSIONS.VIEW_AUDIT_LOG) ||
    canManageServer ||
    hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_MEMBERS);
  const canEmojis = hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_EMOJIS) || canManageServer;
  const canInvites = hasPermission(perms, VEKKO_PERMISSIONS.CREATE_INVITE) || canManageServer;

  const permittedTabs: { id: CommunityTab; label: string }[] = [
    { id: "overview", label: "Overview" },
    ...(canManageChannels ? ([{ id: "channels", label: "Channels" }] as const) : []),
    ...(canManageRoles ? ([{ id: "roles", label: "Roles & RBAC" }] as const) : []),
    ...(canManageRoles || canKick || canBan || canTimeout
      ? ([{ id: "members", label: "Members" }] as const)
      : []),
    ...(canBan ? ([{ id: "bans", label: "Bans" }] as const) : []),
    ...(canAudit ? ([{ id: "audit", label: "Audit Log" }] as const) : []),
    ...(canEmojis ? ([{ id: "emojis", label: "Emojis" }] as const) : []),
    ...(canInvites ? ([{ id: "invites", label: "Invites" }] as const) : []),
  ];

  useEffect(() => {
    if (!permittedTabs.some((t) => t.id === tab)) {
      setTab("overview");
    }
  }, [tab, perms]); // eslint-disable-line react-hooks/exhaustive-deps
  const invites = invitesByCommunity[details.community.id] ?? [];
  const bans = bansByCommunity[details.community.id] ?? [];
  const auditLogs = auditLogsByCommunity[details.community.id] ?? [];
  const categories = (details.categories ?? []).slice().sort((a, b) => a.position - b.position);
  const orderedChannels = details.channels.slice().sort((a, b) => a.position - b.position);
  const communityIconUrl = useCommunityMediaUrl(
    details.community.id,
    "icon",
    details.community.icon_key,
  );
  const communityBannerUrl = useCommunityMediaUrl(
    details.community.id,
    "banner",
    details.community.banner_key,
  );

  useEffect(() => {
    setName(details.community.name);
    setDesc(details.community.description ?? "");
  }, [details.community]);

  useEffect(() => {
    if (open && tab === "invites") {
      void fetchInvites(details.community.id).catch(() => {});
    }
    if (open && tab === "emojis") {
      void loadCommunityEmojis(details.community.id);
    }
    if (open && tab === "bans") {
      void fetchBans(details.community.id).catch((err) =>
        setError(formatError(err, "Failed loading bans.")),
      );
    }
    if (open && tab === "audit") {
      void fetchAuditLogs(details.community.id, auditActionFilter || undefined).catch((err) =>
        setError(formatError(err, "Failed loading audit log.")),
      );
    }
  }, [
    open,
    tab,
    details.community.id,
    auditActionFilter,
    fetchInvites,
    loadCommunityEmojis,
    fetchBans,
    fetchAuditLogs,
  ]);

  const handleUpdateOverview = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await updateCommunity(details.community.id, { name, description: desc });
    } catch (err) {
      setError(formatError(err, "Update failed."));
    }
  };

  const handleCreateChannel = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createChannel(
        details.community.id,
        newChannelName,
        newChannelKind,
        undefined,
        newChannelCategoryId || null,
        newChannelSlowmode,
      );
      setNewChannelName("");
    } catch (err) {
      setError(formatError(err, "Channel creation failed."));
    }
  };

  const handleCommunityMediaFile = async (kind: "icon" | "banner", file: File | undefined) => {
    if (!file) return;
    setError(null);
    setUploadingMedia(kind);
    try {
      const buf = await file.arrayBuffer();
      await uploadCommunityMedia(details.community.id, kind, file.name, new Uint8Array(buf));
    } catch (err) {
      setError(formatError(err, `Failed uploading ${kind}.`));
    } finally {
      setUploadingMedia(null);
    }
  };

  const handleMoveChannel = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= orderedChannels.length) return;
    const next = [...orderedChannels];
    const [item] = next.splice(index, 1);
    next.splice(targetIdx, 0, item);
    try {
      await reorderChannels(
        details.community.id,
        next.map((ch, idx) => ({
          channel_id: ch.id,
          category_id: ch.category_id ?? null,
          position: idx,
        })),
      );
    } catch (err) {
      setError(formatError(err, "Failed reordering channels."));
    }
  };

  const handleCreateRole = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createRole(details.community.id, newRoleName, newRolePerms);
      setNewRoleName("");
    } catch (err) {
      setError(formatError(err, "Role creation failed."));
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={`${details.community.name} settings`}
      description="Server-authoritative community, channel, role, and invite management"
      className="max-w-3xl"
    >
      {error && (
        <div
          role="alert"
          className="mb-3 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-danger)]/40 bg-[var(--vekko-danger)]/10 p-2.5 text-xs text-[var(--vekko-danger)]"
        >
          {error}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-5 min-h-[360px]">
        <SlidingTabs
          aria-label="Community settings sections"
          orientation="vertical"
          items={permittedTabs}
          value={tab}
          onChange={(next) => {
            setError(null);
            setTab(next);
          }}
          className="sm:w-44 shrink-0 overflow-x-auto"
        />

        <div className="flex-1 border-t sm:border-t-0 sm:border-l border-[var(--vekko-border-subtle)] pt-4 sm:pt-0 sm:pl-5 space-y-4">
          {tab === "overview" && (
            <form onSubmit={(e) => void handleUpdateOverview(e)} className="space-y-4">
              {hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_SERVER) && (
                <div className="grid gap-3 sm:grid-cols-2 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] text-sm font-semibold">
                      {communityIconUrl ? (
                        <img
                          src={communityIconUrl}
                          alt="Community icon"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        details.community.name.slice(0, 2).toUpperCase()
                      )}
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-medium">Server Icon</p>
                      <input
                        ref={iconFileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => void handleCommunityMediaFile("icon", e.target.files?.[0])}
                      />
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          loading={uploadingMedia === "icon"}
                          onClick={() => iconFileRef.current?.click()}
                        >
                          Upload
                        </Button>
                        {details.community.icon_key && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              void deleteCommunityMedia(details.community.id, "icon").catch((err) =>
                                setError(formatError(err)),
                              )
                            }
                          >
                            Remove
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-medium">Server Banner</p>
                    <div className="flex h-12 items-center justify-center overflow-hidden rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] text-[11px] text-[var(--vekko-text-muted)]">
                      {communityBannerUrl ? (
                        <img
                          src={communityBannerUrl}
                          alt="Community banner"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        "No banner set"
                      )}
                    </div>
                    <input
                      ref={bannerFileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => void handleCommunityMediaFile("banner", e.target.files?.[0])}
                    />
                    <div className="flex gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        loading={uploadingMedia === "banner"}
                        onClick={() => bannerFileRef.current?.click()}
                      >
                        Upload
                      </Button>
                      {details.community.banner_key && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void deleteCommunityMedia(details.community.id, "banner").catch((err) =>
                              setError(formatError(err)),
                            )
                          }
                        >
                          Remove
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <Input
                label="Community Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_SERVER)}
              />
              <Input
                label="Description"
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                disabled={!hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_SERVER)}
              />
              <div className="flex items-center justify-between pt-3">
                {isOwner ? (
                  <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)}>
                    Delete Community
                  </Button>
                ) : (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      void leaveCommunity(details.community.id).then(() => {
                        onOpenChange(false);
                        selectHome("friends");
                      });
                    }}
                  >
                    Leave Community
                  </Button>
                )}

                {hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_SERVER) && (
                  <Button type="submit" variant="primary" size="sm">
                    Save Changes
                  </Button>
                )}
              </div>
            </form>
          )}

          {tab === "channels" && (
            <div className="space-y-4">
              {hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_CHANNELS) && (
                <div className="space-y-3">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!newCategoryName.trim()) return;
                      setError(null);
                      void createCategory(details.community.id, newCategoryName.trim())
                        .then(() => setNewCategoryName(""))
                        .catch((err) => setError(formatError(err, "Category creation failed.")));
                    }}
                    className="flex gap-2 items-end"
                  >
                    <div className="flex-1 min-w-0">
                      <Input
                        label="New Category"
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        placeholder="Community"
                      />
                    </div>
                    <Button
                      type="submit"
                      variant="secondary"
                      size="sm"
                      className="h-9 shrink-0 whitespace-nowrap"
                    >
                      <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                      <span>Add Category</span>
                    </Button>
                  </form>

                  {categories.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {categories.map((cat) => (
                        <span
                          key={cat.id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-2.5 py-0.5 text-[11px]"
                        >
                          <span>{cat.name}</span>
                          <button
                            type="button"
                            aria-label={`Delete category ${cat.name}`}
                            onClick={() =>
                              void deleteCategory(details.community.id, cat.id).catch((err) =>
                                setError(formatError(err)),
                              )
                            }
                            className="text-[var(--vekko-text-muted)] hover:text-[var(--vekko-danger)] cursor-pointer"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <form
                    onSubmit={(e) => void handleCreateChannel(e)}
                    className="flex flex-wrap gap-2 items-end"
                  >
                    <Input
                      label="New Channel"
                      value={newChannelName}
                      onChange={(e) => setNewChannelName(e.target.value)}
                      placeholder="announcements"
                      required
                    />
                    <select
                      aria-label="Channel kind"
                      value={newChannelKind}
                      onChange={(e) => setNewChannelKind(e.target.value as "text" | "voice")}
                      className="h-9 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2.5 text-xs"
                    >
                      <option value="text">Text</option>
                      <option value="voice">Voice</option>
                    </select>
                    {categories.length > 0 && (
                      <select
                        aria-label="Channel category"
                        value={newChannelCategoryId}
                        onChange={(e) => setNewChannelCategoryId(e.target.value)}
                        className="h-9 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2.5 text-xs"
                      >
                        <option value="">Uncategorized</option>
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      aria-label="Slowmode"
                      value={newChannelSlowmode}
                      onChange={(e) => setNewChannelSlowmode(Number(e.target.value))}
                      className="h-9 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2.5 text-xs"
                    >
                      {SLOWMODE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          Slowmode: {opt.label}
                        </option>
                      ))}
                    </select>
                    <Button type="submit" variant="primary" size="sm">
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </form>
                </div>
              )}

              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {orderedChannels.map((ch, idx) => (
                  <div
                    key={ch.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-3 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2 font-medium">
                      {ch.kind === "voice" ? (
                        <Volume2 className="h-3.5 w-3.5 text-[var(--vekko-text-muted)]" />
                      ) : (
                        <Hash className="h-3.5 w-3.5 text-[var(--vekko-text-muted)]" />
                      )}
                      {ch.name}
                    </span>
                    {hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_CHANNELS) && (
                      <div className="flex items-center gap-1.5">
                        {categories.length > 0 && (
                          <select
                            aria-label={`Category for ${ch.name}`}
                            value={ch.category_id ?? ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              void updateChannel(
                                details.community.id,
                                ch.id,
                                val ? { category_id: val } : { clear_category: true },
                              ).catch((err) => setError(formatError(err)));
                            }}
                            className="h-7 rounded border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-1.5 text-[11px]"
                          >
                            <option value="">No category</option>
                            {categories.map((cat) => (
                              <option key={cat.id} value={cat.id}>
                                {cat.name}
                              </option>
                            ))}
                          </select>
                        )}
                        {ch.kind === "text" && (
                          <select
                            aria-label={`Slowmode for ${ch.name}`}
                            value={ch.slowmode_seconds ?? 0}
                            onChange={(e) =>
                              void updateChannel(details.community.id, ch.id, {
                                slowmode_seconds: Number(e.target.value),
                              }).catch((err) => setError(formatError(err)))
                            }
                            className="h-7 rounded border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-1.5 text-[11px]"
                          >
                            {SLOWMODE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.value === 0 ? "Slowmode: Off" : `Slowmode: ${opt.label}`}
                              </option>
                            ))}
                          </select>
                        )}
                        <Button
                          variant="icon"
                          aria-label={`Move ${ch.name} up`}
                          disabled={idx === 0}
                          onClick={() => void handleMoveChannel(idx, -1)}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="icon"
                          aria-label={`Move ${ch.name} down`}
                          disabled={idx === orderedChannels.length - 1}
                          onClick={() => void handleMoveChannel(idx, 1)}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="icon"
                          aria-label={`Delete ${ch.name}`}
                          onClick={() => void deleteChannel(details.community.id, ch.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--vekko-danger)]" />
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "roles" && (
            <div className="space-y-4">
              {hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_ROLES) && (
                <form onSubmit={(e) => void handleCreateRole(e)} className="space-y-2.5">
                  <div className="flex gap-2 items-end">
                    <Input
                      label="New Role Name"
                      value={newRoleName}
                      onChange={(e) => setNewRoleName(e.target.value)}
                      placeholder="Moderator"
                      required
                    />
                    <Button type="submit" variant="primary" size="sm">
                      Create Role
                    </Button>
                  </div>
                  <PermissionMatrix mask={newRolePerms} onChange={setNewRolePerms} />
                </form>
              )}

              <div className="space-y-2 max-h-56 overflow-y-auto">
                {details.roles.map((role) => {
                  const isEditing = editingRoleId === role.id;
                  const canManageRoles = hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_ROLES);
                  return (
                    <div
                      key={role.id}
                      className="rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-3 py-2 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-medium">
                          <Shield className="h-3.5 w-3.5 text-[var(--vekko-accent)]" />
                          {role.name}
                          {role.is_default && (
                            <span className="text-[10px] text-[var(--vekko-text-muted)]">
                              (Default)
                            </span>
                          )}
                        </span>
                        <div className="flex items-center gap-1">
                          {canManageRoles && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingRoleId(null);
                                } else {
                                  setEditingRoleId(role.id);
                                  setEditingRolePerms(role.permissions);
                                }
                              }}
                            >
                              {isEditing ? "Close" : "Edit Permissions"}
                            </Button>
                          )}
                          {!role.is_default && canManageRoles && (
                            <Button
                              variant="icon"
                              aria-label={`Delete role ${role.name}`}
                              onClick={() => void deleteRole(details.community.id, role.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-[var(--vekko-danger)]" />
                            </Button>
                          )}
                        </div>
                      </div>
                      {isEditing && canManageRoles && (
                        <div className="space-y-2 border-t border-[var(--vekko-border-subtle)] pt-2">
                          <PermissionMatrix
                            mask={editingRolePerms}
                            onChange={setEditingRolePerms}
                          />
                          <div className="flex justify-end">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => {
                                setError(null);
                                void updateRole(details.community.id, role.id, {
                                  permissions: editingRolePerms,
                                })
                                  .then(() => setEditingRoleId(null))
                                  .catch((err) =>
                                    setError(
                                      formatError(err, "Failed to update role permissions."),
                                    ),
                                  );
                              }}
                            >
                              Save Role Permissions
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "members" && (
            <div className="space-y-3">
              {hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_MEMBERS) && (
                <Input
                  label="Moderation Reason (optional)"
                  placeholder="Spam, harassment, etc."
                  value={banReasonDraft}
                  onChange={(e) => setBanReasonDraft(e.target.value)}
                />
              )}
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {details.members.map((m) => (
                  <div
                    key={m.user_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold flex items-center gap-1.5">
                        <Users className="h-3.5 w-3.5 text-[var(--vekko-accent)]" />
                        {m.display_name}
                        {m.is_owner && (
                          <span className="text-[10px] text-[var(--vekko-accent)]">Owner</span>
                        )}
                        {m.timed_out_until && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                            <Clock className="h-2.5 w-2.5" />
                            Timed out
                          </span>
                        )}
                      </p>
                      <p className="text-[var(--vekko-text-muted)]">
                        {formatUserHandle(m.username, m.tag)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_ROLES) &&
                        details.roles
                          .filter((r) => !r.is_default)
                          .map((r) => {
                            const assigned = m.role_ids.includes(r.id);
                            return (
                              <Button
                                key={r.id}
                                variant={assigned ? "primary" : "secondary"}
                                size="sm"
                                onClick={() =>
                                  void toggleMemberRole(
                                    details.community.id,
                                    m.user_id,
                                    r.id,
                                    !assigned,
                                  )
                                }
                              >
                                {r.name}
                              </Button>
                            );
                          })}
                      {!m.is_owner && hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_MEMBERS) && (
                        <>
                          <select
                            aria-label={`Timeout ${m.display_name}`}
                            defaultValue=""
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (!raw) return;
                              const secs = Number(raw);
                              e.target.value = "";
                              void timeoutMember(
                                details.community.id,
                                m.user_id,
                                secs === 0 ? null : secs,
                                banReasonDraft.trim() || undefined,
                              ).catch((err) => setError(formatError(err)));
                            }}
                            className="h-7 rounded border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-1.5 text-[11px]"
                          >
                            <option value="">Timeout...</option>
                            {TIMEOUT_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                            {m.timed_out_until && <option value="0">Clear timeout</option>}
                          </select>
                          <Button
                            variant="icon"
                            title="Kick member"
                            aria-label={`Kick ${m.display_name}`}
                            onClick={() => void kickMember(details.community.id, m.user_id)}
                          >
                            <UserMinus className="h-3.5 w-3.5 text-amber-400" />
                          </Button>
                          <Button
                            variant="icon"
                            title="Ban member"
                            aria-label={`Ban ${m.display_name}`}
                            onClick={() =>
                              void banMember(
                                details.community.id,
                                m.user_id,
                                banReasonDraft.trim() || undefined,
                              ).catch((err) => setError(formatError(err)))
                            }
                          >
                            <Ban className="h-3.5 w-3.5 text-[var(--vekko-danger)]" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "bans" && (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {bans.length === 0 ? (
                <p className="text-xs text-[var(--vekko-text-muted)]">No banned users.</p>
              ) : (
                bans.map((b) => (
                  <div
                    key={b.user_id}
                    className="flex items-center justify-between gap-2 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold">
                        {b.display_name}{" "}
                        <span className="font-normal text-[var(--vekko-text-muted)]">
                          {formatUserHandle(b.username, b.tag)}
                        </span>
                      </p>
                      <p className="text-[11px] text-[var(--vekko-text-secondary)]">
                        Banned by {b.banned_by_name}
                        {b.reason ? ` — ${b.reason}` : ""}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        void unbanMember(details.community.id, b.user_id).catch((err) =>
                          setError(formatError(err)),
                        )
                      }
                    >
                      Unban
                    </Button>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "audit" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--vekko-text-secondary)]">
                  <ScrollText className="h-3.5 w-3.5" />
                  <span>Recent Events</span>
                </span>
                <select
                  aria-label="Filter audit log action"
                  value={auditActionFilter}
                  onChange={(e) => setAuditActionFilter(e.target.value)}
                  className="h-8 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2 text-xs"
                >
                  <option value="">All actions</option>
                  <option value="member.">Moderation</option>
                  <option value="channel.">Channels</option>
                  <option value="category.">Categories</option>
                  <option value="role.">Roles</option>
                  <option value="community.">Community</option>
                </select>
              </div>
              <div className="space-y-1.5 max-h-64 overflow-y-auto">
                {auditLogs.length === 0 ? (
                  <p className="text-xs text-[var(--vekko-text-muted)]">
                    No audit events recorded.
                  </p>
                ) : (
                  auditLogs.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">
                          {entry.actor_name}{" "}
                          <span className="font-mono text-[11px] text-[var(--vekko-accent)]">
                            {entry.action}
                          </span>
                        </span>
                        <span className="text-[10px] text-[var(--vekko-text-muted)]">
                          {new Date(entry.created_at).toLocaleString()}
                        </span>
                      </div>
                      {entry.metadata && (
                        <p className="mt-1 truncate font-mono text-[10px] text-[var(--vekko-text-secondary)]">
                          {JSON.stringify(entry.metadata)}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "emojis" && (
            <div className="space-y-3">
              {hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_SERVER) && (
                <div className="flex items-end gap-2">
                  <Input
                    label="Emoji Name (letters, digits, _)"
                    placeholder="party_parrot"
                    value={newEmojiName}
                    onChange={(e) => setNewEmojiName(e.target.value)}
                  />
                  <input
                    ref={emojiFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setError(null);
                      void file
                        .arrayBuffer()
                        .then((buf) =>
                          uploadEmoji(
                            details.community.id,
                            newEmojiName.trim() || file.name.replace(/\.[^.]+$/, ""),
                            file.name,
                            new Uint8Array(buf),
                          ),
                        )
                        .then(() => setNewEmojiName(""))
                        .catch((err) => setError(formatError(err)));
                      e.target.value = "";
                    }}
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => emojiFileRef.current?.click()}
                  >
                    <Smile className="h-3.5 w-3.5" />
                    <span>Upload</span>
                  </Button>
                </div>
              )}
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {(emojisByCommunity[details.community.id] ?? []).length === 0 ? (
                  <p className="py-4 text-center text-xs text-[var(--vekko-text-muted)]">
                    No custom emojis uploaded yet.
                  </p>
                ) : (
                  (emojisByCommunity[details.community.id] ?? []).map((em) => (
                    <div
                      key={em.id}
                      className="flex items-center justify-between rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-3 py-1.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        {imageDataUrlById[em.id] && (
                          <img
                            src={imageDataUrlById[em.id]}
                            alt={`:${em.name}:`}
                            className="h-6 w-6 object-contain"
                          />
                        )}
                        <span className="font-mono font-medium">:{em.name}:</span>
                      </div>
                      {hasPermission(perms, VEKKO_PERMISSIONS.MANAGE_SERVER) && (
                        <Button
                          variant="icon"
                          aria-label={`Delete :${em.name}:`}
                          onClick={() =>
                            void deleteEmoji(details.community.id, em.id).catch((err) =>
                              setError(formatError(err)),
                            )
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5 text-[var(--vekko-danger)]" />
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "invites" && (
            <div className="space-y-3">
              {hasPermission(perms, VEKKO_PERMISSIONS.CREATE_INVITE) && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void createInvite(details.community.id)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Generate Invite Code</span>
                </Button>
              )}
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {invites.map((inv) => (
                  <div
                    key={inv.code}
                    className="flex items-center justify-between rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-[var(--vekko-accent)]">
                        {inv.code}
                      </span>
                      <span className="ml-2 text-[var(--vekko-text-muted)]">
                        Uses: {inv.uses}
                        {inv.max_uses ? `/${inv.max_uses}` : ""}
                      </span>
                    </div>
                    <Button
                      variant="icon"
                      aria-label={`Copy invite ${inv.code}`}
                      onClick={() => void navigator.clipboard?.writeText(inv.code)}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete ${details.community.name}?`}
        description="This permanently deletes the community, channels, and roles."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          void deleteCommunity(details.community.id).then(() => {
            onOpenChange(false);
            selectHome("friends");
          });
        }}
      />
    </Modal>
  );
}

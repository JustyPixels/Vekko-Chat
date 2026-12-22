import { captureCameraStream } from "../../lib/sfuClient";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bell,
  Camera,
  CheckCircle2,
  Download,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Shield,
  Sparkles,
  Sun,
  Terminal,
  User,
  Volume2,
} from "lucide-react";

import { cn } from "../../lib/cn";
import {
  adminGetOverview,
  adminListAuditLogs,
  adminTestSmtp,
  type AppRuntimeInfo,
  type AuditLogEntryDto,
  desktopGetSettings,
  desktopQuit,
  type DesktopSettingsDto,
  desktopUpdateSettings,
  fetchAppRuntimeInfo,
  formatError,
  isTauriRuntime,
  listenUpdaterProgress,
  pingRustCore,
  type ProfileStyleDto,
  type ServerAdminOverviewDto,
  type UpdateCheckResult,
  updaterCheck,
  updaterInstall,
} from "../../lib/ipc";
import { formatUserHandle, useProfileMediaUrl } from "../../lib/profileMedia";
import {
  PROFILE_ANIMATION_OPTIONS,
  PROFILE_BORDER_OPTIONS,
  PROFILE_COLOR_SWATCHES,
  PROFILE_FONT_OPTIONS,
  PROFILE_OVERLAY_OPTIONS,
  resolveProfileCardAppearance,
} from "../../lib/profileStyle";
import { playUiClickSound, playNotificationSound } from "../../lib/sounds";
import {
  type AccentPreset,
  type AnimationPrefs,
  type FontScale,
  useThemeStore,
} from "../../stores/themeStore";
import { useAuthStore } from "../../stores/authStore";
import { useNotificationStore } from "../../stores/notificationStore";
import { type RoutingPreference, type SettingsTab, useUiStore } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";
import { Avatar, Button, Input, Modal, type PresenceStatus, SlidingTabs, Switch } from "../ui";

type IpcState =
  | { status: "loading" }
  | { status: "ready"; info: AppRuntimeInfo; ping: string }
  | { status: "error"; message: string };

const SETTINGS_NAV: {
  id: SettingsTab;
  label: string;
  icon: typeof Palette;
  adminOnly?: boolean;
}[] = [
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "animations", label: "Animations", icon: Sparkles },
  { id: "account", label: "Account & Profile", icon: User },
  { id: "voice", label: "Voice & Video", icon: Volume2 },
  { id: "notifications", label: "Notifications", icon: Bell },
  { id: "desktop", label: "Desktop", icon: Monitor },
  { id: "admin", label: "Server Admin", icon: Shield, adminOnly: true },
  { id: "diagnostics", label: "Diagnostics", icon: Terminal },
];

const ACCENT_PRESETS: { id: AccentPreset; label: string; swatch: string }[] = [
  { id: "indigo", label: "Vekko Indigo", swatch: "#585be8" },
  { id: "emerald", label: "Emerald", swatch: "#10b981" },
  { id: "amber", label: "Amber", swatch: "#f59e0b" },
  { id: "rose", label: "Rose", swatch: "#f43f5e" },
  { id: "cyan", label: "Cyan", swatch: "#06b6d4" },
];

const ANIMATION_TOGGLES: {
  key: keyof AnimationPrefs;
  title: string;
  description: string;
}[] = [
  {
    key: "animTabSlider",
    title: "Sliding Tab Indicator",
    description: "Fluid gliding pill when switching tabs in Friends, Settings, and Pickers.",
  },
  {
    key: "animSwitches",
    title: "Switch & Toggle Glide",
    description: "Springy thumb motion on toggle switches.",
  },
  {
    key: "animIcons",
    title: "Icon Micro-Animations",
    description: "Subtle hover rotation and pop on interactive toolbar icons.",
  },
  {
    key: "animModals",
    title: "Modal & Dialog Transitions",
    description: "Smooth scale-in and backdrop fade for modals.",
  },
  {
    key: "animMessages",
    title: "Message & Typing Motion",
    description: "Slide-in for incoming messages and animated typing indicator dots.",
  },
  {
    key: "animProfileEffects",
    title: "Custom Profile Effects",
    description: "Per-user shimmer, ambient glow, and border animations on profile cards.",
  },
];

export function SettingsModal() {
  const {
    theme,
    density,
    reducedMotion,
    uiSoundsEnabled,
    accentPreset,
    fontScale,
    timeFormat,
    uiZoom,
    animTabSlider,
    animSwitches,
    animIcons,
    animModals,
    animMessages,
    animProfileEffects,
    setTheme,
    setDensity,
    setReducedMotion,
    setUiSoundsEnabled,
    setAccentPreset,
    setFontScale,
    setTimeFormat,
    setUiZoom,
    resetLayout,
    setAnimationPref,
  } = useThemeStore();
  const animPrefs: AnimationPrefs = {
    animTabSlider,
    animSwitches,
    animIcons,
    animModals,
    animMessages,
    animProfileEffects,
  };
  const [animPreviewTab, setAnimPreviewTab] = useState<"one" | "two" | "three">("one");
  const {
    settingsOpen,
    settingsTab,
    closeSettings,
    setSettingsTab,
    currentUser,
    routingPreference,
    echoCancellation,
    desktopNotifications,
    notificationSounds,
    showMessagePreviews,
    setRoutingPreference,
    setEchoCancellation,
    setNotificationToggle,
  } = useUiStore();
  const {
    user: authUser,
    serverUrl,
    sessions,
    refreshSessions,
    revokeSession,
    revokeOtherSessions,
    logout,
    reopenWizard,
    updateMyProfile,
    uploadProfileMedia,
    deleteProfileMedia,
  } = useAuthStore();

  const [ipcState, setIpcState] = useState<IpcState>({ status: "loading" });
  const [profileName, setProfileName] = useState(authUser?.display_name ?? "");
  const [profileUsername, setProfileUsername] = useState(authUser?.username ?? "");
  const [profileTag, setProfileTag] = useState(authUser?.tag ?? "");
  const [profileBio, setProfileBio] = useState(authUser?.bio ?? "");
  const [profileStyle, setProfileStyle] = useState<ProfileStyleDto>(authUser?.profile_style ?? {});
  const [uploadingMediaKind, setUploadingMediaKind] = useState<"avatar" | "banner" | null>(null);
  const [profileStatusMsg, setProfileStatusMsg] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const myBannerUrl = useProfileMediaUrl(authUser?.id, "banner", authUser?.banner_key);
  const {
    preferences: notifPrefs,
    loadPreferences: loadNotifPrefs,
    updatePreferences: updateNotifPrefs,
    toggleMuteCommunity,
    toggleMuteChannel,
    sendTestNotification,
  } = useNotificationStore();
  const {
    devices,
    cameraDevices,
    settings: voiceSettings,
    loopbackActive,
    audioLevel,
    loadDevicesAndSettings,
    refreshCameraDevices,
    updateSettings: saveVoiceSettings,
    setPttShortcut,
    startAudioTest,
    stopAudioTest,
  } = useVoiceStore();
  const updateVoiceSettings = async (next: typeof voiceSettings) => {
    if (!isTauriRuntime()) {
      useVoiceStore.setState({ settings: next });
      return;
    }
    await saveVoiceSettings(next);
  };
  const [pttDraft, setPttDraft] = useState(
    voiceSettings.ptt_shortcut ?? "CommandOrControl+Shift+M",
  );
  const [cameraPreviewActive, setCameraPreviewActive] = useState(false);
  const [cameraPreviewError, setCameraPreviewError] = useState<string | null>(null);
  const cameraPreviewRef = useRef<HTMLVideoElement | null>(null);

  const [desktopSettings, setDesktopSettings] = useState<DesktopSettingsDto>({
    minimize_to_tray: true,
    launch_on_boot: false,
    mute_shortcut: null,
    deafen_shortcut: null,
  });
  const [muteDraft, setMuteDraft] = useState("");
  const [deafenDraft, setDeafenDraft] = useState("");
  const [desktopNotice, setDesktopNotice] = useState<string | null>(null);
  const [desktopError, setDesktopError] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<{ percent: number; detail: string } | null>(
    null,
  );
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [adminOverview, setAdminOverview] = useState<ServerAdminOverviewDto | null>(null);
  const [adminAuditLogs, setAdminAuditLogs] = useState<AuditLogEntryDto[]>([]);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [smtpRecipient, setSmtpRecipient] = useState("");
  const [smtpResult, setSmtpResult] = useState<string | null>(null);
  const [smtpSending, setSmtpSending] = useState(false);

  useEffect(() => {
    if (!settingsOpen || settingsTab !== "desktop" || !isTauriRuntime()) return;
    setDesktopError(null);
    setDesktopNotice(null);
    void desktopGetSettings()
      .then((s) => {
        setDesktopSettings(s);
        setMuteDraft(s.mute_shortcut ?? "");
        setDeafenDraft(s.deafen_shortcut ?? "");
      })
      .catch((err) => setDesktopError(formatError(err)));
  }, [settingsOpen, settingsTab]);

  const saveDesktopSettings = async (next: DesktopSettingsDto, noticeText?: string) => {
    setDesktopError(null);
    setDesktopNotice(null);
    try {
      const saved = await desktopUpdateSettings(next);
      setDesktopSettings(saved);
      setMuteDraft(saved.mute_shortcut ?? "");
      setDeafenDraft(saved.deafen_shortcut ?? "");
      if (noticeText) setDesktopNotice(noticeText);
    } catch (err) {
      setDesktopError(formatError(err));
    }
  };

  const handleCheckUpdates = async () => {
    if (!isTauriRuntime()) return;
    setCheckingUpdate(true);
    setDesktopError(null);
    try {
      const res = await updaterCheck();
      setUpdateResult(res);
    } catch (err) {
      setDesktopError(formatError(err));
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (
      !updateResult?.checksums_url ||
      (!updateResult.portable_url && !updateResult.installer_url)
    ) {
      return;
    }
    setInstallingUpdate(true);
    setDesktopError(null);
    setUpdateProgress({ percent: 5, detail: "Preparing update..." });
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listenUpdaterProgress((evt) => {
        setUpdateProgress({ percent: evt.percent, detail: evt.detail });
      });
      await updaterInstall({
        portableUrl: updateResult.portable_url,
        installerUrl: updateResult.installer_url,
        checksumsUrl: updateResult.checksums_url,
      });
    } catch (err) {
      setDesktopError(formatError(err));
      setInstallingUpdate(false);
      setUpdateProgress(null);
    } finally {
      unlisten?.();
    }
  };

  useEffect(() => {
    if (settingsOpen && settingsTab === "voice") {
      void refreshCameraDevices();
    } else {
      setCameraPreviewActive(false);
    }
  }, [settingsOpen, settingsTab, refreshCameraDevices]);

  useEffect(() => {
    if (!cameraPreviewActive || !settingsOpen || settingsTab !== "voice") {
      return;
    }
    let cancelled = false;
    let stream: MediaStream | null = null;
    const previewEl = cameraPreviewRef.current;

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraPreviewActive(false);
      setCameraPreviewError("Camera preview is unavailable in this environment.");
      return;
    }

    setCameraPreviewError(null);
    captureCameraStream({
      deviceId: voiceSettings.camera_device,
      resolution: voiceSettings.camera_resolution,
    })
      .then((media) => {
        if (cancelled) {
          media.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = media;
        const activeEl = cameraPreviewRef.current ?? previewEl;
        if (activeEl) {
          activeEl.srcObject = media;
        }
        void refreshCameraDevices();
      })
      .catch((err) => {
        if (!cancelled) {
          setCameraPreviewError(formatError(err, "Failed to open camera"));
          setCameraPreviewActive(false);
        }
      });

    return () => {
      cancelled = true;
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      if (previewEl) {
        previewEl.srcObject = null;
      }
    };
  }, [
    cameraPreviewActive,
    settingsOpen,
    settingsTab,
    voiceSettings.camera_device,
    voiceSettings.camera_resolution,
    refreshCameraDevices,
  ]);

  useEffect(() => {
    if (authUser) {
      setProfileName(authUser.display_name);
      setProfileUsername(authUser.username);
      setProfileTag(authUser.tag ?? "");
      setProfileBio(authUser.bio ?? "");
      setProfileStyle(authUser.profile_style ?? {});
    }
  }, [authUser]);

  const handleProfileMediaFile = async (kind: "avatar" | "banner", file: File | undefined) => {
    if (!file) return;
    setProfileStatusMsg(null);
    setUploadingMediaKind(kind);
    try {
      const buf = await file.arrayBuffer();
      await uploadProfileMedia(kind, file.name, new Uint8Array(buf));
      setProfileStatusMsg(`${kind === "avatar" ? "Avatar" : "Banner"} updated.`);
    } catch (err) {
      setProfileStatusMsg(formatError(err, `Failed to upload ${kind}.`));
    } finally {
      setUploadingMediaKind(null);
    }
  };

  useEffect(() => {
    if (settingsOpen && settingsTab === "account" && authUser) {
      void refreshSessions().catch(() => {});
    }
  }, [settingsOpen, settingsTab, authUser, refreshSessions]);

  const verifyCoreIpc = useCallback(async () => {
    setIpcState({ status: "loading" });
    try {
      const [info, ping] = await Promise.all([fetchAppRuntimeInfo(), pingRustCore()]);
      setIpcState({ status: "ready", info, ping });
    } catch (err) {
      const message = formatError(err, "Unknown IPC verification failure");
      setIpcState({ status: "error", message });
    }
  }, []);

  useEffect(() => {
    if (settingsOpen && settingsTab === "voice" && isTauriRuntime()) {
      void loadDevicesAndSettings();
    }
    if (settingsOpen && settingsTab === "notifications" && authUser && isTauriRuntime()) {
      void loadNotifPrefs();
    }
    if (settingsOpen && settingsTab === "diagnostics") {
      void verifyCoreIpc();
    }
    if (settingsOpen && settingsTab === "admin" && authUser?.is_server_admin && isTauriRuntime()) {
      setAdminLoading(true);
      setAdminError(null);
      void Promise.all([adminGetOverview(), adminListAuditLogs(30)])
        .then(([ov, logs]) => {
          setAdminOverview(ov);
          setAdminAuditLogs(logs);
        })
        .catch((err) => setAdminError(formatError(err, "Failed loading admin dashboard.")))
        .finally(() => setAdminLoading(false));
    }
  }, [settingsOpen, settingsTab, authUser, loadDevicesAndSettings, loadNotifPrefs, verifyCoreIpc]);

  const previewCardAppearance = resolveProfileCardAppearance(profileStyle);

  return (
    <Modal
      open={settingsOpen}
      onOpenChange={(open) => {
        if (!open) closeSettings();
      }}
      title="Vekko Settings"
      description="Customize appearance, animations, profile style, voice, and desktop behavior"
      className="w-[860px] max-w-[calc(100vw-2rem)] h-[620px] max-h-[85vh] flex flex-col overflow-hidden"
      bodyClassName="mt-4 flex-1 min-h-0 flex flex-col overflow-hidden"
    >
      <div className="flex flex-1 min-h-0 flex-col sm:flex-row gap-5 overflow-hidden">
        {/* Category Rail */}
        <SlidingTabs
          aria-label="Settings Categories"
          orientation="vertical"
          items={SETTINGS_NAV.filter((item) => !item.adminOnly || authUser?.is_server_admin).map(
            (item) => {
              const Icon = item.icon;
              return {
                id: item.id,
                label: item.label,
                icon: <Icon className="h-4 w-4 shrink-0" />,
              };
            },
          )}
          value={settingsTab}
          onChange={(tab) => {
            playUiClickSound();
            setSettingsTab(tab);
          }}
          className="sm:w-48 shrink-0 max-sm:max-h-[24vh] overflow-y-auto p-1"
        />

        {/* Settings Panel */}
        <div className="flex-1 min-w-0 min-h-0 overflow-y-auto pr-2 border-t sm:border-t-0 sm:border-l border-[var(--vekko-border-subtle)] pt-4 sm:pt-0 sm:pl-5 space-y-5">
          {settingsTab === "appearance" && (
            <div className="space-y-4">
              <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)]/60 p-3.5 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold">Theme &amp; Accent</h3>
                  <p className="text-xs text-[var(--vekko-text-secondary)]">
                    Choose Obsidian Dark or Alabaster Light and customize your accent highlight.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    aria-pressed={theme === "dark"}
                    variant={theme === "dark" ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setTheme("dark")}
                  >
                    <Moon className="h-3.5 w-3.5" />
                    <span>Obsidian Dark</span>
                  </Button>
                  <Button
                    aria-pressed={theme === "light"}
                    variant={theme === "light" ? "primary" : "secondary"}
                    size="sm"
                    onClick={() => setTheme("light")}
                  >
                    <Sun className="h-3.5 w-3.5" />
                    <span>Alabaster Light</span>
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <span className="text-xs text-[var(--vekko-text-muted)] mr-1">Accent:</span>
                  {ACCENT_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setAccentPreset(preset.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs cursor-pointer transition-colors",
                        accentPreset === preset.id
                          ? "border-[var(--vekko-accent)] bg-[var(--vekko-accent-subtle)] text-[var(--vekko-text-primary)] font-medium"
                          : "border-[var(--vekko-border-subtle)] text-[var(--vekko-text-secondary)] hover:bg-[var(--vekko-bg-hover)]",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        style={{ backgroundColor: preset.swatch }}
                        className="h-2.5 w-2.5 rounded-full"
                      />
                      <span>{preset.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)]/60 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">Zoom &amp; Layout</h3>
                    <p className="text-xs text-[var(--vekko-text-secondary)]">
                      Scale the entire interface (Ctrl+ / Ctrl- / Ctrl+0) or reset resized panes.
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-[var(--vekko-ink)]">
                    {Math.round(uiZoom * 100)}%
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    aria-label="Interface zoom percentage"
                    min={0.75}
                    max={1.4}
                    step={0.05}
                    value={uiZoom}
                    onChange={(e) => setUiZoom(Number(e.target.value))}
                    className="flex-1"
                  />
                  <Button size="sm" variant="secondary" onClick={() => setUiZoom(1)}>
                    100%
                  </Button>
                  <Button size="sm" variant="ghost" onClick={resetLayout}>
                    Reset Panes
                  </Button>
                </div>
              </div>

              <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)]/60 p-3.5 space-y-3">
                <h3 className="text-sm font-semibold">Readability &amp; Feedback</h3>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[var(--vekko-text-secondary)]">
                      Text Size
                    </p>
                    <div className="flex gap-1">
                      {(["sm", "md", "lg"] as FontScale[]).map((sz) => (
                        <Button
                          key={sz}
                          size="sm"
                          variant={fontScale === sz ? "primary" : "secondary"}
                          onClick={() => setFontScale(sz)}
                        >
                          {sz.toUpperCase()}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[var(--vekko-text-secondary)]">
                      Message Density
                    </p>
                    <div className="flex gap-1">
                      <Button
                        variant={density === "comfortable" ? "primary" : "secondary"}
                        size="sm"
                        onClick={() => setDensity("comfortable")}
                      >
                        Cozy
                      </Button>
                      <Button
                        variant={density === "compact" ? "primary" : "secondary"}
                        size="sm"
                        onClick={() => setDensity("compact")}
                      >
                        Compact
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-[var(--vekko-text-secondary)]">
                      Time Format
                    </p>
                    <div className="flex gap-1">
                      <Button
                        variant={timeFormat === "24h" ? "primary" : "secondary"}
                        size="sm"
                        onClick={() => setTimeFormat("24h")}
                      >
                        24h
                      </Button>
                      <Button
                        variant={timeFormat === "12h" ? "primary" : "secondary"}
                        size="sm"
                        onClick={() => setTimeFormat("12h")}
                      >
                        12h
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-[var(--vekko-border-subtle)] pt-3">
                  <div>
                    <p className="text-xs font-medium">UI &amp; Voice Sound Effects</p>
                    <p className="text-[11px] text-[var(--vekko-text-secondary)]">
                      Play chimes for mute, deafen, camera, screen share, and messages.
                    </p>
                  </div>
                  <Switch
                    aria-label="UI and Voice Sound Effects"
                    checked={uiSoundsEnabled}
                    onCheckedChange={(v) => setUiSoundsEnabled(v)}
                  />
                </div>
              </div>
            </div>
          )}

          {settingsTab === "animations" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3.5">
                <div>
                  <h3 className="text-sm font-semibold">Reduce Motion (Master Toggle)</h3>
                  <p className="text-xs text-[var(--vekko-text-secondary)]">
                    Disables all animations across Vekko at once to prevent motion sickness.
                  </p>
                </div>
                <Switch
                  aria-label="Reduce Motion"
                  checked={reducedMotion}
                  onCheckedChange={(v) => setReducedMotion(v)}
                />
              </div>

              <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)]/60 p-3.5 space-y-2">
                <p className="text-xs font-medium text-[var(--vekko-text-secondary)]">
                  Live Tab Slider Preview
                </p>
                <SlidingTabs
                  aria-label="Animation preview tabs"
                  items={[
                    { id: "one", label: "Online" },
                    { id: "two", label: "All Friends" },
                    { id: "three", label: "Pending" },
                  ]}
                  value={animPreviewTab}
                  onChange={setAnimPreviewTab}
                  className="inline-flex rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] p-1"
                />
              </div>

              <div className="divide-y divide-[var(--vekko-border-subtle)] rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)]/60">
                {ANIMATION_TOGGLES.map((item) => (
                  <div key={item.key} className="flex items-center justify-between gap-4 p-3">
                    <div>
                      <p className="text-xs font-medium">{item.title}</p>
                      <p className="text-[11px] text-[var(--vekko-text-secondary)]">
                        {item.description}
                      </p>
                    </div>
                    <Switch
                      aria-label={item.title}
                      disabled={reducedMotion}
                      checked={!reducedMotion && animPrefs[item.key]}
                      onCheckedChange={(v) => setAnimationPref(item.key, v)}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {settingsTab === "account" && (
            <div className="space-y-4">
              {authUser ? (
                <>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-semibold">Profile &amp; Identity</h3>
                        <p className="text-xs text-[var(--vekko-text-secondary)]">
                          Connected to <span className="font-mono">{serverUrl}</span> as{" "}
                          <strong>{formatUserHandle(authUser.username, authUser.tag)}</strong> (
                          {authUser.email})
                        </p>
                      </div>
                    </div>

                    {/* Live Profile Card Preview */}
                    <div
                      style={previewCardAppearance.inlineStyle}
                      className={cn(
                        "relative overflow-hidden rounded-[var(--vekko-radius-md)] bg-[var(--vekko-bg-elevated)]",
                        previewCardAppearance.className,
                      )}
                    >
                      {previewCardAppearance.overlayGradient && (
                        <div
                          aria-hidden="true"
                          style={{ background: previewCardAppearance.overlayGradient }}
                          className="pointer-events-none absolute inset-0 z-0"
                        />
                      )}
                      <div className="relative z-10 h-24 w-full border-b border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)]">
                        {myBannerUrl && (
                          <img
                            src={myBannerUrl}
                            alt="Profile banner"
                            className="h-full w-full object-cover"
                          />
                        )}
                      </div>
                      <div className="relative z-10 px-3.5 pb-3.5">
                        <div className="-mt-7 mb-2 flex items-end justify-between gap-2">
                          <div className="rounded-full border-4 border-[var(--vekko-bg-elevated)] bg-[var(--vekko-bg-elevated)]">
                            <Avatar
                              name={profileName || authUser.display_name}
                              userId={authUser.id}
                              avatarKey={authUser.avatar_key}
                              size="lg"
                              status={(authUser.status as PresenceStatus) || "online"}
                            />
                          </div>
                          <div className="flex flex-wrap gap-1.5 pt-2">
                            <input
                              ref={avatarInputRef}
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              onChange={(e) => {
                                void handleProfileMediaFile("avatar", e.target.files?.[0]);
                                e.target.value = "";
                              }}
                            />
                            <input
                              ref={bannerInputRef}
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              onChange={(e) => {
                                void handleProfileMediaFile("banner", e.target.files?.[0]);
                                e.target.value = "";
                              }}
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={uploadingMediaKind !== null}
                              onClick={() => avatarInputRef.current?.click()}
                            >
                              {uploadingMediaKind === "avatar" ? "Uploading..." : "Avatar / GIF"}
                            </Button>
                            {authUser.avatar_key && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  void deleteProfileMedia("avatar")
                                    .then(() => setProfileStatusMsg("Avatar removed."))
                                    .catch((e) =>
                                      setProfileStatusMsg(
                                        formatError(e, "Failed to remove avatar"),
                                      ),
                                    )
                                }
                              >
                                Remove Avatar
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={uploadingMediaKind !== null}
                              onClick={() => bannerInputRef.current?.click()}
                            >
                              {uploadingMediaKind === "banner" ? "Uploading..." : "Banner / GIF"}
                            </Button>
                            {authUser.banner_key && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  void deleteProfileMedia("banner")
                                    .then(() => setProfileStatusMsg("Banner removed."))
                                    .catch((e) =>
                                      setProfileStatusMsg(
                                        formatError(e, "Failed to remove banner"),
                                      ),
                                    )
                                }
                              >
                                Remove Banner
                              </Button>
                            )}
                          </div>
                        </div>
                        <p className="text-sm font-bold">{profileName || authUser.display_name}</p>
                        <p className="text-xs font-mono text-[var(--vekko-text-muted)]">
                          {formatUserHandle(
                            profileUsername || authUser.username,
                            profileTag || authUser.tag,
                          )}
                        </p>
                        {profileBio.trim() && (
                          <p className="mt-1.5 text-xs text-[var(--vekko-text-secondary)] whitespace-pre-wrap">
                            {profileBio}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <Input
                        label="Display Name"
                        value={profileName}
                        onChange={(e) => setProfileName(e.target.value)}
                      />
                      <Input
                        label="Username (max 20)"
                        maxLength={20}
                        value={profileUsername}
                        onChange={(e) => setProfileUsername(e.target.value)}
                      />
                      <Input
                        label="#TAG (max 6)"
                        maxLength={6}
                        value={profileTag}
                        onChange={(e) =>
                          setProfileTag(e.target.value.replace(/[^a-zA-Z0-9]/g, "").toUpperCase())
                        }
                      />
                    </div>

                    <label className="block text-xs space-y-1">
                      <span className="font-medium text-[var(--vekko-text-secondary)]">
                        About Me / Bio (separate from status, max 500 chars)
                      </span>
                      <textarea
                        rows={3}
                        maxLength={500}
                        value={profileBio}
                        onChange={(e) => setProfileBio(e.target.value)}
                        placeholder="Tell people a bit about yourself..."
                        className="w-full rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-3 py-2 text-xs text-[var(--vekko-text-primary)] placeholder:text-[var(--vekko-text-muted)] outline-none focus:border-[var(--vekko-accent)]"
                      />
                    </label>

                    {/* Profile Style Customization */}
                    <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)]/60 p-3 space-y-3">
                      <p className="text-xs font-semibold text-[var(--vekko-text-primary)]">
                        Profile Card Style (visible on your profile)
                      </p>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <label className="text-xs space-y-1">
                          <span className="text-[var(--vekko-text-secondary)]">Font</span>
                          <select
                            value={profileStyle.font ?? "default"}
                            onChange={(e) =>
                              setProfileStyle((prev) => ({ ...prev, font: e.target.value }))
                            }
                            className="w-full rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2.5 py-1.5 text-xs"
                          >
                            {PROFILE_FONT_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="text-xs space-y-1">
                          <span className="text-[var(--vekko-text-secondary)]">Border Style</span>
                          <select
                            value={profileStyle.border_style ?? "default"}
                            onChange={(e) =>
                              setProfileStyle((prev) => ({ ...prev, border_style: e.target.value }))
                            }
                            className="w-full rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2.5 py-1.5 text-xs"
                          >
                            {PROFILE_BORDER_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="text-xs space-y-1">
                          <span className="text-[var(--vekko-text-secondary)]">Card Overlay</span>
                          <select
                            value={profileStyle.overlay ?? "none"}
                            onChange={(e) =>
                              setProfileStyle((prev) => ({ ...prev, overlay: e.target.value }))
                            }
                            className="w-full rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2.5 py-1.5 text-xs"
                          >
                            {PROFILE_OVERLAY_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="text-xs space-y-1">
                          <span className="text-[var(--vekko-text-secondary)]">
                            Profile Animation
                          </span>
                          <select
                            value={profileStyle.animation ?? "none"}
                            onChange={(e) =>
                              setProfileStyle((prev) => ({ ...prev, animation: e.target.value }))
                            }
                            className="w-full rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2.5 py-1.5 text-xs"
                          >
                            {PROFILE_ANIMATION_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-[var(--vekko-text-secondary)]">
                          Border Accent:
                        </span>
                        {PROFILE_COLOR_SWATCHES.map((swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            aria-label={`Profile border color ${swatch}`}
                            onClick={() =>
                              setProfileStyle((prev) => ({ ...prev, border_color: swatch }))
                            }
                            style={{ backgroundColor: swatch }}
                            className={cn(
                              "h-5 w-5 rounded-full cursor-pointer transition-transform",
                              profileStyle.border_color === swatch
                                ? "ring-2 ring-white scale-110"
                                : "opacity-80 hover:opacity-100",
                            )}
                          />
                        ))}
                        <input
                          type="color"
                          aria-label="Custom profile border color"
                          value={profileStyle.border_color ?? "#585be8"}
                          onChange={(e) =>
                            setProfileStyle((prev) => ({ ...prev, border_color: e.target.value }))
                          }
                          className="h-6 w-8 cursor-pointer rounded border border-[var(--vekko-border-subtle)] bg-transparent p-0.5"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      {profileStatusMsg ? (
                        <p className="text-xs text-[var(--vekko-ink)]">{profileStatusMsg}</p>
                      ) : (
                        <span />
                      )}
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setProfileStatusMsg(null);
                          void updateMyProfile({
                            display_name: profileName,
                            username: profileUsername,
                            tag: profileTag || undefined,
                            bio: profileBio,
                            profile_style: profileStyle,
                          })
                            .then(() => setProfileStatusMsg("Profile saved."))
                            .catch((e) => setProfileStatusMsg(formatError(e, "Update failed")));
                        }}
                      >
                        Save Profile
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-[var(--vekko-border-subtle)] pt-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-medium text-[var(--vekko-text-muted)]">
                        Active Sessions ({sessions.length})
                      </h4>
                      <div className="flex gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => void revokeOtherSessions()}
                        >
                          Revoke Others
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            closeSettings();
                            void logout();
                          }}
                        >
                          Log Out
                        </Button>
                      </div>
                    </div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {sessions.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-medium">{s.device_name}</span>
                            {s.is_current && (
                              <span className="ml-2 text-[10px] text-[var(--vekko-ink)]">
                                Current
                              </span>
                            )}
                          </div>
                          {!s.is_current && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void revokeSession(s.id)}
                            >
                              Revoke
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <h3 className="text-sm font-semibold">Profile Preview (Offline)</h3>
                  <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3.5 text-xs space-y-1.5">
                    <p>
                      <span className="text-[var(--vekko-text-muted)]">Display Name:</span>{" "}
                      <strong>{currentUser.displayName}</strong>
                    </p>
                    <p>
                      <span className="text-[var(--vekko-text-muted)]">Username:</span> @
                      {currentUser.username}
                    </p>
                    <p>
                      <span className="text-[var(--vekko-text-muted)]">Status:</span>{" "}
                      {currentUser.status}
                    </p>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      closeSettings();
                      void reopenWizard();
                    }}
                  >
                    Connect to a Vekko Server / Run Setup Wizard
                  </Button>
                </>
              )}
            </div>
          )}

          {settingsTab === "voice" && (
            <div className="space-y-4">
              {isTauriRuntime() && (
                <div className="space-y-3 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3.5">
                  <h3 className="text-sm font-semibold">Audio Devices & Mic Test (Native Rust)</h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-xs space-y-1">
                      <span className="text-[var(--vekko-text-secondary)]">Input Device</span>
                      <select
                        value={voiceSettings.input_device ?? ""}
                        onChange={(e) =>
                          void updateVoiceSettings({
                            ...voiceSettings,
                            input_device: e.target.value || null,
                          })
                        }
                        className="w-full rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2 py-1.5 text-xs"
                      >
                        <option value="">System Default</option>
                        {devices.inputs.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs space-y-1">
                      <span className="text-[var(--vekko-text-secondary)]">Output Device</span>
                      <select
                        value={voiceSettings.output_device ?? ""}
                        onChange={(e) =>
                          void updateVoiceSettings({
                            ...voiceSettings,
                            output_device: e.target.value || null,
                          })
                        }
                        className="w-full rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2 py-1.5 text-xs"
                      >
                        <option value="">System Default</option>
                        {devices.outputs.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant={voiceSettings.input_mode === "vad" ? "primary" : "secondary"}
                      onClick={() =>
                        void updateVoiceSettings({ ...voiceSettings, input_mode: "vad" })
                      }
                    >
                      Voice Activity (VAD)
                    </Button>
                    <Button
                      size="sm"
                      variant={voiceSettings.input_mode === "ptt" ? "primary" : "secondary"}
                      onClick={() =>
                        void updateVoiceSettings({ ...voiceSettings, input_mode: "ptt" })
                      }
                    >
                      Push-to-Talk (PTT)
                    </Button>
                    <Button
                      size="sm"
                      variant={loopbackActive ? "danger" : "secondary"}
                      onClick={() => {
                        if (loopbackActive) {
                          void stopAudioTest();
                        } else {
                          void startAudioTest();
                        }
                      }}
                    >
                      {loopbackActive ? "Stop Mic Test" : "Start Mic Loopback Test"}
                    </Button>
                  </div>

                  {voiceSettings.input_mode === "vad" ? (
                    <label className="block text-xs space-y-1">
                      <span className="text-[var(--vekko-text-secondary)]">
                        VAD Threshold: {voiceSettings.vad_threshold_db.toFixed(0)} dB
                      </span>
                      <input
                        type="range"
                        min={-70}
                        max={-10}
                        step={1}
                        value={voiceSettings.vad_threshold_db}
                        onChange={(e) =>
                          void updateVoiceSettings({
                            ...voiceSettings,
                            vad_threshold_db: Number(e.target.value),
                          })
                        }
                        className="w-full"
                      />
                    </label>
                  ) : (
                    <div className="flex items-end gap-2">
                      <Input
                        label="Global Push-to-Talk Shortcut"
                        value={pttDraft}
                        onChange={(e) => setPttDraft(e.target.value)}
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void setPttShortcut(pttDraft)}
                      >
                        Bind
                      </Button>
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[var(--vekko-text-muted)]">
                      <span>Input Level</span>
                      <span>
                        {audioLevel.level_db.toFixed(1)} dB{" "}
                        {audioLevel.speaking ? "(Transmitting)" : ""}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--vekko-bg-canvas)]">
                      <div
                        className="h-full bg-[var(--vekko-accent)] transition-[width]"
                        style={{
                          width: `${Math.max(0, Math.min(100, ((audioLevel.level_db + 90) / 90) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <div>
                      <span className="text-xs font-medium">AI Noise Suppression (RNNoise)</span>
                      <p className="text-[11px] text-[var(--vekko-text-secondary)]">
                        Uses RNNoise for the native mic test and WebRTC noise suppression for calls.
                      </p>
                    </div>
                    <Switch
                      aria-label="AI Noise Suppression (RNNoise)"
                      checked={voiceSettings.rnnoise_enabled ?? true}
                      onCheckedChange={(v) =>
                        void updateVoiceSettings({ ...voiceSettings, rnnoise_enabled: v })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs font-medium">
                      Hide IP in P2P Calls (TURN Relay Only)
                    </span>
                    <Switch
                      aria-label="Hide IP in P2P Calls"
                      checked={voiceSettings.hide_ip_relay_only}
                      onCheckedChange={(v) =>
                        void updateVoiceSettings({ ...voiceSettings, hide_ip_relay_only: v })
                      }
                    />
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-sm font-semibold">Media Routing Preference</h3>
                <p className="text-xs text-[var(--vekko-text-secondary)]">
                  Controls call-level routing: Automatic (P2P ≤3, auto-upgrade to Vekko str0m SFU at
                  4+ or on 3-party screen share), Prefer P2P, or Prefer SFU (hides IP).
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(
                    [
                      { id: "automatic", label: "Automatic" },
                      { id: "prefer_p2p", label: "Prefer P2P (≤3)" },
                      { id: "prefer_sfu", label: "Prefer SFU (Hide IP)" },
                    ] satisfies { id: RoutingPreference; label: string }[]
                  ).map((opt) => {
                    const activePref = isTauriRuntime()
                      ? voiceSettings.routing_preference
                      : routingPreference;
                    return (
                      <Button
                        key={opt.id}
                        variant={activePref === opt.id ? "primary" : "secondary"}
                        size="sm"
                        onClick={() => {
                          setRoutingPreference(opt.id);
                          if (isTauriRuntime()) {
                            void updateVoiceSettings({
                              ...voiceSettings,
                              routing_preference: opt.id,
                            });
                          }
                        }}
                      >
                        {opt.label}
                      </Button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold flex items-center gap-1.5">
                      <Camera className="h-3.5 w-3.5 text-[var(--vekko-ink)]" />
                      Camera & Screen Sharing
                    </h4>
                    <p className="text-[11px] text-[var(--vekko-text-secondary)]">
                      Configure video resolution, simulcast, and system audio capture.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant={cameraPreviewActive ? "danger" : "secondary"}
                    onClick={() => setCameraPreviewActive((v) => !v)}
                  >
                    {cameraPreviewActive ? "Stop Preview" : "Test Camera"}
                  </Button>
                </div>

                {cameraPreviewError && <p className="text-xs text-red-400">{cameraPreviewError}</p>}

                {cameraPreviewActive && (
                  <div className="overflow-hidden rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-black aspect-video max-h-48">
                    <video
                      ref={cameraPreviewRef}
                      autoPlay
                      playsInline
                      muted
                      className="h-full w-full object-contain"
                    />
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="text-xs space-y-1">
                    <span className="text-[var(--vekko-text-secondary)]">Camera Device</span>
                    <select
                      value={voiceSettings.camera_device ?? ""}
                      onChange={(e) =>
                        void updateVoiceSettings({
                          ...voiceSettings,
                          camera_device: e.target.value || null,
                        })
                      }
                      className="w-full rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2 py-1.5 text-xs"
                    >
                      <option value="">System Default</option>
                      {cameraDevices.map((d, idx) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Camera ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-xs space-y-1">
                    <span className="text-[var(--vekko-text-secondary)]">Camera Resolution</span>
                    <select
                      value={voiceSettings.camera_resolution}
                      onChange={(e) =>
                        void updateVoiceSettings({
                          ...voiceSettings,
                          camera_resolution: e.target.value,
                        })
                      }
                      className="w-full rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2 py-1.5 text-xs"
                    >
                      <option value="480p30">480p · 30 fps</option>
                      <option value="720p30">720p · 30 fps</option>
                      <option value="1080p30">1080p · 30 fps</option>
                    </select>
                  </label>

                  <label className="text-xs space-y-1">
                    <span className="text-[var(--vekko-text-secondary)]">Screen Resolution</span>
                    <select
                      value={voiceSettings.screen_resolution}
                      onChange={(e) =>
                        void updateVoiceSettings({
                          ...voiceSettings,
                          screen_resolution: e.target.value,
                        })
                      }
                      className="w-full rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] px-2 py-1.5 text-xs"
                    >
                      <option value="audio_only">Audio Only</option>
                      <option value="360p15">360p · 15 fps</option>
                      <option value="720p30">720p · 30 fps</option>
                      <option value="720p60">720p · 60 fps</option>
                      <option value="1080p30">1080p · 30 fps</option>
                      <option value="1080p60">1080p · 60 fps</option>
                      <option value="1440p30">1440p · 30 fps</option>
                      <option value="1440p60">1440p · 60 fps</option>
                      <option value="2160p30">4K (2160p) · 30 fps</option>
                      <option value="2160p60">4K (2160p) · 60 fps</option>
                    </select>
                  </label>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs font-medium">Share System Audio with Screen</span>
                  <Switch
                    aria-label="Share System Audio with Screen"
                    checked={voiceSettings.screen_share_audio}
                    onCheckedChange={(v) =>
                      void updateVoiceSettings({ ...voiceSettings, screen_share_audio: v })
                    }
                  />
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Adaptive Simulcast Video</span>
                  <Switch
                    aria-label="Adaptive Simulcast Video"
                    checked={voiceSettings.simulcast_enabled}
                    onCheckedChange={(v) =>
                      void updateVoiceSettings({ ...voiceSettings, simulcast_enabled: v })
                    }
                  />
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-[var(--vekko-border-subtle)]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Default speaker test</span>
                  <button
                    type="button"
                    className="rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] px-3 py-1.5 text-xs hover:bg-[var(--vekko-bg-elevated)]"
                    onClick={playNotificationSound}
                  >
                    Play test sound
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Echo Cancellation (this session)</span>
                  <Switch
                    aria-label="Echo Cancellation"
                    checked={echoCancellation}
                    onCheckedChange={setEchoCancellation}
                  />
                </div>
                {isTauriRuntime() && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium">Automatic Gain Control</span>
                    <Switch
                      aria-label="Automatic Gain Control"
                      checked={voiceSettings.agc_enabled}
                      onCheckedChange={(v) =>
                        void updateVoiceSettings({ ...voiceSettings, agc_enabled: v })
                      }
                    />
                  </div>
                )}
                <div className="text-xs text-[var(--vekko-text-secondary)]">
                  Microphone changes apply the next time you connect. If your selected input is
                  unavailable, WebRTC may use the system default.
                </div>
              </div>
            </div>
          )}

          {settingsTab === "notifications" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">
                    Notification Preferences {authUser ? "" : "(Preview)"}
                  </h3>
                  <p className="text-xs text-[var(--vekko-text-secondary)]">
                    Configure native OS desktop notifications, sounds, and mute rules. Do Not
                    Disturb automatically suppresses popups and sounds.
                  </p>
                </div>
                {authUser && (
                  <Button size="sm" variant="secondary" onClick={() => void sendTestNotification()}>
                    Test Notification
                  </Button>
                )}
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Desktop Notifications</span>
                  <Switch
                    aria-label="Desktop Notifications"
                    checked={authUser ? notifPrefs.desktop_notifications : desktopNotifications}
                    onCheckedChange={(v) => {
                      setNotificationToggle("desktopNotifications", v);
                      if (authUser) {
                        void updateNotifPrefs({ ...notifPrefs, desktop_notifications: v });
                      }
                    }}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Notification Sounds</span>
                  <Switch
                    aria-label="Notification Sounds"
                    checked={authUser ? notifPrefs.notification_sounds : notificationSounds}
                    onCheckedChange={(v) => {
                      setNotificationToggle("notificationSounds", v);
                      if (authUser) {
                        void updateNotifPrefs({ ...notifPrefs, notification_sounds: v });
                      }
                    }}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium">Show Private Message Previews</span>
                  <Switch
                    aria-label="Show Private Message Previews"
                    checked={authUser ? notifPrefs.show_message_previews : showMessagePreviews}
                    onCheckedChange={(v) => {
                      setNotificationToggle("showMessagePreviews", v);
                      if (authUser) {
                        void updateNotifPrefs({ ...notifPrefs, show_message_previews: v });
                      }
                    }}
                  />
                </div>
                {authUser && (
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium">Mentions Only in Community Channels</span>
                    <Switch
                      aria-label="Mentions Only in Community Channels"
                      checked={notifPrefs.mentions_only}
                      onCheckedChange={(v) =>
                        void updateNotifPrefs({ ...notifPrefs, mentions_only: v })
                      }
                    />
                  </div>
                )}
              </div>

              {authUser &&
                (notifPrefs.muted_community_ids.length > 0 ||
                  notifPrefs.muted_channel_ids.length > 0) && (
                  <div className="space-y-2 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3">
                    <h4 className="text-xs font-semibold">Muted Communities & Channels</h4>
                    <div className="flex flex-wrap gap-2">
                      {notifPrefs.muted_community_ids.map((cid) => (
                        <Button
                          key={cid}
                          size="sm"
                          variant="secondary"
                          onClick={() => void toggleMuteCommunity(cid)}
                        >
                          Unmute Community ({cid.slice(0, 8)})
                        </Button>
                      ))}
                      {notifPrefs.muted_channel_ids.map((chid) => (
                        <Button
                          key={chid}
                          size="sm"
                          variant="secondary"
                          onClick={() => void toggleMuteChannel(chid)}
                        >
                          Unmute Channel ({chid.slice(0, 8)})
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
            </div>
          )}

          {settingsTab === "desktop" && (
            <div className="space-y-4">
              {desktopError && (
                <div
                  role="alert"
                  className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-danger)]/40 bg-[var(--vekko-danger)]/10 p-3 text-xs text-[var(--vekko-danger)]"
                >
                  {desktopError}
                </div>
              )}
              {desktopNotice && (
                <div
                  role="status"
                  className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-accent)]/40 bg-[var(--vekko-accent-subtle)] p-3 text-xs text-[var(--vekko-ink)]"
                >
                  {desktopNotice}
                </div>
              )}

              <div className="space-y-3 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3.5">
                <h3 className="text-sm font-semibold">Window and startup</h3>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-medium">Minimize to system tray on close</p>
                    <p className="text-[11px] text-[var(--vekko-text-secondary)]">
                      Closing the window keeps Vekko running in the tray
                    </p>
                  </div>
                  <Switch
                    aria-label="Minimize to system tray on close"
                    checked={desktopSettings.minimize_to_tray}
                    onCheckedChange={(v) =>
                      void saveDesktopSettings({ ...desktopSettings, minimize_to_tray: v })
                    }
                  />
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-medium">Launch Vekko on startup</p>
                    <p className="text-[11px] text-[var(--vekko-text-secondary)]">
                      Start Vekko automatically when you sign in to your computer
                    </p>
                  </div>
                  <Switch
                    aria-label="Launch Vekko on startup"
                    checked={desktopSettings.launch_on_boot}
                    onCheckedChange={(v) =>
                      void saveDesktopSettings({ ...desktopSettings, launch_on_boot: v })
                    }
                  />
                </div>
                {isTauriRuntime() && (
                  <div className="flex justify-end pt-1">
                    <Button size="sm" variant="danger" onClick={() => void desktopQuit()}>
                      Quit Vekko
                    </Button>
                  </div>
                )}
              </div>

              <div className="space-y-3 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3.5">
                <div>
                  <h3 className="text-sm font-semibold">Global hotkeys</h3>
                  <p className="text-[11px] text-[var(--vekko-text-secondary)]">
                    Examples: <kbd className="font-mono">CommandOrControl+Shift+M</kbd>,{" "}
                    <kbd className="font-mono">F9</kbd>, <kbd className="font-mono">Alt+D</kbd>
                  </p>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <Input
                    label="Toggle Mute Shortcut"
                    placeholder="CommandOrControl+Shift+U"
                    value={muteDraft}
                    onChange={(e) => setMuteDraft(e.target.value)}
                  />
                  <Input
                    label="Toggle Deafen Shortcut"
                    placeholder="CommandOrControl+Shift+D"
                    value={deafenDraft}
                    onChange={(e) => setDeafenDraft(e.target.value)}
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setMuteDraft("");
                      setDeafenDraft("");
                      void saveDesktopSettings(
                        { ...desktopSettings, mute_shortcut: null, deafen_shortcut: null },
                        "Cleared Mute and Deafen hotkeys.",
                      );
                    }}
                  >
                    Clear hotkeys
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() =>
                      void saveDesktopSettings(
                        {
                          ...desktopSettings,
                          mute_shortcut: muteDraft.trim() || null,
                          deafen_shortcut: deafenDraft.trim() || null,
                        },
                        "Saved global hotkeys.",
                      )
                    }
                  >
                    Save hotkeys
                  </Button>
                </div>
              </div>

              <div className="space-y-3 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">App updates</h3>
                    <p className="text-[11px] text-[var(--vekko-text-secondary)]">
                      Verifies SHA-256 checksums, applies the update in place, and restarts Vekko
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={checkingUpdate}
                    onClick={() => void handleCheckUpdates()}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Check for updates</span>
                  </Button>
                </div>

                {updateResult && (
                  <div className="space-y-2 rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">
                        {updateResult.update_available
                          ? `Update available: v${updateResult.latest_version}`
                          : `Up to date (v${updateResult.current_version})`}
                      </span>
                      <a
                        href={updateResult.release_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[var(--vekko-ink)] hover:underline"
                      >
                        Release notes
                      </a>
                    </div>
                    {updateResult.update_available && updateResult.release_notes && (
                      <p className="line-clamp-4 whitespace-pre-wrap text-[11px] text-[var(--vekko-text-secondary)]">
                        {updateResult.release_notes}
                      </p>
                    )}
                    {updateResult.update_available &&
                      updateResult.checksums_url &&
                      (updateResult.portable_url || updateResult.installer_url) && (
                        <div className="space-y-2">
                          <Button
                            size="sm"
                            variant="primary"
                            loading={installingUpdate}
                            onClick={() => void handleInstallUpdate()}
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Update &amp; restart to v{updateResult.latest_version}</span>
                          </Button>
                          {updateProgress && (
                            <div className="space-y-1">
                              <p className="text-[11px] text-[var(--vekko-text-secondary)]">
                                {updateProgress.detail}
                              </p>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--vekko-bg-elevated)]">
                                <div
                                  className="h-full rounded-full bg-[var(--vekko-accent)] transition-[width] duration-150"
                                  style={{
                                    width: `${Math.max(5, Math.min(100, updateProgress.percent))}%`,
                                  }}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                  </div>
                )}
              </div>
            </div>
          )}

          {settingsTab === "admin" && authUser?.is_server_admin && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">Server Admin Dashboard</h3>
                  <p className="text-[11px] text-[var(--vekko-text-secondary)]">
                    Instance metrics, communities, audit events, and SMTP verification
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={adminLoading}
                  onClick={() => {
                    setAdminLoading(true);
                    setAdminError(null);
                    void Promise.all([adminGetOverview(), adminListAuditLogs(30)])
                      .then(([ov, logs]) => {
                        setAdminOverview(ov);
                        setAdminAuditLogs(logs);
                      })
                      .catch((err) => setAdminError(formatError(err)))
                      .finally(() => setAdminLoading(false));
                  }}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Refresh</span>
                </Button>
              </div>

              {adminError && (
                <p className="rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-danger)]/40 bg-[var(--vekko-danger)]/10 p-2 text-xs text-[var(--vekko-danger)]">
                  {adminError}
                </p>
              )}

              {adminOverview && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    {[
                      {
                        label: "Users",
                        value: `${adminOverview.user_count} (${adminOverview.verified_user_count} verified)`,
                      },
                      { label: "Online Now", value: String(adminOverview.online_users_count) },
                      { label: "Communities", value: String(adminOverview.community_count) },
                      { label: "Messages", value: String(adminOverview.message_count) },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-2.5"
                      >
                        <p className="text-[11px] text-[var(--vekko-text-muted)]">{stat.label}</p>
                        <p className="mt-0.5 font-semibold">{stat.value}</p>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3 space-y-2">
                    <p className="text-xs font-semibold">
                      Communities ({adminOverview.communities.length}) · Server v
                      {adminOverview.server_version}
                    </p>
                    <div className="max-h-32 overflow-y-auto space-y-1 text-xs">
                      {adminOverview.communities.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between rounded bg-[var(--vekko-bg-canvas)] px-2.5 py-1.5"
                        >
                          <span className="font-medium truncate">
                            {c.name}{" "}
                            <span className="text-[11px] text-[var(--vekko-text-muted)]">
                              by @{c.owner_username}
                            </span>
                          </span>
                          <span className="text-[11px] text-[var(--vekko-text-secondary)]">
                            {c.member_count} members · {c.channel_count} ch
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3 space-y-2">
                <p className="text-xs font-semibold">Test SMTP Delivery</p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!smtpRecipient.trim()) return;
                    setSmtpSending(true);
                    setSmtpResult(null);
                    setAdminError(null);
                    void adminTestSmtp(smtpRecipient.trim())
                      .then((res) => setSmtpResult(res.message))
                      .catch((err) => setAdminError(formatError(err)))
                      .finally(() => setSmtpSending(false));
                  }}
                  className="flex gap-2 items-end"
                >
                  <Input
                    label="Recipient Email"
                    placeholder="admin@example.com"
                    value={smtpRecipient}
                    onChange={(e) => setSmtpRecipient(e.target.value)}
                  />
                  <Button type="submit" size="sm" variant="primary" loading={smtpSending}>
                    Send Test
                  </Button>
                </form>
                {smtpResult && <p className="text-xs text-emerald-400">{smtpResult}</p>}
              </div>

              {adminAuditLogs.length > 0 && (
                <div className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3 space-y-1.5">
                  <p className="text-xs font-semibold">Recent Instance Audit Log</p>
                  <div className="max-h-32 overflow-y-auto space-y-1 text-[11px]">
                    {adminAuditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between rounded bg-[var(--vekko-bg-canvas)] px-2 py-1"
                      >
                        <span>
                          {log.actor_name} · <span className="font-mono">{log.action}</span>
                        </span>
                        <span className="text-[var(--vekko-text-muted)]">
                          {new Date(log.created_at).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {settingsTab === "diagnostics" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-[var(--vekko-ink)]" />
                  <h3 className="text-sm font-semibold">Rust Core IPC Diagnostics</h3>
                </div>
                <Button variant="secondary" size="sm" onClick={() => void verifyCoreIpc()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Re-verify IPC</span>
                </Button>
              </div>

              {ipcState.status === "loading" && (
                <p className="text-xs text-[var(--vekko-text-secondary)]">
                  Querying Tauri Rust core runtime...
                </p>
              )}

              {ipcState.status === "error" && (
                <div
                  role="alert"
                  className="rounded-[var(--vekko-radius-md)] border border-[var(--vekko-danger)]/40 bg-[var(--vekko-danger)]/10 p-3 text-xs text-[var(--vekko-danger)]"
                >
                  {ipcState.message}
                </div>
              )}

              {ipcState.status === "ready" && (
                <dl className="grid grid-cols-2 gap-3 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3.5 text-xs">
                  <div>
                    <dt className="text-[var(--vekko-text-muted)]">Core Ping</dt>
                    <dd className="font-mono text-[var(--vekko-success)] flex items-center gap-1 mt-0.5">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{ipcState.ping}</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--vekko-text-muted)]">Version / Protocol</dt>
                    <dd className="font-mono mt-0.5">
                      v{ipcState.info.app_version} (v{ipcState.info.protocol_version})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--vekko-text-muted)]">Platform Target</dt>
                    <dd className="font-mono mt-0.5">
                      {ipcState.info.os} / {ipcState.info.arch}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--vekko-text-muted)]">Media Engine</dt>
                    <dd className="mt-0.5">{ipcState.info.media_engine_target}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[var(--vekko-text-muted)]">Log Directory</dt>
                    <dd className="font-mono text-[11px] break-all text-[var(--vekko-text-secondary)] mt-0.5">
                      {ipcState.info.log_directory}
                    </dd>
                  </div>
                </dl>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

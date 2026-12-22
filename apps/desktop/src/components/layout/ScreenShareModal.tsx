import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppWindow, Monitor, RefreshCw, Volume2 } from "lucide-react";

import { formatError, screenListSources, type ScreenSourceDto } from "../../lib/ipc";
import { parseResolutionAndFps } from "../../lib/nativeScreenShare";
import { Button, Modal, SlidingTabs, Switch } from "../ui";

export interface ScreenShareSelection {
  sourceId: string | null;
  resolution: string;
  shareAudio: boolean;
  label: string;
  kind: "screen" | "window" | "system";
  sourceWidth?: number;
  sourceHeight?: number;
}

type QualityTier = "audio_only" | "360" | "720" | "1080" | "1440" | "2160";
type FpsTier = "15" | "30" | "60";

const QUALITY_OPTIONS: { id: QualityTier; label: string }[] = [
  { id: "audio_only", label: "Audio Only" },
  { id: "360", label: "360p" },
  { id: "720", label: "720p" },
  { id: "1080", label: "1080p" },
  { id: "1440", label: "1440p" },
  { id: "2160", label: "4K" },
];

const FPS_OPTIONS: { id: FpsTier; label: string }[] = [
  { id: "15", label: "15 FPS" },
  { id: "30", label: "30 FPS" },
  { id: "60", label: "60 FPS" },
];

function splitPreset(preset: string): { tier: QualityTier; fps: FpsTier } {
  if (preset === "audio_only") {
    return { tier: "audio_only", fps: "30" };
  }
  const match = /^(\d+)p(\d+)$/.exec(preset.trim());
  const rawTier = match?.[1] ?? "1080";
  const rawFps = match?.[2] ?? "30";
  const tier: QualityTier =
    rawTier === "360" ||
    rawTier === "720" ||
    rawTier === "1080" ||
    rawTier === "1440" ||
    rawTier === "2160"
      ? rawTier
      : "1080";
  const fps: FpsTier = rawFps === "15" || rawFps === "30" || rawFps === "60" ? rawFps : "30";
  return { tier, fps };
}

export function ScreenShareModal({
  open,
  onOpenChange,
  defaultResolution,
  defaultAudio,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultResolution: string;
  defaultAudio: boolean;
  onConfirm: (selection: ScreenShareSelection) => Promise<void>;
}) {
  const [tab, setTab] = useState<"window" | "screen">("window");
  const [sources, setSources] = useState<ScreenSourceDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const initial = splitPreset(defaultResolution || "1080p30");
  const [qualityTier, setQualityTier] = useState<QualityTier>(initial.tier);
  const [fpsTier, setFpsTier] = useState<FpsTier>(initial.fps);
  const [shareAudio, setShareAudio] = useState<boolean>(defaultAudio);
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refreshingRef = useRef(false);
  const startingRef = useRef(false);
  startingRef.current = starting;

  const resolution = qualityTier === "audio_only" ? "audio_only" : `${qualityTier}p${fpsTier}`;

  const loadSources = useCallback(async (silent = false) => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const list = await screenListSources();
      setSources(list);
      const firstWin = list.find((s) => s.kind === "window");
      const firstScr = list.find((s) => s.kind === "screen");
      setSelectedId((prev) => (list.some((s) => s.id === prev) ? prev : null));
      if (!silent && !firstWin && firstScr) {
        setTab("screen");
      }
    } catch (err) {
      setSelectedId(null);
      setSources([]);
      if (!silent) {
        setError(formatError(err, "Failed to enumerate screens and applications."));
      }
    } finally {
      refreshingRef.current = false;
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  // Only initialize defaults when the modal transitions to open (never reset on `starting`!).
  useEffect(() => {
    if (!open) return;
    setSelectedId(null);
    setTab("window");
    setSources([]);
    const parsed = splitPreset(defaultResolution || "1080p30");
    setQualityTier(parsed.tier);
    setFpsTier(parsed.fps);
    setShareAudio(parsed.tier === "audio_only" ? true : defaultAudio);
    void loadSources(false);

    const timer = window.setInterval(() => {
      if (!startingRef.current) {
        void loadSources(true);
      }
    }, 2500);

    return () => {
      window.clearInterval(timer);
    };
  }, [open, defaultResolution, defaultAudio, loadSources]);

  const filtered = useMemo(
    () => sources.filter((s) => (tab === "screen" ? s.kind === "screen" : s.kind === "window")),
    [sources, tab],
  );

  const selected = filtered.find((s) => s.id === selectedId) ?? null;

  const effective = useMemo(
    () => parseResolutionAndFps(resolution, selected?.width, selected?.height),
    [resolution, selected?.width, selected?.height],
  );

  const isCappedToSource =
    !effective.audioOnly &&
    selected != null &&
    selected.width > 0 &&
    selected.height > 0 &&
    (effective.width <
      Number(
        qualityTier === "2160"
          ? 3840
          : qualityTier === "1440"
            ? 2560
            : qualityTier === "1080"
              ? 1920
              : qualityTier === "720"
                ? 1280
                : 640,
      ) ||
      effective.height <
        Number(
          qualityTier === "2160"
            ? 2160
            : qualityTier === "1440"
              ? 1440
              : qualityTier === "1080"
                ? 1080
                : qualityTier === "720"
                  ? 720
                  : 360,
        ));

  const handleQualityChange = (nextTier: QualityTier) => {
    setQualityTier(nextTier);
    if (nextTier === "audio_only") {
      setShareAudio(true);
    } else if (nextTier === "360" && qualityTier !== "360") {
      setFpsTier("15");
    } else if (qualityTier === "audio_only" && fpsTier === "15") {
      setFpsTier("30");
    }
  };

  const handleConfirm = async (system = false) => {
    if (starting || (system ? effective.audioOnly : !selected || loading)) return;
    setStarting(true);
    setError(null);
    try {
      await onConfirm(
        !selected || system
          ? { sourceId: null, resolution, shareAudio, label: "System picker", kind: "system" }
          : {
              sourceId: selected.id,
              resolution,
              shareAudio: qualityTier === "audio_only" ? true : shareAudio,
              label: selected.title,
              kind: selected.kind === "screen" ? "screen" : "window",
              sourceWidth: selected.width,
              sourceHeight: selected.height,
            },
      );
      onOpenChange(false);
    } catch (err) {
      setError(formatError(err, "Failed to start screen share."));
    } finally {
      setStarting(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Share Screen or Application"
      description="Select a window for app audio or a display for system audio."
      className="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SlidingTabs<"window" | "screen">
            items={[
              {
                id: "window",
                label: "Applications",
                icon: <AppWindow className="h-3.5 w-3.5" />,
              },
              {
                id: "screen",
                label: "Screens",
                icon: <Monitor className="h-3.5 w-3.5" />,
              },
            ]}
            value={tab}
            onChange={(next) => {
              setTab(next);
              setSelectedId(null);
            }}
          />

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Auto-updating
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void loadSources(false)}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-[var(--vekko-radius-sm)] border border-[var(--vekko-danger)]/40 bg-[var(--vekko-danger)]/10 px-3 py-2 text-xs text-[var(--vekko-danger)]"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-64 overflow-y-auto pr-1">
          {filtered.map((src) => {
            const active = selected?.id === src.id;
            return (
              <button
                key={src.id}
                type="button"
                aria-pressed={active}
                disabled={starting}
                onClick={() => setSelectedId(src.id)}
                className={`group flex flex-col overflow-hidden rounded-[var(--vekko-radius-md)] border text-left transition-colors cursor-pointer ${
                  active
                    ? "border-[var(--vekko-accent)] ring-2 ring-[var(--vekko-accent)]/40 bg-[var(--vekko-bg-elevated)]"
                    : "border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] hover:border-[var(--vekko-accent)]/60"
                }`}
              >
                <div className="aspect-video w-full bg-black/80 overflow-hidden flex items-center justify-center">
                  {src.thumbnail_data_url ? (
                    <img
                      src={src.thumbnail_data_url}
                      alt={src.title}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <Monitor className="h-6 w-6 text-[var(--vekko-text-muted)]" />
                  )}
                </div>
                <div className="p-2 space-y-0.5">
                  <p className="truncate text-xs font-medium text-[var(--vekko-text-primary)]">
                    {src.title}
                  </p>
                  <p className="truncate text-[10px] text-[var(--vekko-text-muted)]">
                    {src.app_name ?? "Display"} · {src.width}×{src.height}
                  </p>
                </div>
              </button>
            );
          })}
          {!loading && filtered.length === 0 && (
            <p className="col-span-full py-8 text-center text-xs text-[var(--vekko-text-muted)]">
              No {tab === "screen" ? "displays" : "visible application windows"} found.
            </p>
          )}
        </div>

        <div className="space-y-3 rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <span className="block text-[11px] font-medium text-[var(--vekko-text-secondary)]">
                Stream Quality
              </span>
              <SlidingTabs<QualityTier>
                items={QUALITY_OPTIONS}
                value={qualityTier}
                onChange={handleQualityChange}
              />
            </div>

            <div
              className={`space-y-1 transition-opacity ${
                qualityTier === "audio_only" ? "opacity-40 pointer-events-none" : ""
              }`}
            >
              <span className="block text-[11px] font-medium text-[var(--vekko-text-secondary)]">
                Frame Rate
              </span>
              <SlidingTabs<FpsTier> items={FPS_OPTIONS} value={fpsTier} onChange={setFpsTier} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[var(--vekko-border-subtle)]/70">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--vekko-text-primary)]">
                <Volume2 className="h-3.5 w-3.5 text-[var(--vekko-accent)]" />
                <span>{tab === "window" ? "Share Application Audio" : "Share System Audio"}</span>
              </div>
              <p className="text-[11px] text-[var(--vekko-text-muted)]">
                {effective.audioOnly
                  ? "Audio only. No video frames are captured."
                  : isCappedToSource
                    ? `Effective: ${effective.width}×${effective.height} @ ${effective.fps} FPS (capped to source)`
                    : `Target: ${effective.width}×${effective.height} @ ${effective.fps} FPS`}
              </p>
              {tab === "window" && (shareAudio || effective.audioOnly) && (
                <p className="text-[11px] text-[var(--vekko-text-secondary)]">
                  Includes audio from the app and its child processes, including other windows they
                  own.
                </p>
              )}
            </div>
            <Switch
              checked={qualityTier === "audio_only" ? true : shareAudio}
              disabled={qualityTier === "audio_only"}
              onCheckedChange={setShareAudio}
              aria-label="Share Audio"
            />
          </div>
        </div>

        {!effective.audioOnly && typeof navigator.mediaDevices?.getDisplayMedia === "function" && (
          <div className="flex items-center gap-3 rounded-xl bg-[var(--vekko-bg-elevated)] p-3">
            <div className="flex-1 text-xs text-[var(--vekko-text-secondary)]">
              <strong className="block text-sm text-[var(--vekko-text-primary)]">
                Direct capture · best for 60 FPS
              </strong>
              Choose a source in the system picker. Audio depends on the selected source. Use the
              app list above for isolated game audio.
            </div>
            <Button disabled={starting} onClick={() => void handleConfirm(true)}>
              Open system picker
            </Button>
          </div>
        )}
        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)] py-3">
          <p
            role="status"
            className="mr-auto min-w-0 flex-1 basis-40 truncate text-sm text-[var(--vekko-text-secondary)]"
            title={selected?.title}
          >
            {selected ? selected.title : "Select a source to share"}
          </p>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={starting}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!selected || starting || loading}
            loading={starting}
            onClick={() => void handleConfirm()}
          >
            {qualityTier === "audio_only" ? "Share audio" : "Start sharing"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

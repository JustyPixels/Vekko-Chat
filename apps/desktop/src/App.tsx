import { useCallback, useEffect, useState } from "react";

import { AuthScreen } from "./components/auth/AuthScreen";
import { AppShell } from "./components/layout/AppShell";
import { TitleBar } from "./components/layout/TitleBar";
import { OnboardingWizard } from "./components/onboarding/OnboardingWizard";
import { Button, LoadingState, TextEditContextMenu, VekkoTooltipProvider } from "./components/ui";
import { VekkoLogo } from "./components/VekkoLogo";
import {
  formatError,
  isTauriRuntime,
  listenUpdaterProgress,
  updaterCheck,
  updaterInstall,
  type UpdateCheckResult,
} from "./lib/ipc";
import { useAuthStore } from "./stores/authStore";
import { useThemeStore } from "./stores/themeStore";

type StartupGateState = "checking" | "updating" | "ready";

export function App() {
  const { bootstrapped, wizardCompleted, previewBypass, user, bootstrap } = useAuthStore();
  const { stepUiZoom, resetUiZoom } = useThemeStore();
  const [zoomNotice, setZoomNotice] = useState<string | null>(null);
  const [updateGate, setUpdateGate] = useState<StartupGateState>(() =>
    isTauriRuntime() ? "checking" : "ready",
  );
  const [updateVersion, setUpdateVersion] = useState<string | null>(null);
  const [updatePercent, setUpdatePercent] = useState(0);
  const [updateDetail, setUpdateDetail] = useState("Checking for updates...");
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [pendingRelease, setPendingRelease] = useState<UpdateCheckResult | null>(null);

  const runStartupUpdate = useCallback(async () => {
    if (!isTauriRuntime()) {
      setUpdateGate("ready");
      return;
    }

    let cancelled = false;
    setUpdateGate("checking");
    setUpdateError(null);
    setUpdatePercent(0);
    setUpdateDetail("Checking for updates...");

    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listenUpdaterProgress((evt) => {
        if (!cancelled) {
          setUpdatePercent(evt.percent);
          setUpdateDetail(evt.detail);
        }
      });

      const checkPromise = updaterCheck();
      const timeoutPromise = new Promise<null>((resolve) => {
        window.setTimeout(() => resolve(null), 6000);
      });
      const result = await Promise.race([checkPromise, timeoutPromise]);

      if (!result || !result.update_available || !result.checksums_url) {
        setUpdateGate("ready");
        return;
      }
      if (!result.portable_url && !result.installer_url) {
        setUpdateGate("ready");
        return;
      }

      setPendingRelease(result);
      setUpdateVersion(result.latest_version);
      setUpdateGate("updating");
      setUpdateDetail(`Downloading Vekko v${result.latest_version}...`);

      await updaterInstall({
        portableUrl: result.portable_url,
        installerUrl: result.installer_url,
        checksumsUrl: result.checksums_url,
      });
    } catch (err) {
      if (!cancelled) {
        setUpdateError(formatError(err, "Update failed."));
      }
    } finally {
      unlisten?.();
    }

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    let unlisten: (() => void) | undefined;

    const start = async () => {
      try {
        unlisten = await listenUpdaterProgress((evt) => {
          if (!active) return;
          setUpdatePercent(evt.percent);
          setUpdateDetail(evt.detail);
        });

        const timeoutPromise = new Promise<null>((resolve) => {
          window.setTimeout(() => resolve(null), 6000);
        });
        const result = await Promise.race([updaterCheck(), timeoutPromise]);
        if (!active) return;

        if (
          !result ||
          !result.update_available ||
          !result.checksums_url ||
          (!result.portable_url && !result.installer_url)
        ) {
          setUpdateGate("ready");
          return;
        }

        setPendingRelease(result);
        setUpdateVersion(result.latest_version);
        setUpdateGate("updating");
        setUpdateDetail(`Downloading Vekko v${result.latest_version}...`);

        await updaterInstall({
          portableUrl: result.portable_url,
          installerUrl: result.installer_url,
          checksumsUrl: result.checksums_url,
        });
      } catch (err) {
        if (!active) return;
        if (updateGate === "checking") {
          setUpdateGate("ready");
        } else {
          setUpdateError(formatError(err, "Failed applying update."));
        }
      }
    };

    void start();
    return () => {
      active = false;
      unlisten?.();
    };
    // Run once on desktop startup
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (updateGate === "ready") {
      void bootstrap();
    }
  }, [updateGate, bootstrap]);

  useEffect(() => {
    let hideTimer: number | undefined;
    const showZoom = (val: number) => {
      setZoomNotice(`${Math.round(val * 100)}%`);
      if (hideTimer) window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => setZoomNotice(null), 1200);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key === "=" || e.key === "+" || e.code === "NumpadAdd") {
        e.preventDefault();
        showZoom(stepUiZoom(0.05));
      } else if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") {
        e.preventDefault();
        showZoom(stepUiZoom(-0.05));
      } else if (e.key === "0" || e.code === "Numpad0") {
        e.preventDefault();
        showZoom(resetUiZoom());
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (hideTimer) window.clearTimeout(hideTimer);
    };
  }, [stepUiZoom, resetUiZoom]);

  const retryPendingInstall = async () => {
    if (!pendingRelease?.checksums_url) {
      void runStartupUpdate();
      return;
    }
    setUpdateError(null);
    setUpdatePercent(0);
    setUpdateDetail(`Downloading Vekko v${pendingRelease.latest_version}...`);
    let unlisten: (() => void) | undefined;
    try {
      unlisten = await listenUpdaterProgress((evt) => {
        setUpdatePercent(evt.percent);
        setUpdateDetail(evt.detail);
      });
      await updaterInstall({
        portableUrl: pendingRelease.portable_url,
        installerUrl: pendingRelease.installer_url,
        checksumsUrl: pendingRelease.checksums_url,
      });
    } catch (err) {
      setUpdateError(formatError(err, "Failed applying update."));
    } finally {
      unlisten?.();
    }
  };

  const renderScreen = () => {
    if (updateGate !== "ready") {
      return (
        <div className="flex h-full w-full items-center justify-center bg-[var(--vekko-bg-canvas)] p-6">
          <div className="w-full max-w-sm rounded-[var(--vekko-radius-lg)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)] p-6 text-center shadow-lg">
            <VekkoLogo variant="badge" className="mx-auto mb-4 h-14 w-14" />
            <h1 className="text-sm font-semibold text-[var(--vekko-text-primary)]">
              {updateGate === "updating"
                ? `Updating Vekko${updateVersion ? ` to v${updateVersion}` : ""}`
                : "Starting Vekko"}
            </h1>
            <p className="mt-1.5 text-xs text-[var(--vekko-text-secondary)]">
              {updateError ?? updateDetail}
            </p>
            {updateGate === "updating" && !updateError && (
              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-[var(--vekko-bg-elevated)]">
                <div
                  className="h-full rounded-full bg-[var(--vekko-accent)] transition-[width] duration-150"
                  style={{ width: `${Math.max(5, Math.min(100, updatePercent))}%` }}
                />
              </div>
            )}
            <div className="mt-5 flex items-center justify-center gap-2">
              {updateError && (
                <Button size="sm" variant="primary" onClick={() => void retryPendingInstall()}>
                  Retry
                </Button>
              )}
              <Button size="sm" variant="ghost" onClick={() => setUpdateGate("ready")}>
                {updateError ? "Continue" : "Skip"}
              </Button>
            </div>
          </div>
        </div>
      );
    }

    if (!bootstrapped) {
      return (
        <div className="h-full w-full flex items-center justify-center bg-[var(--vekko-bg-canvas)]">
          <LoadingState label="Initializing Vekko..." />
        </div>
      );
    }
    if (user && wizardCompleted) {
      return <AppShell />;
    }
    if (user && !wizardCompleted) {
      return <OnboardingWizard />;
    }
    if (previewBypass) {
      return <AppShell />;
    }
    if (wizardCompleted) {
      return <AuthScreen />;
    }
    return <OnboardingWizard />;
  };

  return (
    <VekkoTooltipProvider>
      <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--vekko-bg-canvas)] text-[var(--vekko-text-primary)]">
        <TitleBar />
        <div className="flex-1 min-h-0 flex overflow-hidden">{renderScreen()}</div>
      </div>
      {zoomNotice && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-4 right-4 z-[130] rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)]/95 px-3 py-1.5 font-mono text-xs font-semibold text-[var(--vekko-text-primary)] shadow-lg backdrop-blur-sm"
        >
          Zoom {zoomNotice}
        </div>
      )}
      <TextEditContextMenu />
    </VekkoTooltipProvider>
  );
}

export default App;

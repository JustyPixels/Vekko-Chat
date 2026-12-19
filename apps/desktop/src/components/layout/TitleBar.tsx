import { version } from "../../../package.json";
import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";

import { isTauriRuntime } from "../../lib/ipc";
import { VekkoLogo } from "../VekkoLogo";

export function TitleBar() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const win = getCurrentWindow();
    let unlisten: (() => void) | undefined;

    void win
      .isMaximized()
      .then((m) => setMaximized(m))
      .catch(() => {});

    void win
      .onResized(() => {
        void win
          .isMaximized()
          .then((m) => setMaximized(m))
          .catch(() => {});
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      unlisten?.();
    };
  }, []);

  const handleMinimize = () => {
    if (!isTauriRuntime()) return;
    void getCurrentWindow()
      .minimize()
      .catch(() => {});
  };

  const handleToggleMaximize = () => {
    if (!isTauriRuntime()) return;
    void getCurrentWindow()
      .toggleMaximize()
      .catch(() => {});
  };

  const handleClose = () => {
    if (!isTauriRuntime()) return;
    void getCurrentWindow()
      .close()
      .catch(() => {});
  };

  return (
    <div className="flex h-8 shrink-0 select-none items-center justify-between border-b border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-canvas)] pl-3">
      <div
        data-tauri-drag-region
        onDoubleClick={handleToggleMaximize}
        className="flex h-full flex-1 items-center gap-2 cursor-default"
      >
        <VekkoLogo variant="badge" className="h-5 w-5 shrink-0 pointer-events-none" />
        <span className="text-xs font-semibold tracking-tight text-[var(--vekko-text-primary)] pointer-events-none">
          Vekko
        </span>
        <span className="rounded bg-[var(--vekko-bg-elevated)] px-1.5 py-0.5 text-[10px] font-mono text-[var(--vekko-text-muted)] pointer-events-none">
          v{version}
        </span>
      </div>

      <div className="flex h-full items-center">
        <button
          type="button"
          aria-label="Minimize window"
          onClick={handleMinimize}
          className="flex h-full w-11 items-center justify-center text-[var(--vekko-text-secondary)] hover:bg-[var(--vekko-bg-hover)] hover:text-[var(--vekko-text-primary)] transition-colors cursor-pointer"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          aria-label={maximized ? "Restore window" : "Maximize window"}
          onClick={handleToggleMaximize}
          className="flex h-full w-11 items-center justify-center text-[var(--vekko-text-secondary)] hover:bg-[var(--vekko-bg-hover)] hover:text-[var(--vekko-text-primary)] transition-colors cursor-pointer"
        >
          {maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
        </button>
        <button
          type="button"
          aria-label="Close window"
          onClick={handleClose}
          className="flex h-full w-11 items-center justify-center text-[var(--vekko-text-secondary)] hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Clipboard, Copy, Scissors, TextSelect } from "lucide-react";

interface MenuState {
  x: number;
  y: number;
  editable: HTMLInputElement | HTMLTextAreaElement | null;
  selectedText: string;
}

export function TextEditContextMenu() {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-vekko-custom-context="true"]')) {
        return;
      }
      e.preventDefault();

      const editable =
        target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ? target : null;
      const selectedText = editable
        ? editable.value.slice(editable.selectionStart ?? 0, editable.selectionEnd ?? 0)
        : (window.getSelection()?.toString() ?? "");

      if (!editable && !selectedText.trim()) {
        setMenu(null);
        return;
      }

      const clampedX = Math.min(e.clientX, Math.max(8, window.innerWidth - 188));
      const clampedY = Math.min(e.clientY, Math.max(8, window.innerHeight - 168));
      setMenu({ x: clampedX, y: clampedY, editable, selectedText });
    };

    const close = () => setMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenu(null);
      }
    };

    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", close);
    };
  }, []);

  if (!menu) return null;

  const { editable, selectedText } = menu;
  const canWrite = Boolean(editable && !editable.readOnly && !editable.disabled);

  const handleCopy = async () => {
    if (selectedText) {
      await navigator.clipboard?.writeText(selectedText).catch(() => {});
    }
    setMenu(null);
  };

  const handleCut = async () => {
    if (editable && canWrite && selectedText) {
      await navigator.clipboard?.writeText(selectedText).catch(() => {});
      const start = editable.selectionStart ?? 0;
      const end = editable.selectionEnd ?? 0;
      const next = editable.value.slice(0, start) + editable.value.slice(end);
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(editable), "value")?.set;
      setter?.call(editable, next);
      editable.dispatchEvent(new Event("input", { bubbles: true }));
      editable.setSelectionRange(start, start);
      editable.focus();
    }
    setMenu(null);
  };

  const handlePaste = async () => {
    if (editable && canWrite) {
      try {
        const text = await navigator.clipboard.readText();
        const start = editable.selectionStart ?? editable.value.length;
        const end = editable.selectionEnd ?? editable.value.length;
        const next = editable.value.slice(0, start) + text + editable.value.slice(end);
        const setter = Object.getOwnPropertyDescriptor(
          Object.getPrototypeOf(editable),
          "value",
        )?.set;
        setter?.call(editable, next);
        editable.dispatchEvent(new Event("input", { bubbles: true }));
        const caret = start + text.length;
        editable.setSelectionRange(caret, caret);
        editable.focus();
      } catch {
        // Ignore clipboard read denial
      }
    }
    setMenu(null);
  };

  const handleSelectAll = () => {
    if (editable) {
      editable.focus();
      editable.select();
    }
    setMenu(null);
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      style={{ left: menu.x, top: menu.y }}
      className="fixed z-[120] min-w-[168px] rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-1 shadow-[var(--vekko-shadow-lg)]"
    >
      {canWrite && (
        <button
          type="button"
          disabled={!selectedText}
          onClick={() => void handleCut()}
          className="flex w-full items-center gap-2 rounded-[var(--vekko-radius-sm)] px-2.5 py-1.5 text-xs text-[var(--vekko-text-primary)] hover:bg-[var(--vekko-bg-hover)] disabled:opacity-40 cursor-pointer"
        >
          <Scissors className="h-3.5 w-3.5" />
          <span>Cut</span>
        </button>
      )}
      <button
        type="button"
        disabled={!selectedText}
        onClick={() => void handleCopy()}
        className="flex w-full items-center gap-2 rounded-[var(--vekko-radius-sm)] px-2.5 py-1.5 text-xs text-[var(--vekko-text-primary)] hover:bg-[var(--vekko-bg-hover)] disabled:opacity-40 cursor-pointer"
      >
        <Copy className="h-3.5 w-3.5" />
        <span>Copy</span>
      </button>
      {canWrite && (
        <button
          type="button"
          onClick={() => void handlePaste()}
          className="flex w-full items-center gap-2 rounded-[var(--vekko-radius-sm)] px-2.5 py-1.5 text-xs text-[var(--vekko-text-primary)] hover:bg-[var(--vekko-bg-hover)] cursor-pointer"
        >
          <Clipboard className="h-3.5 w-3.5" />
          <span>Paste</span>
        </button>
      )}
      {editable && (
        <button
          type="button"
          onClick={handleSelectAll}
          className="flex w-full items-center gap-2 rounded-[var(--vekko-radius-sm)] px-2.5 py-1.5 text-xs text-[var(--vekko-text-primary)] hover:bg-[var(--vekko-bg-hover)] cursor-pointer"
        >
          <TextSelect className="h-3.5 w-3.5" />
          <span>Select All</span>
        </button>
      )}
    </div>
  );
}

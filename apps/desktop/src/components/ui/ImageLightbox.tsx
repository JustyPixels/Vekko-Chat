import { useEffect, useState } from "react";
import { Download, X, ZoomIn, ZoomOut } from "lucide-react";

import { Button } from "./Button";

export interface ImageLightboxProps {
  open: boolean;
  src: string;
  alt: string;
  onClose: () => void;
  onDownload?: () => void;
}

export function ImageLightbox({ open, src, alt, onClose, onDownload }: ImageLightboxProps) {
  const [zoom, setZoom] = useState<number>(1);

  useEffect(() => {
    if (!open) return;
    setZoom(1);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Image preview: ${alt}`}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/85 p-6 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="mb-3 flex items-center gap-2 rounded-full border border-white/15 bg-[var(--vekko-bg-surface)]/95 px-3 py-1.5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="max-w-[240px] truncate text-xs font-medium text-[var(--vekko-text-primary)]">
          {alt}
        </span>
        <Button
          size="sm"
          variant="ghost"
          aria-label="Zoom out"
          onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.5).toFixed(1))))}
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </Button>
        <span className="min-w-[40px] text-center font-mono text-[11px] text-[var(--vekko-text-secondary)]">
          {Math.round(zoom * 100)}%
        </span>
        <Button
          size="sm"
          variant="ghost"
          aria-label="Zoom in"
          onClick={() => setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </Button>
        {onDownload && (
          <Button size="sm" variant="secondary" onClick={onDownload} aria-label="Download image">
            <Download className="h-3.5 w-3.5" />
            <span>Save</span>
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onClose} aria-label="Close image preview">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div
        className="max-h-[82vh] max-w-[90vw] overflow-auto rounded-[var(--vekko-radius-md)]"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={src}
          alt={alt}
          style={{ transform: `scale(${zoom})`, transformOrigin: "center center" }}
          className="max-h-[80vh] max-w-[88vw] object-contain transition-transform duration-150"
        />
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";

import {
  embedsFetchImage,
  embedsFetchPreview,
  isTauriRuntime,
  type LinkEmbedDto,
} from "../../lib/ipc";
import { gifSource } from "../../lib/safeText";
import { ImageLightbox } from "./ImageLightbox";

const previewCache = new Map<string, LinkEmbedDto | null>();
const imageCache = new Map<string, string>();

export function GifPreview({ url, alt = "Animated GIF" }: { url: string; alt?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const direct =
    url.startsWith("blob:") ||
    /^https:\/\/(?:media\d*\.giphy\.com|[a-z0-9-]+\.klipy\.(?:com|co))\//i.test(url);
  const [src, setSrc] = useState(direct ? url : null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (direct) return;
    let cancelled = false;
    void embedsFetchImage(url)
      .then((data) => {
        if (cancelled) return;
        if (data.mime_type !== "image/gif") {
          setFailed(true);
          return;
        }
        setSrc("data:image/gif;base64," + data.base64_data);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [direct, url]);
  if (failed)
    return url.startsWith("blob:") ? (
      <span>{alt}</span>
    ) : (
      <a className="underline" href={url} target="_blank" rel="noopener noreferrer">
        Open GIF
      </a>
    );
  return (
    <span
      role="img"
      aria-label={alt}
      tabIndex={url.startsWith("blob:") ? undefined : 0}
      className="relative inline-block max-w-full overflow-hidden rounded-xl align-middle bg-[var(--vekko-bg-elevated)] focus-visible:ring-2 focus-visible:ring-[var(--vekko-accent)]"
      onMouseEnter={() => setPlaying(true)}
      onMouseLeave={() => setPlaying(false)}
      onFocus={(e) => {
        if (e.currentTarget.matches(":focus-visible")) setPlaying(true);
      }}
      onBlur={() => setPlaying(false)}
    >
      <canvas
        ref={canvas}
        width={160}
        height={100}
        className={"block h-auto max-w-full " + (playing && ready ? "invisible" : "")}
      />
      {src && (!ready || playing) && (
        <img
          alt=""
          referrerPolicy="no-referrer"
          src={src}
          loading="lazy"
          className={"absolute inset-0 h-full w-full " + (playing && ready ? "" : "opacity-0")}
          onError={() => setFailed(true)}
          onLoad={(e) => {
            if (ready) return;
            const image = e.currentTarget;
            const target = canvas.current;
            const ctx = target?.getContext("2d");
            if (!target || !ctx || !image.naturalWidth || !image.naturalHeight) {
              setFailed(true);
              return;
            }
            // Canvas draws the first frame of animated images. Drop the live image while idle.
            const scale = Math.min(1, 448 / image.naturalWidth, 256 / image.naturalHeight);
            target.width = Math.max(1, Math.round(image.naturalWidth * scale));
            target.height = Math.max(1, Math.round(image.naturalHeight * scale));
            ctx.drawImage(image, 0, 0, target.width, target.height);
            setReady(true);
          }}
        />
      )}
      {!playing && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2 top-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-bold leading-4 tracking-wider text-white"
        >
          GIF
        </span>
      )}
    </span>
  );
}

function SingleEmbedCard({ url }: { url: string }) {
  const [embed, setEmbed] = useState<LinkEmbedDto | null>(() => previewCache.get(url) ?? null);
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    if (previewCache.has(url)) {
      setEmbed(previewCache.get(url) ?? null);
      return;
    }
    let cancelled = false;
    void embedsFetchPreview(url)
      .then((dto) => {
        previewCache.set(url, dto);
        if (!cancelled) setEmbed(dto);
      })
      .catch(() => {
        previewCache.set(url, null);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  useEffect(() => {
    const imgSrc = embed?.image_url;
    if (!imgSrc || !isTauriRuntime()) return;
    if (imageCache.has(imgSrc)) {
      setThumbUrl(imageCache.get(imgSrc) ?? null);
      return;
    }
    let cancelled = false;
    void embedsFetchImage(imgSrc)
      .then((data) => {
        const dataUrl = `data:${data.mime_type};base64,${data.base64_data}`;
        imageCache.set(imgSrc, dataUrl);
        if (!cancelled) setThumbUrl(dataUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [embed?.image_url]);

  if (!embed || (!embed.title && !embed.description && !thumbUrl)) {
    return null;
  }

  return (
    <>
      <div className="mt-2 max-w-md rounded-[var(--vekko-radius-md)] border border-[var(--vekko-border-subtle)] border-l-4 border-l-[var(--vekko-accent)] bg-[var(--vekko-bg-elevated)] p-2.5 text-xs">
        {embed.site_name && (
          <p className="text-[11px] font-medium text-[var(--vekko-text-muted)]">
            {embed.site_name}
          </p>
        )}
        {embed.title && (
          <a
            href={embed.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-0.5 inline-flex items-center gap-1 font-semibold text-[var(--vekko-accent)] hover:underline"
          >
            <span className="line-clamp-2">{embed.title}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        )}
        {embed.description && (
          <p className="mt-1 line-clamp-3 text-[var(--vekko-text-secondary)]">
            {embed.description}
          </p>
        )}
        {thumbUrl && (
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            className="mt-2 block overflow-hidden rounded-[var(--vekko-radius-sm)] cursor-zoom-in"
          >
            <img
              src={thumbUrl}
              alt={embed.title ?? embed.site_name ?? "Link preview"}
              className="max-h-56 w-auto rounded-[var(--vekko-radius-sm)] object-contain"
            />
          </button>
        )}
      </div>
      {thumbUrl && (
        <ImageLightbox
          open={lightboxOpen}
          src={thumbUrl}
          alt={embed.title ?? embed.url}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </>
  );
}

export function LinkEmbedList({ urls }: { urls: string[] }) {
  const links = urls.filter((url) => !gifSource(url));
  if (!links.length) return null;
  return (
    <div>
      {links.map((url) => (
        <SingleEmbedCard key={url} url={url} />
      ))}
    </div>
  );
}

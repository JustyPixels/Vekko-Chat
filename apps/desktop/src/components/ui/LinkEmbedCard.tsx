import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";

import {
  embedsFetchImage,
  embedsFetchPreview,
  isTauriRuntime,
  type LinkEmbedDto,
} from "../../lib/ipc";
import { extractSafeUrls } from "../../lib/safeText";
import { ImageLightbox } from "./ImageLightbox";

const previewCache = new Map<string, LinkEmbedDto | null>();
const imageCache = new Map<string, string>();

function ProviderGif({ url }: { url: string }) {
  const [playing, setPlaying] = useState(false);
  return (
    <button
      type="button"
      className="mt-2 rounded-lg bg-[var(--vekko-bg-elevated)] px-3 py-2 text-sm"
      onClick={() => setPlaying(!playing)}
      aria-label={playing ? "Stop GIF" : "Play GIF"}
    >
      {playing ? (
        <img
          src={url}
          alt="Animated GIF"
          referrerPolicy="no-referrer"
          className="max-h-64 max-w-full rounded-lg"
        />
      ) : (
        "▶ Play GIF"
      )}
    </button>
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

export function LinkEmbedList({ content }: { content: string }) {
  const urls = extractSafeUrls(content, 2);
  if (!isTauriRuntime() || urls.length === 0) return null;
  return (
    <div>
      {urls.map((url) =>
        /^https:\/\/(?:media\d*\.giphy\.com|[a-z0-9-]+\.klipy\.(?:com|co))\/[^?#]+\.gif(?:[?#]|$)/i.test(
          url,
        ) ? (
          <ProviderGif key={url} url={url} />
        ) : (
          <SingleEmbedCard key={url} url={url} />
        ),
      )}
    </div>
  );
}

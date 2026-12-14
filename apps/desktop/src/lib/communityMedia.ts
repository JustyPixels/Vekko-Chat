import { useEffect, useState } from "react";

import {
  type ChannelDto,
  type ChannelOrderItem,
  communitiesFetchMedia,
  isTauriRuntime,
} from "./ipc";

const communityMediaCache = new Map<string, string>();
const inflightMediaRequests = new Map<string, Promise<string | null>>();

export function useCommunityMediaUrl(
  communityId?: string | null,
  kind: "icon" | "banner" = "icon",
  mediaKey?: string | null,
): string | undefined {
  const cacheKey = communityId && mediaKey ? `${communityId}:${kind}:${mediaKey}` : "";
  const [url, setUrl] = useState<string | undefined>(() =>
    cacheKey ? communityMediaCache.get(cacheKey) : undefined,
  );

  useEffect(() => {
    if (!cacheKey || !communityId || !mediaKey || !isTauriRuntime()) {
      setUrl(undefined);
      return;
    }

    const cached = communityMediaCache.get(cacheKey);
    if (cached) {
      setUrl(cached);
      return;
    }

    let cancelled = false;
    let promise = inflightMediaRequests.get(cacheKey);
    if (!promise) {
      promise = communitiesFetchMedia(communityId, kind)
        .then((dataUrl) => {
          communityMediaCache.set(cacheKey, dataUrl);
          return dataUrl;
        })
        .catch(() => null)
        .finally(() => {
          inflightMediaRequests.delete(cacheKey);
        });
      inflightMediaRequests.set(cacheKey, promise);
    }

    void promise.then((result) => {
      if (!cancelled && result) {
        setUrl(result);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, communityId, kind, mediaKey]);

  return url;
}

export function formatSlowmodeLabel(seconds?: number): string | null {
  if (!seconds || seconds <= 0) return null;
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  return `${Math.floor(seconds / 3600)}h`;
}

export function computeReorderedChannels(
  channels: ChannelDto[],
  draggedId: string,
  targetChannelId: string | null,
  targetCategoryId: string | null,
): ChannelOrderItem[] {
  const ordered = [...channels].sort((a, b) => a.position - b.position);
  const fromIdx = ordered.findIndex((c) => c.id === draggedId);
  if (fromIdx === -1) return [];

  const [moved] = ordered.splice(fromIdx, 1);
  const updatedMoved: ChannelDto = {
    ...moved,
    category_id: targetCategoryId,
  };

  if (targetChannelId) {
    const toIdx = ordered.findIndex((c) => c.id === targetChannelId);
    if (toIdx !== -1) {
      ordered.splice(toIdx, 0, updatedMoved);
    } else {
      ordered.push(updatedMoved);
    }
  } else {
    ordered.push(updatedMoved);
  }

  return ordered.map((ch, idx) => ({
    channel_id: ch.id,
    category_id: ch.category_id ?? null,
    position: idx,
  }));
}

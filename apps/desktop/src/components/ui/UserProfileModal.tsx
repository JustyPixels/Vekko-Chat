import { useEffect, useState } from "react";

import {
  isTauriRuntime,
  profileGetPublic,
  type ProfileStyleDto,
  type PublicUserProfile,
} from "../../lib/ipc";
import { formatUserHandle, useProfileMediaUrl } from "../../lib/profileMedia";
import { resolveProfileCardAppearance } from "../../lib/profileStyle";
import { Avatar, type PresenceStatus } from "./Avatar";
import { Modal } from "./Modal";

export interface ProfileCardSubject {
  userId: string;
  username: string;
  tag?: string;
  displayName: string;
  avatarKey?: string;
  bannerKey?: string;
  bio?: string;
  profileStyle?: ProfileStyleDto;
  status?: string;
  customStatus?: string | null;
}

export function UserProfileModal({
  subject,
  open,
  onOpenChange,
}: {
  subject: ProfileCardSubject | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [freshProfile, setFreshProfile] = useState<PublicUserProfile | null>(null);

  useEffect(() => {
    if (!open || !subject || !isTauriRuntime()) {
      setFreshProfile(null);
      return;
    }
    let cancelled = false;
    void profileGetPublic(subject.userId)
      .then((p) => {
        if (!cancelled) setFreshProfile(p);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, subject]);

  const userId = freshProfile?.id ?? subject?.userId;
  const displayName = freshProfile?.display_name ?? subject?.displayName ?? "User";
  const username = freshProfile?.username ?? subject?.username ?? "user";
  const tag = freshProfile?.tag ?? subject?.tag;
  const avatarKey = freshProfile?.avatar_key ?? subject?.avatarKey;
  const bannerKey = freshProfile?.banner_key ?? subject?.bannerKey;
  const bio = freshProfile?.bio ?? subject?.bio;
  const profileStyle = freshProfile?.profile_style ?? subject?.profileStyle;
  const status = (freshProfile?.status ?? subject?.status ?? "offline") as PresenceStatus;
  const cardAppearance = resolveProfileCardAppearance(profileStyle);

  const bannerUrl = useProfileMediaUrl(userId, "banner", bannerKey);

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={displayName} className="max-w-md">
      {subject && (
        <div className="space-y-4">
          <div
            style={cardAppearance.inlineStyle}
            className={`relative overflow-hidden rounded-[var(--vekko-radius-md)] bg-[var(--vekko-bg-elevated)] ${cardAppearance.className}`}
          >
            {cardAppearance.overlayGradient && (
              <div
                aria-hidden="true"
                style={{ background: cardAppearance.overlayGradient }}
                className="pointer-events-none absolute inset-0 z-0"
              />
            )}
            <div className="relative z-10 h-28 w-full border-b border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)]">
              {bannerUrl && (
                <img
                  src={bannerUrl}
                  alt={`${displayName} banner`}
                  className="h-full w-full object-cover"
                />
              )}
            </div>
            <div className="relative z-10 px-4 pb-4">
              <div className="-mt-8 mb-2 flex items-end justify-between">
                <div className="rounded-full border-4 border-[var(--vekko-bg-elevated)] bg-[var(--vekko-bg-elevated)]">
                  <Avatar
                    name={displayName}
                    userId={userId}
                    avatarKey={avatarKey}
                    size="lg"
                    status={status}
                  />
                </div>
              </div>
              <p className="text-base font-bold text-[var(--vekko-text-primary)]">{displayName}</p>
              <p className="text-xs font-mono text-[var(--vekko-text-muted)]">
                {formatUserHandle(username, tag)}
              </p>
              <div className="mt-3 border-t border-[var(--vekko-border-subtle)] pt-3">
                <p className="text-xs font-medium text-[var(--vekko-text-muted)]">About Me</p>
                <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[var(--vekko-text-secondary)]">
                  {bio?.trim() ? bio : "No bio set yet."}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

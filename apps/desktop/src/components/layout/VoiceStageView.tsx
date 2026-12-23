import { useEffect, useRef, useState } from "react";
import {
  Expand,
  Maximize2,
  Minimize2,
  Monitor,
  PictureInPicture2,
  Radio,
  ShieldCheck,
  Shrink,
  Video,
  Volume2,
} from "lucide-react";

import { isTauriRuntime } from "../../lib/ipc";
import type { SfuVideoTrackInfo } from "../../lib/sfuClient";
import { useAuthStore } from "../../stores/authStore";
import { useCommunityStore } from "../../stores/communityStore";
import { useFriendsStore } from "../../stores/friendsStore";
import { useMessageStore } from "../../stores/messageStore";
import { useUiStore } from "../../stores/uiStore";
import { useVoiceStore } from "../../stores/voiceStore";
import { Avatar, Button, VoiceControls } from "../ui";
import { ScreenShareModal } from "./ScreenShareModal";

function TrackVideo({
  info,
  contain = false,
  videoRefExternal,
}: {
  info: SfuVideoTrackInfo;
  contain?: boolean;
  videoRefExternal?: React.RefObject<HTMLVideoElement | null>;
}) {
  const internalRef = useRef<HTMLVideoElement | null>(null);
  const videoRef = videoRefExternal ?? internalRef;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (info.mediaStreamTrack) {
      el.srcObject = new MediaStream([info.mediaStreamTrack]);
      return () => {
        el.srcObject = null;
      };
    }
    return undefined;
  }, [info.mediaStreamTrack, videoRef]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted={info.isLocal}
      className={`h-full w-full ${contain ? "object-contain" : "object-cover"}`}
    />
  );
}

function useFullscreenToggle(containerRef: React.RefObject<HTMLDivElement | null>) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, [containerRef]);

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen?.().catch(() => {});
    } else if (el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {});
    }
  };

  return { isFullscreen, toggleFullscreen };
}

function togglePictureInPicture(videoEl: HTMLVideoElement | null) {
  if (!videoEl || typeof document === "undefined") return;
  if (document.pictureInPictureElement === videoEl) {
    void document.exitPictureInPicture?.().catch(() => {});
  } else if (typeof videoEl.requestPictureInPicture === "function") {
    void videoEl.requestPictureInPicture().catch(() => {});
  }
}

interface StageParticipant {
  screen_sharing?: boolean;
  user_id: string;
  display_name: string;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
}

function ParticipantStageCard({
  participant,
  avatarKey,
  isSelf,
  speaking,
  cameraTrack,
  volume,
  onVolumeChange,
  spotlighted,
  onToggleSpotlight,
}: {
  participant: StageParticipant;
  avatarKey?: string | null;
  isSelf: boolean;
  speaking: boolean;
  cameraTrack?: SfuVideoTrackInfo;
  volume: number;
  onVolumeChange: (v: number) => void;
  spotlighted: boolean;
  onToggleSpotlight: () => void;
}) {
  const tileRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { isFullscreen, toggleFullscreen } = useFullscreenToggle(tileRef);
  const pipSupported = typeof document !== "undefined" && Boolean(document.pictureInPictureEnabled);

  return (
    <div
      ref={tileRef}
      onDoubleClick={() => {
        if (cameraTrack) toggleFullscreen();
      }}
      className={`group relative flex flex-col items-center justify-center overflow-hidden transition-[border-color,box-shadow] ${
        isFullscreen
          ? "h-screen w-screen max-w-none rounded-none border-0 bg-black"
          : `rounded-[var(--vekko-radius-lg)] border bg-[var(--vekko-bg-elevated)] ${
              spotlighted
                ? "w-full max-w-6xl aspect-video"
                : "w-full max-w-sm flex-auto basis-64 aspect-video"
            }`
      } ${
        speaking && !participant.muted && !isFullscreen
          ? "border-emerald-400 ring-2 ring-emerald-400/35"
          : isFullscreen
            ? ""
            : "border-[var(--vekko-border-subtle)]"
      }`}
    >
      {cameraTrack ? (
        <>
          <TrackVideo info={cameraTrack} videoRefExternal={videoRef} />
          <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            {pipSupported && (
              <button
                type="button"
                onClick={() => togglePictureInPicture(videoRef.current)}
                aria-label="Pop out Picture-in-Picture"
                title="Picture-in-Picture"
                className="rounded-md bg-black/65 p-1.5 text-white hover:bg-black/85 cursor-pointer"
              >
                <PictureInPicture2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              className="rounded-md bg-black/65 p-1.5 text-white hover:bg-black/85 cursor-pointer"
            >
              {isFullscreen ? (
                <Shrink className="h-3.5 w-3.5" />
              ) : (
                <Expand className="h-3.5 w-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onToggleSpotlight}
              aria-label={spotlighted ? "Exit spotlight" : "Spotlight video"}
              title={spotlighted ? "Exit Spotlight" : "Spotlight"}
              className="rounded-md bg-black/65 p-1.5 text-white hover:bg-black/85 cursor-pointer"
            >
              {spotlighted ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
          <div className="absolute bottom-2 left-2 inline-flex items-center gap-1.5 rounded-md bg-black/75 px-2.5 py-1 text-xs text-white backdrop-blur-sm">
            <Video className="h-3.5 w-3.5 text-[var(--vekko-accent)]" />
            <span>
              {participant.display_name}
              {isSelf ? " (You)" : ""}
            </span>
          </div>
          {!isSelf && (
            <div className="absolute bottom-2 right-2 flex items-center gap-2 rounded-md bg-black/75 px-2.5 py-1 text-[10px] text-white opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity backdrop-blur-sm">
              <span>{Math.round(volume * 100)}%</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="w-16"
              />
            </div>
          )}
        </>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2.5 p-4">
          <Avatar
            name={participant.display_name}
            userId={participant.user_id}
            avatarKey={avatarKey ?? undefined}
            size="lg"
            isSpeaking={speaking && !participant.muted}
          />
          <div className="text-center">
            <p className="text-sm font-semibold">
              {participant.display_name}
              {isSelf ? " (You)" : ""}
            </p>
            <p className="text-xs text-[var(--vekko-text-secondary)]">
              {participant.deafened
                ? "Deafened"
                : participant.muted
                  ? "Muted"
                  : speaking
                    ? "Speaking"
                    : "In channel"}
            </p>
          </div>
          {!isSelf && (
            <label className="w-full max-w-[160px] text-[10px] text-[var(--vekko-text-muted)] space-y-1">
              <span className="flex justify-between">
                <span>Volume</span>
                <span>{Math.round(volume * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                className="w-full"
              />
            </label>
          )}
        </div>
      )}
    </div>
  );
}

function ScreenTile({
  info,
  spotlighted,
  onToggleSpotlight,
  screenVolume,
  onScreenVolumeChange,
}: {
  info: SfuVideoTrackInfo;
  spotlighted: boolean;
  onToggleSpotlight: () => void;
  screenVolume: number;
  onScreenVolumeChange: (v: number) => void;
}) {
  const tileRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { isFullscreen, toggleFullscreen } = useFullscreenToggle(tileRef);
  const pipSupported = typeof document !== "undefined" && Boolean(document.pictureInPictureEnabled);
  const [preview, setPreview] = useState(!info.isLocal);
  if (!preview && info.isLocal)
    return (
      <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl bg-[var(--vekko-bg-elevated)] px-4 py-3 text-sm">
        <Monitor className="h-4 w-4 text-emerald-400" /> Sharing your screen
        <Button size="sm" variant="secondary" onClick={() => setPreview(true)}>
          Show preview
        </Button>
      </div>
    );
  return (
    <div
      ref={tileRef}
      onDoubleClick={toggleFullscreen}
      className={`group relative overflow-hidden bg-black transition-colors ${
        isFullscreen
          ? "flex h-screen w-screen max-w-none items-center justify-center rounded-none border-0"
          : `rounded-[var(--vekko-radius-lg)] border border-[var(--vekko-border-subtle)] ${
              spotlighted
                ? "w-full max-w-6xl aspect-video"
                : "w-full max-w-sm flex-auto basis-64 aspect-video"
            }`
      }`}
    >
      <TrackVideo info={info} contain videoRefExternal={videoRef} />
      {info.isLocal && !isFullscreen && (
        <button
          type="button"
          className="absolute top-2 left-2 rounded-lg bg-black/75 px-2 py-1 text-xs text-white"
          onClick={() => setPreview(false)}
        >
          Hide preview
        </button>
      )}
      <div className="absolute top-2 right-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
        {pipSupported && (
          <button
            type="button"
            onClick={() => togglePictureInPicture(videoRef.current)}
            aria-label="Pop out screen share"
            title="Picture-in-Picture"
            className="rounded-md bg-black/65 p-1.5 text-white hover:bg-black/85 cursor-pointer"
          >
            <PictureInPicture2 className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
          className="rounded-md bg-black/65 p-1.5 text-white hover:bg-black/85 cursor-pointer"
        >
          {isFullscreen ? <Shrink className="h-3.5 w-3.5" /> : <Expand className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={onToggleSpotlight}
          aria-label={spotlighted ? "Exit spotlight" : "Spotlight screen share"}
          title={spotlighted ? "Exit Spotlight" : "Spotlight"}
          className="rounded-md bg-black/65 p-1.5 text-white hover:bg-black/85 cursor-pointer"
        >
          {spotlighted ? (
            <Minimize2 className="h-3.5 w-3.5" />
          ) : (
            <Maximize2 className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
      <div className="absolute bottom-2 left-2 inline-flex items-center gap-1.5 rounded-md bg-black/75 px-2.5 py-1 text-xs text-white backdrop-blur-sm">
        <Monitor className="h-3.5 w-3.5 text-emerald-400" />
        <span>
          {info.participantName} · Screen
          {info.isLocal ? " (You)" : ""}
        </span>
      </div>
      {!info.isLocal && (
        <div className="absolute bottom-2 right-2 flex items-center gap-1.5 rounded-md bg-black/75 px-2.5 py-1 text-[10px] text-white opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity backdrop-blur-sm">
          <Volume2 className="h-3 w-3 text-emerald-400 shrink-0" />
          <span>{Math.round(screenVolume * 100)}%</span>
          <input
            type="range"
            aria-label={`Screen audio volume for ${info.participantName}`}
            min={0}
            max={1}
            step={0.05}
            value={screenVolume}
            onChange={(e) => onScreenVolumeChange(Number(e.target.value))}
            className="w-16"
          />
        </div>
      )}
    </div>
  );
}

export function VoiceStageView({
  channelName,
  channelId,
  communityName,
}: {
  channelName: string;
  channelId?: string;
  communityName?: string;
}) {
  const { user } = useAuthStore();
  const { detailsById } = useCommunityStore();
  const { friends } = useFriendsStore();
  const { dms } = useMessageStore();
  const {
    currentUser,
    activeScope,
    voiceSession,
    selectChannel,
    leaveVoiceChannel: leavePreviewVoice,
    toggleMute: togglePreviewMute,
    toggleDeafen: togglePreviewDeafen,
    toggleCamera,
    toggleScreenShare,
  } = useUiStore();

  const {
    activeCall,
    sfuSession,
    voiceChannelStates,
    activeSpeakerIds,
    videoStats,
    videoTracks,
    participantVolumes,
    screenAudioVolumes,
    settings,
    muted: liveMuted,
    deafened: liveDeafened,
    cameraOn: liveCameraOn,
    screenSharing: liveScreenSharing,
    setParticipantVolume,
    setScreenAudioVolume,
    toggleMute: toggleLiveMute,
    toggleDeafen: toggleLiveDeafen,
    toggleCamera: toggleLiveCamera,
    toggleScreenShare: toggleLiveScreenShare,
    joinVoiceChannel: joinLiveChannel,
    startNativeScreenShareWithSelection,
    stopScreenShare,
    leaveVoiceChannel: leaveLiveChannel,
    hangupCall,
  } = useVoiceStore();

  const switchToFirstTextChannel = () => {
    const details = detailsById[activeScope];
    const firstText = details?.channels.find((c) => c.kind === "text");
    if (firstText) {
      selectChannel(firstText.id);
    }
  };

  const previousShareVolumes = useRef(new Map<string, number>());
  const [sharePickerOpen, setSharePickerOpen] = useState(false);
  const [spotlightKey, setSpotlightKey] = useState<string | null>(null);

  const handleScreenShareButton = () => {
    if (liveScreenSharing) {
      void stopScreenShare();
    } else if (isTauriRuntime()) {
      setSharePickerOpen(true);
    } else {
      void toggleLiveScreenShare();
    }
  };

  if (sfuSession || activeCall) {
    const participants: StageParticipant[] =
      sfuSession?.mode === "channel" && sfuSession.channelId
        ? (voiceChannelStates[sfuSession.channelId]?.participants ?? [])
        : (activeCall?.participants ?? []);

    const screenTracks = videoTracks.filter((vt) => vt.source === "screen_share");
    const findCameraFor = (userId: string, isSelf: boolean) =>
      videoTracks.find(
        (vt) =>
          vt.source === "camera" && (vt.participantIdentity === userId || (isSelf && vt.isLocal)),
      );

    const resolveAvatarKey = (userId: string): string | null | undefined => {
      if (user && userId === user.id) return user.avatar_key;
      for (const details of Object.values(detailsById)) {
        const member = details.members.find((m) => m.user_id === userId);
        if (member?.avatar_key) return member.avatar_key;
      }
      const friend = friends.find((f) => f.user_id === userId);
      if (friend?.avatar_key) return friend.avatar_key;
      const dm = dms.find((d) => d.peer_user_id === userId);
      return dm?.peer_avatar_key;
    };

    const spotlightedScreen = screenTracks.find((s) => s.key === spotlightKey) ?? null;
    const spotlightedCamParticipant = participants.find(
      (p) =>
        `cam:${p.user_id}` === spotlightKey && findCameraFor(p.user_id, user?.id === p.user_id),
    );

    return (
      <div className="vekko-stage min-w-0 flex flex-1 flex-col justify-between overflow-y-auto bg-[var(--vekko-bg-surface)] px-3 pt-3 gap-4">
        {videoTracks.length > 0 && videoStats.length > 0 && (
          <details className="self-end max-w-full text-xs text-[var(--vekko-text-secondary)]">
            <summary className="cursor-pointer select-none">Video statistics</summary>
            <div className="mt-2 space-y-1 rounded-lg bg-[var(--vekko-bg-elevated)] p-3 tabular-nums">
              {videoStats.map((line, i) => (
                <p key={i}>{line}</p>
              ))}
            </div>
          </details>
        )}
        {participants
          .filter(
            (p) =>
              p.screen_sharing &&
              p.user_id !== user?.id &&
              !screenTracks.some((t) => t.participantIdentity === p.user_id),
          )
          .map((p) => (
            <div
              key={p.user_id}
              className="flex flex-wrap items-center justify-center gap-3 rounded-xl bg-[var(--vekko-bg-elevated)] px-3 py-2 text-sm"
            >
              <Volume2 className="h-4 w-4" />
              <span>{p.display_name} · Shared audio</span>
              <details>
                <summary className="cursor-pointer">
                  Volume · {Math.round((screenAudioVolumes[p.user_id] ?? 1) * 100)}%
                </summary>
                <input
                  aria-label={`Shared audio volume for ${p.display_name}`}
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={screenAudioVolumes[p.user_id] ?? 1}
                  onChange={(e) => setScreenAudioVolume(p.user_id, Number(e.target.value))}
                />
              </details>
              <Button
                size="sm"
                variant="secondary"
                title="Only affects shared audio on this device"
                onClick={() => {
                  const current = screenAudioVolumes[p.user_id] ?? 1;
                  if (current > 0) previousShareVolumes.current.set(p.user_id, current);
                  setScreenAudioVolume(
                    p.user_id,
                    current === 0 ? (previousShareVolumes.current.get(p.user_id) ?? 1) : 0,
                  );
                }}
              >
                {screenAudioVolumes[p.user_id] === 0 ? "Listen again" : "Stop listening"}
              </Button>
            </div>
          ))}
        {/* Centered Unified Stage */}
        <div className="my-auto flex flex-col items-center justify-center gap-4 w-full max-w-6xl mx-auto py-4">
          {spotlightedScreen && (
            <div className="flex w-full justify-center">
              <ScreenTile
                info={spotlightedScreen}
                spotlighted
                onToggleSpotlight={() => setSpotlightKey(null)}
                screenVolume={screenAudioVolumes[spotlightedScreen.participantIdentity] ?? 1.0}
                onScreenVolumeChange={(v) =>
                  setScreenAudioVolume(spotlightedScreen.participantIdentity, v)
                }
              />
            </div>
          )}

          {spotlightedCamParticipant && (
            <div className="flex w-full justify-center">
              <ParticipantStageCard
                participant={spotlightedCamParticipant}
                avatarKey={resolveAvatarKey(spotlightedCamParticipant.user_id)}
                isSelf={user?.id === spotlightedCamParticipant.user_id}
                speaking={
                  sfuSession
                    ? activeSpeakerIds.includes(spotlightedCamParticipant.user_id)
                    : spotlightedCamParticipant.speaking
                }
                cameraTrack={findCameraFor(
                  spotlightedCamParticipant.user_id,
                  user?.id === spotlightedCamParticipant.user_id,
                )}
                volume={participantVolumes[spotlightedCamParticipant.user_id] ?? 1.0}
                onVolumeChange={(v) => setParticipantVolume(spotlightedCamParticipant.user_id, v)}
                spotlighted
                onToggleSpotlight={() => setSpotlightKey(null)}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-4 w-full">
            {screenTracks
              .filter((st) => st.key !== spotlightKey)
              .map((st) => (
                <ScreenTile
                  key={st.key}
                  info={st}
                  spotlighted={false}
                  onToggleSpotlight={() => setSpotlightKey(st.key)}
                  screenVolume={screenAudioVolumes[st.participantIdentity] ?? 1.0}
                  onScreenVolumeChange={(v) => setScreenAudioVolume(st.participantIdentity, v)}
                />
              ))}

            {participants
              .filter((p) => `cam:${p.user_id}` !== spotlightKey)
              .map((p) => {
                const isSelf = user?.id === p.user_id;
                const speaking = sfuSession ? activeSpeakerIds.includes(p.user_id) : p.speaking;
                const cam = findCameraFor(p.user_id, isSelf);
                return (
                  <ParticipantStageCard
                    key={p.user_id}
                    participant={p}
                    avatarKey={resolveAvatarKey(p.user_id)}
                    isSelf={isSelf}
                    speaking={speaking}
                    cameraTrack={cam}
                    volume={participantVolumes[p.user_id] ?? 1.0}
                    onVolumeChange={(v) => setParticipantVolume(p.user_id, v)}
                    spotlighted={false}
                    onToggleSpotlight={() => {
                      if (cam) setSpotlightKey(`cam:${p.user_id}`);
                    }}
                  />
                );
              })}
          </div>
        </div>

        <div className="vekko-call-dock">
          <VoiceControls
            muted={liveMuted}
            deafened={liveDeafened}
            cameraOn={liveCameraOn}
            screenSharing={liveScreenSharing}
            onToggleMute={() => void toggleLiveMute()}
            onToggleDeafen={() => void toggleLiveDeafen()}
            onToggleCamera={
              sfuSession?.canPublishVideo === false && !liveCameraOn
                ? undefined
                : () => void toggleLiveCamera()
            }
            onToggleScreenShare={
              sfuSession?.canShareScreen === false && !liveScreenSharing
                ? undefined
                : handleScreenShareButton
            }
            onDisconnect={() => {
              if (sfuSession?.mode === "channel") {
                void leaveLiveChannel().then(switchToFirstTextChannel);
              } else {
                void hangupCall();
              }
            }}
          />
        </div>

        <ScreenShareModal
          open={sharePickerOpen}
          onOpenChange={setSharePickerOpen}
          defaultResolution={settings.screen_resolution}
          defaultAudio={settings.screen_share_audio}
          onConfirm={async (sel) => {
            await startNativeScreenShareWithSelection(sel);
          }}
        />
      </div>
    );
  }

  if (user) {
    const lobbyParticipants = channelId ? (voiceChannelStates[channelId]?.participants ?? []) : [];
    return (
      <div className="min-w-0 flex flex-1 flex-col items-center justify-center-safe overflow-y-auto bg-[var(--vekko-bg-surface)] p-3">
        <div className="w-full max-w-md rounded-[var(--vekko-radius-lg)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-6 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--vekko-accent-subtle)] text-[var(--vekko-accent)]">
            <Volume2 className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[var(--vekko-text-primary)]">
              {channelName}
            </h2>
            <p className="mt-1 text-xs text-[var(--vekko-text-secondary)]">
              {lobbyParticipants.length > 0
                ? `${lobbyParticipants.length} member${lobbyParticipants.length === 1 ? "" : "s"} currently in this voice channel`
                : "No one is currently in this voice channel."}
            </p>
          </div>
          {lobbyParticipants.length > 0 && (
            <div className="flex flex-wrap justify-center gap-2">
              {lobbyParticipants.map((p) => (
                <div
                  key={p.user_id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-surface)] px-2.5 py-1 text-xs"
                >
                  <Avatar name={p.display_name} size="xs" />
                  <span>{p.display_name}</span>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-center gap-2 pt-1">
            {channelId && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  void joinLiveChannel(channelId, channelName, communityName ?? "Community");
                }}
              >
                Join Voice Channel
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={switchToFirstTextChannel}>
              Back to Text
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const muted = voiceSession?.muted ?? false;
  const deafened = voiceSession?.deafened ?? false;
  const cameraOn = voiceSession?.cameraOn ?? false;
  const screenSharing = voiceSession?.screenSharing ?? false;

  return (
    <div className="vekko-stage min-w-0 flex flex-1 flex-col justify-between overflow-y-auto bg-[var(--vekko-bg-surface)] px-3 pt-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-[var(--vekko-text-secondary)]">
          <Radio className="h-4 w-4 text-[var(--vekko-success)]" />
          <span>Voice Stage Preview — {channelName}</span>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] px-3 py-1 text-xs text-[var(--vekko-text-secondary)]">
          <ShieldCheck className="h-3.5 w-3.5 text-[var(--vekko-accent)]" />
          <span>Target: Vekko str0m SFU · Direct P2P WebRTC</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-4 my-auto max-w-4xl mx-auto w-full py-8">
        <div className="flex w-full max-w-sm aspect-video flex-col items-center justify-center gap-3 rounded-[var(--vekko-radius-lg)] border border-[var(--vekko-border-subtle)] bg-[var(--vekko-bg-elevated)] p-6">
          <Avatar
            name={currentUser.displayName}
            color={currentUser.color}
            size="lg"
            isSpeaking={!muted}
          />
          <div className="text-center">
            <p className="text-sm font-semibold">{currentUser.displayName}</p>
            <p className="text-xs text-[var(--vekko-text-secondary)]">
              {muted ? "Muted" : "Speaking Preview"}
              {cameraOn ? " · Camera On" : ""}
              {screenSharing ? " · Sharing Screen" : ""}
            </p>
          </div>
        </div>
      </div>

      <div className="vekko-call-dock">
        <VoiceControls
          muted={muted}
          deafened={deafened}
          cameraOn={cameraOn}
          screenSharing={screenSharing}
          onToggleMute={togglePreviewMute}
          onToggleDeafen={togglePreviewDeafen}
          onToggleCamera={toggleCamera}
          onToggleScreenShare={toggleScreenShare}
          onDisconnect={leavePreviewVoice}
        />
        <p className="text-[11px] text-[var(--vekko-text-muted)]">
          UI controls preview only — sign in to a Vekko server to join live voice channels.
        </p>
      </div>
    </div>
  );
}

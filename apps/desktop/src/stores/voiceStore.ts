import { create } from "zustand";

import {
  callAccept,
  callHangup,
  callReject,
  callSetDeafen,
  callSetMute,
  callSetVideoState,
  callStart,
  formatError,
  voiceGetDiagnostics,
  voiceGetSettings,
  voiceJoinChannel,
  voiceLeaveChannel,
  voiceListCommunityStates,
  voiceListDevices,
  voiceSetChannelMediaState,
  voiceSetPttShortcut,
  voiceStartAudioTest,
  voiceStopAudioTest,
  voiceTeardownP2p,
  voiceUpdateSettings,
  type AudioDeviceListDto,
  type AudioLevelEvent,
  type CallSessionDto,
  type GatewayServerEvent,
  type VoiceChannelStateDto,
  type VoiceDiagnosticsDto,
  type VoiceSettingsDto,
} from "../lib/ipc";
import { startNativeScreenShare, stopNativeScreenShare } from "../lib/nativeScreenShare";
import { p2pClient } from "../lib/p2pClient";
import {
  playCameraOffSound,
  playCameraOnSound,
  playDeafenSound,
  playMuteSound,
  playScreenShareStartSound,
  playScreenShareStopSound,
  playUndeafenSound,
  playUnmuteSound,
} from "../lib/sounds";
import {
  captureCameraStream,
  captureScreenStream,
  isUserCancelledCapture,
  type SfuVideoTrackInfo,
} from "../lib/sfuClient";
import { vekkoSfuClient } from "../lib/vekkoSfuClient";
import type { SfuBackendKind } from "../lib/ipc";

const unsupportedSfu = "This build requires a Vekko server with the str0m SFU enabled.";

export interface IncomingCallInvite {
  call: CallSessionDto;
  from_user_id: string;
  from_display_name: string;
}

export interface SfuSessionState {
  mode: "channel" | "call";
  backend?: SfuBackendKind;
  channelId?: string;
  callId?: string;
  roomName: string;
  channelName: string;
  communityName?: string;
  canPublish: boolean;
  canPublishVideo: boolean;
  canShareScreen: boolean;
  connectionState: string;
}

function microphoneMuted(state: VoiceState) {
  return (
    !state.settingsReady ||
    state.muted ||
    state.deafened ||
    (state.settings.input_mode === "ptt" && !state.pttActive)
  );
}

function applyMicrophone(state: VoiceState) {
  const muted = microphoneMuted(state);
  if (state.sfuSession?.canPublish) {
    void vekkoSfuClient.setMuted(muted).catch((e) => useVoiceStore.setState({ error: String(e) }));
  } else if (state.activeCall && !state.sfuSession) p2pClient.setMuted(muted);
}

interface VoiceState {
  settingsReady: boolean;
  pttActive: boolean;
  devices: AudioDeviceListDto;
  cameraDevices: MediaDeviceInfo[];
  settings: VoiceSettingsDto;
  activeCall: CallSessionDto | null;
  incomingInvite: IncomingCallInvite | null;
  sfuSession: SfuSessionState | null;
  voiceChannelStates: Record<string, VoiceChannelStateDto>;
  activeSpeakerIds: string[];
  videoStats: string[];
  videoTracks: SfuVideoTrackInfo[];
  participantVolumes: Record<string, number>;
  screenAudioVolumes: Record<string, number>;
  muted: boolean;
  deafened: boolean;
  cameraOn: boolean;
  screenSharing: boolean;
  loopbackActive: boolean;
  audioLevel: AudioLevelEvent;
  diagnostics: VoiceDiagnosticsDto | null;
  pingHistory: number[];
  currentPingMs: number | null;
  upgradeNotice: string | null;
  error: string | null;

  loadDevicesAndSettings: () => Promise<void>;
  refreshCameraDevices: () => Promise<void>;
  updateSettings: (next: VoiceSettingsDto) => Promise<void>;
  setPttShortcut: (shortcut: string | null) => Promise<void>;
  startAudioTest: () => Promise<void>;
  stopAudioTest: () => Promise<void>;
  startCall: (channelId: string, targetUserIds: string[]) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  rejectIncomingCall: () => Promise<void>;
  hangupCall: () => Promise<void>;
  joinVoiceChannel: (
    channelId: string,
    channelName: string,
    communityName?: string,
  ) => Promise<void>;
  leaveVoiceChannel: () => Promise<void>;
  loadCommunityVoiceStates: (communityId: string) => Promise<void>;
  setParticipantVolume: (userId: string, volume: number) => void;
  setScreenAudioVolume: (userId: string, volume: number) => void;
  handlePttState: (active: boolean) => void;
  toggleMute: () => Promise<void>;
  toggleDeafen: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  startNativeScreenShareWithSelection: (selection: {
    sourceId: string;
    resolution: string;
    shareAudio: boolean;
    sourceWidth?: number;
    sourceHeight?: number;
  }) => Promise<void>;
  stopScreenShare: () => Promise<void>;
  refreshDiagnostics: () => Promise<void>;
  setAudioLevel: (level: AudioLevelEvent) => void;
  setDiagnostics: (diag: VoiceDiagnosticsDto) => void;
  recordPingSample: (rttMs: number) => void;
  clearError: () => void;
  applyGatewayEvent: (event: GatewayServerEvent, myUserId?: string) => void;
  reset: () => void;
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettingsDto = {
  input_device: null,
  output_device: null,
  input_gain: 1.0,
  output_gain: 1.0,
  input_mode: "vad",
  vad_threshold_db: -45.0,
  ptt_shortcut: "CommandOrControl+Shift+M",
  ptt_release_delay_ms: 180,
  hide_ip_relay_only: false,
  noise_gate_enabled: true,
  agc_enabled: true,
  routing_preference: "automatic",
  camera_device: null,
  camera_resolution: "720p30",
  screen_resolution: "1080p30",
  screen_share_audio: true,
  simulcast_enabled: true,
  rnnoise_enabled: true,
};

export const useVoiceStore = create<VoiceState>((set, get) => ({
  devices: { inputs: [], outputs: [] },
  cameraDevices: [],
  settings: DEFAULT_VOICE_SETTINGS,
  settingsReady: false,
  activeCall: null,
  incomingInvite: null,
  sfuSession: null,
  voiceChannelStates: {},
  activeSpeakerIds: [],
  videoStats: [],
  videoTracks: [],
  participantVolumes: {},
  screenAudioVolumes: {},
  pttActive: false,
  muted: false,
  deafened: false,
  cameraOn: false,
  screenSharing: false,
  loopbackActive: false,
  audioLevel: { level_db: -90, speaking: false, loopback_active: false },
  diagnostics: null,
  pingHistory: [],
  currentPingMs: null,
  upgradeNotice: null,
  error: null,

  loadDevicesAndSettings: async () => {
    try {
      const settings = await voiceGetSettings();
      set({ settings, settingsReady: true, error: null });
      applyMicrophone(get());
      set({ devices: await voiceListDevices() });
    } catch (e) {
      set({ error: String(e) });
    }
    await get().refreshCameraDevices();
  },

  refreshCameraDevices: async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      set({ cameraDevices: list.filter((d) => d.kind === "videoinput") });
    } catch {
      // Ignore permission/enumeration errors outside browser/webview media context
    }
  },

  updateSettings: async (next) => {
    const saved = await voiceUpdateSettings(next);
    set({ settings: saved, settingsReady: true, pttActive: false, error: null });
    applyMicrophone(get());
  },

  setPttShortcut: async (shortcut) => {
    const saved = await voiceSetPttShortcut(shortcut);
    set({ settings: saved, settingsReady: true, pttActive: false, error: null });
    applyMicrophone(get());
  },

  startAudioTest: async () => {
    await voiceStartAudioTest();
    set({ loopbackActive: true, error: null });
  },

  stopAudioTest: async () => {
    await voiceStopAudioTest();
    set({
      loopbackActive: false,
      audioLevel: { level_db: -90, speaking: false, loopback_active: false },
    });
  },

  startCall: async (channelId, targetUserIds) => {
    set({ error: null, upgradeNotice: null });
    if (get().sfuSession) {
      await get()
        .leaveVoiceChannel()
        .catch(() => {});
    }
    if (get().activeCall) {
      await get()
        .hangupCall()
        .catch(() => {});
    }
    await callStart(channelId, targetUserIds);
  },

  acceptIncomingCall: async () => {
    const invite = get().incomingInvite;
    if (!invite) return;
    set({ incomingInvite: null, error: null, upgradeNotice: null });
    if (get().sfuSession) {
      await get()
        .leaveVoiceChannel()
        .catch(() => {});
    }
    if (get().activeCall && get().activeCall?.call_id !== invite.call.call_id) {
      await get()
        .hangupCall()
        .catch(() => {});
    }
    await callAccept(invite.call.call_id);
    set({ activeCall: invite.call });
  },

  rejectIncomingCall: async () => {
    const invite = get().incomingInvite;
    if (!invite) return;
    await callReject(invite.call.call_id);
    set({ incomingInvite: null });
  },

  hangupCall: async () => {
    const call = get().activeCall;
    void stopNativeScreenShare();
    p2pClient.disconnect();
    await vekkoSfuClient.disconnect().catch(() => {});
    if (!call) {
      set({
        sfuSession: null,
        videoTracks: [],
        cameraOn: false,
        screenSharing: false,
        diagnostics: null,
        pingHistory: [],
        currentPingMs: null,
        upgradeNotice: null,
      });
      return;
    }
    await callHangup(call.call_id);
    set({
      activeCall: null,
      sfuSession: null,
      videoTracks: [],
      cameraOn: false,
      screenSharing: false,
      diagnostics: null,
      pingHistory: [],
      currentPingMs: null,
      upgradeNotice: null,
    });
  },

  joinVoiceChannel: async (channelId, channelName, communityName) => {
    const prevChannelId = get().sfuSession?.channelId;
    if (prevChannelId === channelId) return;
    if (get().sfuSession) {
      await get()
        .leaveVoiceChannel()
        .catch(() => {});
    }
    if (get().activeCall) {
      await get()
        .hangupCall()
        .catch(() => {});
    }

    set({ error: null });
    const tokenResp = await voiceJoinChannel(channelId);
    const backend = tokenResp.sfu_backend;
    if (backend !== "vox_str0m") {
      await voiceLeaveChannel(channelId);
      set({ error: unsupportedSfu });
      throw new Error(unsupportedSfu);
    }
    const { deafened } = get();
    set({
      cameraOn: false,
      screenSharing: false,
      videoTracks: [],
      sfuSession: {
        mode: "channel",
        backend,
        channelId,
        roomName: tokenResp.room_name,
        channelName,
        communityName,
        canPublish: tokenResp.can_publish,
        canPublishVideo: tokenResp.can_publish_video ?? tokenResp.can_publish,
        canShareScreen: tokenResp.can_share_screen ?? tokenResp.can_publish,
        connectionState: "connecting",
      },
    });

    try {
      await vekkoSfuClient.connect(tokenResp.room_name, tokenResp.token, {
        canPublish: tokenResp.can_publish,
        microphone: get().settings,
        muted: microphoneMuted(get()) || !tokenResp.can_publish,
        deafened,
        onVideoStats: (videoStats) => set({ videoStats }),
        onActiveSpeakers: (speakerIds) => set({ activeSpeakerIds: speakerIds }),
        onVideoTracksChanged: (videoTracks) => set({ videoTracks }),
        onConnectionState: (connectionState) =>
          set((s) => (s.sfuSession ? { sfuSession: { ...s.sfuSession, connectionState } } : s)),
        onPingSample: (rttMs) => get().recordPingSample(rttMs),
        onDisconnected: () => {
          if (get().sfuSession?.channelId === channelId) {
            void stopNativeScreenShare();
            void voiceLeaveChannel(channelId).catch(() => {});
            void vekkoSfuClient.disconnect().catch(() => {});
            set({
              sfuSession: null,
              videoTracks: [],
              cameraOn: false,
              screenSharing: false,
              pingHistory: [],
              currentPingMs: null,
            });
          }
        },
        onError: (msg) => set({ error: msg }),
      });
    } catch (err) {
      await voiceLeaveChannel(channelId).catch(() => {});
      await vekkoSfuClient.disconnect().catch(() => {});
      set({
        sfuSession: null,
        videoTracks: [],
        cameraOn: false,
        screenSharing: false,
        pingHistory: [],
        currentPingMs: null,
        error: formatError(err, "Failed to connect to voice channel."),
      });
      throw err;
    }
  },

  leaveVoiceChannel: async () => {
    const sfu = get().sfuSession;
    void stopNativeScreenShare();
    await vekkoSfuClient.disconnect().catch(() => {});
    if (sfu?.mode === "channel" && sfu.channelId) {
      await voiceLeaveChannel(sfu.channelId).catch(() => {});
    }
    set({
      sfuSession: null,
      activeSpeakerIds: [],
      videoStats: [],
      videoTracks: [],
      cameraOn: false,
      screenSharing: false,
      pingHistory: [],
      currentPingMs: null,
    });
  },

  loadCommunityVoiceStates: async (communityId) => {
    try {
      const list = await voiceListCommunityStates(communityId);
      set((s) => {
        const next = { ...s.voiceChannelStates };
        for (const item of list) {
          next[item.channel_id] = item;
        }
        return { voiceChannelStates: next };
      });
    } catch {
      // Ignore if offline or unauthenticated
    }
  },

  setParticipantVolume: (userId, volume) => {
    if (get().sfuSession) {
      vekkoSfuClient.setParticipantVolume(userId, volume);
    } else if (get().activeCall) {
      p2pClient.setParticipantVolume(userId, volume);
    }
    set((s) => ({
      participantVolumes: { ...s.participantVolumes, [userId]: volume },
    }));
  },

  setScreenAudioVolume: (userId, volume) => {
    if (get().sfuSession) {
      vekkoSfuClient.setScreenAudioVolume(userId, volume);
    } else if (get().activeCall) {
      p2pClient.setScreenAudioVolume(userId, volume);
    }
    set((s) => ({
      screenAudioVolumes: { ...s.screenAudioVolumes, [userId]: volume },
    }));
  },

  handlePttState: (active) => {
    set({ pttActive: active });
    if (get().settings.input_mode === "ptt") applyMicrophone(get());
  },

  toggleMute: async () => {
    const nextMuted = !get().muted;
    const callId = get().activeCall?.call_id ?? null;
    const sfu = get().sfuSession;
    set({ muted: nextMuted });
    applyMicrophone(get());
    if (nextMuted) {
      playMuteSound();
    } else {
      playUnmuteSound();
    }
    await callSetMute(callId, nextMuted).catch(() => {});
    if (sfu) {
      if (sfu.mode === "channel" && sfu.channelId) {
        await voiceSetChannelMediaState(
          sfu.channelId,
          nextMuted,
          get().deafened,
          false,
          get().cameraOn,
          get().screenSharing,
        ).catch(() => {});
      }
    }
  },

  toggleDeafen: async () => {
    const nextDeafened = !get().deafened;
    const nextMuted = nextDeafened ? true : get().muted;
    const callId = get().activeCall?.call_id ?? null;
    const sfu = get().sfuSession;
    set({ deafened: nextDeafened, muted: nextMuted });
    if (nextDeafened) {
      playDeafenSound();
    } else {
      playUndeafenSound();
    }
    if (sfu)
      await vekkoSfuClient
        .setDeafened(nextDeafened, microphoneMuted(get()) || !sfu.canPublish)
        .catch((e) => set({ error: String(e) }));
    else if (callId) p2pClient.setDeafened(nextDeafened, microphoneMuted(get()));
    await callSetDeafen(callId, nextDeafened).catch(() => {});
    if (sfu) {
      if (sfu.mode === "channel" && sfu.channelId) {
        await voiceSetChannelMediaState(
          sfu.channelId,
          nextMuted,
          nextDeafened,
          false,
          get().cameraOn,
          get().screenSharing,
        ).catch(() => {});
      }
    }
  },

  toggleCamera: async () => {
    const { sfuSession, activeCall, cameraOn, screenSharing, muted, deafened, settings } = get();
    const nextCamera = !cameraOn;
    set({ error: null });

    if (!nextCamera) {
      try {
        if (sfuSession) {
          await vekkoSfuClient.setCameraEnabled(false);
          if (sfuSession.mode === "channel" && sfuSession.channelId) {
            await voiceSetChannelMediaState(
              sfuSession.channelId,
              muted,
              deafened,
              false,
              false,
              screenSharing,
            ).catch(() => {});
          }
        } else if (activeCall) {
          p2pClient.setCameraStream(null);
        } else {
          vekkoSfuClient.clearPendingLocalCamera();
        }
        if (activeCall) {
          await callSetVideoState(activeCall.call_id, false, screenSharing).catch(() => {});
        }
        set({ cameraOn: false, error: null });
        playCameraOffSound();
      } catch (err) {
        set({ error: formatError(err, "Failed to turn off camera.") });
      }
      return;
    }

    if (sfuSession && !sfuSession.canPublishVideo) {
      set({ error: "Missing USE_CAMERA permission in this voice channel." });
      return;
    }

    // Capture synchronously inside user click gesture before any IPC/network await
    let stream: MediaStream;
    try {
      stream = await captureCameraStream({
        deviceId: settings.camera_device,
        resolution: settings.camera_resolution,
        simulcast: settings.simulcast_enabled,
      });
    } catch (err) {
      set({ error: formatError(err, "Could not access camera device.") });
      return;
    }

    try {
      if (sfuSession) {
        await vekkoSfuClient.publishCameraStream(stream);
        if (sfuSession.mode === "channel" && sfuSession.channelId) {
          await voiceSetChannelMediaState(
            sfuSession.channelId,
            muted,
            deafened,
            false,
            true,
            screenSharing,
          ).catch(() => {});
        }
      } else if (activeCall) {
        p2pClient.setCameraStream(stream);
      }
      if (activeCall) {
        await callSetVideoState(activeCall.call_id, true, screenSharing).catch(() => {});
      }
      set({ cameraOn: true, error: null });
      playCameraOnSound();
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      set({ error: formatError(err, "Failed to start camera.") });
    }
  },

  toggleScreenShare: async () => {
    const { sfuSession, activeCall, cameraOn, screenSharing, muted, deafened, settings } = get();
    const nextShare = !screenSharing;
    set({ error: null });

    if (!nextShare) {
      try {
        void stopNativeScreenShare();
        if (sfuSession) {
          await vekkoSfuClient.setScreenShareEnabled(false);
          if (sfuSession.mode === "channel" && sfuSession.channelId) {
            await voiceSetChannelMediaState(
              sfuSession.channelId,
              muted,
              deafened,
              false,
              cameraOn,
              false,
            ).catch(() => {});
          }
        } else if (activeCall) {
          p2pClient.setScreenStream(null);
        } else {
          vekkoSfuClient.clearPendingLocalScreen();
        }
        if (activeCall) {
          await callSetVideoState(activeCall.call_id, cameraOn, false).catch(() => {});
        }
        set({ screenSharing: false, error: null });
        playScreenShareStopSound();
      } catch (err) {
        set({ error: formatError(err, "Failed to stop screen sharing.") });
      }
      return;
    }

    if (sfuSession && !sfuSession.canShareScreen) {
      set({ error: "Missing SHARE_SCREEN permission in this voice channel." });
      return;
    }

    const screenOpts = {
      resolution: settings.screen_resolution,
      audio: settings.screen_share_audio,
      simulcast: settings.simulcast_enabled,
      onEnded: () => {
        void get().stopScreenShare();
      },
    };

    // Call getDisplayMedia synchronously inside user click gesture so picker opens reliably
    let stream: MediaStream;
    try {
      stream = await captureScreenStream(screenOpts);
    } catch (err) {
      if (isUserCancelledCapture(err)) {
        return;
      }
      set({ error: formatError(err, "Failed to start screen share.") });
      return;
    }

    try {
      if (sfuSession) {
        await vekkoSfuClient.publishScreenStream(stream, screenOpts);
        if (sfuSession.mode === "channel" && sfuSession.channelId) {
          await voiceSetChannelMediaState(
            sfuSession.channelId,
            muted,
            deafened,
            false,
            cameraOn,
            true,
          ).catch(() => {});
        }
      } else if (activeCall) {
        p2pClient.setScreenStream(stream, screenOpts.onEnded);
      }
      if (activeCall) {
        await callSetVideoState(activeCall.call_id, cameraOn, true).catch(() => {});
      }
      set({ screenSharing: true, error: null });
      playScreenShareStartSound();
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      set({ error: formatError(err, "Failed to publish screen share.") });
    }
  },

  startNativeScreenShareWithSelection: async (selection) => {
    const { sfuSession, activeCall, cameraOn, muted, deafened, settings } = get();
    set({ error: null });

    if (sfuSession && !sfuSession.canShareScreen) {
      set({ error: "Missing SHARE_SCREEN permission in this voice channel." });
      return;
    }

    if (!sfuSession && !activeCall) throw new Error("Join a call before sharing.");
    const stream = await startNativeScreenShare({
      onEnded: (reason) => {
        void get()
          .stopScreenShare()
          .then(() => set({ error: reason }));
      },
      sourceId: selection.sourceId,
      resolution: selection.resolution,
      shareAudio: selection.shareAudio,
      sourceWidth: selection.sourceWidth,
      sourceHeight: selection.sourceHeight,
    });
    if (
      sfuSession
        ? get().sfuSession?.roomName !== sfuSession.roomName
        : get().activeCall?.call_id !== activeCall?.call_id
    ) {
      await stopNativeScreenShare();
      throw new Error("Call changed while starting capture.");
    }

    if (
      settings.screen_resolution !== selection.resolution ||
      settings.screen_share_audio !== selection.shareAudio
    ) {
      void get().updateSettings({
        ...settings,
        screen_resolution: selection.resolution,
        screen_share_audio: selection.shareAudio,
      });
    }

    const screenOpts = {
      resolution: selection.resolution,
      audio: selection.shareAudio,
      simulcast: settings.simulcast_enabled,
      onEnded: () => {
        void get().stopScreenShare();
      },
    };

    try {
      if (sfuSession) {
        await vekkoSfuClient.publishScreenStream(stream, screenOpts);
        if (sfuSession.mode === "channel" && sfuSession.channelId) {
          await voiceSetChannelMediaState(
            sfuSession.channelId,
            muted,
            deafened,
            false,
            cameraOn,
            true,
          ).catch(() => {});
        }
      } else if (activeCall) {
        p2pClient.setScreenStream(stream, screenOpts.onEnded);
      }
      if (activeCall) {
        await callSetVideoState(activeCall.call_id, cameraOn, true).catch(() => {});
      }
      set({ screenSharing: true, error: null });
      playScreenShareStartSound();
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      void stopNativeScreenShare();
      set({ error: formatError(err, "Failed to publish native screen share.") });
      throw err;
    }
  },

  stopScreenShare: async () => {
    if (!get().screenSharing) return;
    await get().toggleScreenShare();
  },

  refreshDiagnostics: async () => {
    const diag = await voiceGetDiagnostics();
    set({ diagnostics: diag });
  },

  setAudioLevel: (audioLevel) => {
    set({ audioLevel, loopbackActive: audioLevel.loopback_active });
  },

  setDiagnostics: (diagnostics) => {
    set({ diagnostics });
    if (diagnostics.rtt_ms != null && Number.isFinite(diagnostics.rtt_ms)) {
      get().recordPingSample(diagnostics.rtt_ms);
    }
  },

  recordPingSample: (rttMs) => {
    const rounded = Math.max(0, Math.round(rttMs));
    set((s) => ({
      currentPingMs: rounded,
      pingHistory: [...s.pingHistory.slice(-23), rounded],
    }));
  },

  clearError: () => {
    set({ error: null });
  },

  applyGatewayEvent: (event, myUserId) => {
    switch (event.t) {
      case "CALL_INCOMING": {
        const { call, from_user_id, from_display_name } = event.d;
        if (myUserId && from_user_id === myUserId) {
          set({ activeCall: call, upgradeNotice: null });
        } else {
          set({ incomingInvite: { call, from_user_id, from_display_name }, upgradeNotice: null });
        }
        break;
      }
      case "CALL_ACCEPTED": {
        const { call } = event.d;
        const isOurCall =
          get().activeCall?.call_id === call.call_id ||
          get().incomingInvite?.call.call_id === call.call_id;
        set((s) => ({
          activeCall: isOurCall ? call : s.activeCall,
          incomingInvite: s.incomingInvite?.call.call_id === call.call_id ? null : s.incomingInvite,
        }));
        if (isOurCall && call.topology === "p2p" && myUserId) {
          const { settings, deafened } = get();
          void p2pClient
            .syncCall(call, myUserId, {
              settings,
              muted: microphoneMuted(get()),
              deafened,
              onVideoTracksChanged: (videoTracks) => set({ videoTracks }),
              onVideoStats: (videoStats) => set({ videoStats }),
              onDiagnostics: (diagnostics) => set({ diagnostics }),
              onError: (msg) => set({ error: msg }),
            })
            .catch((err) => set({ error: formatError(err, "Failed to start P2P call.") }));
        }
        break;
      }
      case "CALL_OFFER": {
        const { call_id, from_user_id, sdp } = event.d;
        void p2pClient.handleOffer(call_id, from_user_id, sdp);
        break;
      }
      case "CALL_ANSWER": {
        const { call_id, from_user_id, sdp } = event.d;
        void p2pClient.handleAnswer(call_id, from_user_id, sdp);
        break;
      }
      case "CALL_ICE_CANDIDATE": {
        const { call_id, from_user_id, candidate, sdp_mid, sdp_mline_index } = event.d;
        void p2pClient.handleIceCandidate(
          call_id,
          from_user_id,
          candidate,
          sdp_mid,
          sdp_mline_index,
        );
        break;
      }
      case "CALL_MEDIA_STATE": {
        const { call_id, user_id, muted, deafened, speaking, camera_on, screen_sharing } = event.d;
        p2pClient.updateParticipantMediaState(user_id, Boolean(camera_on), Boolean(screen_sharing));
        set((s) => {
          if (!s.activeCall || s.activeCall.call_id !== call_id) return s;
          return {
            activeCall: {
              ...s.activeCall,
              participants: s.activeCall.participants.map((p) =>
                p.user_id === user_id
                  ? {
                      ...p,
                      muted,
                      deafened,
                      speaking,
                      camera_on: camera_on ?? p.camera_on,
                      screen_sharing: screen_sharing ?? p.screen_sharing,
                    }
                  : p,
              ),
            },
          };
        });
        break;
      }
      case "CALL_REJECTED":
      case "CALL_ENDED": {
        const callId = event.d.call_id;
        if (get().activeCall?.call_id === callId || get().sfuSession?.callId === callId) {
          void stopNativeScreenShare();
          p2pClient.disconnect();
          void vekkoSfuClient.disconnect().catch(() => {});
        }
        set((s) => {
          const isThisCall = s.activeCall?.call_id === callId || s.sfuSession?.callId === callId;
          return {
            activeCall: s.activeCall?.call_id === callId ? null : s.activeCall,
            incomingInvite: s.incomingInvite?.call.call_id === callId ? null : s.incomingInvite,
            sfuSession: s.sfuSession?.callId === callId ? null : s.sfuSession,
            videoTracks: isThisCall ? [] : s.videoTracks,
            cameraOn: isThisCall ? false : s.cameraOn,
            screenSharing: isThisCall ? false : s.screenSharing,
            diagnostics: s.activeCall?.call_id === callId ? null : s.diagnostics,
            pingHistory: isThisCall ? [] : s.pingHistory,
            currentPingMs: isThisCall ? null : s.currentPingMs,
          };
        });
        break;
      }
      case "CALL_UPGRADE_REQUIRED": {
        set({
          upgradeNotice: event.d.reason,
        });
        break;
      }
      case "CALL_UPGRADE_TO_SFU": {
        const { call, room_name, token, sfu_backend: backend } = event.d;
        if (backend !== "vox_str0m") {
          set({ error: unsupportedSfu });
          break;
        }
        const { deafened, settings } = get();
        const detached = p2pClient.detachLocalMediaStreams();
        p2pClient.disconnect();
        if (detached.cameraStream) {
          vekkoSfuClient.setPendingLocalCamera(detached.cameraStream, {
            deviceId: settings.camera_device,
            resolution: settings.camera_resolution,
            simulcast: settings.simulcast_enabled,
          });
        }
        if (detached.screenStream) {
          vekkoSfuClient.setPendingLocalScreen(detached.screenStream, {
            resolution: settings.screen_resolution,
            audio: settings.screen_share_audio,
            simulcast: settings.simulcast_enabled,
            onEnded: () => {
              void get().stopScreenShare();
            },
          });
        }
        set({
          activeCall: call,
          incomingInvite: null,
          upgradeNotice: "Connecting via Vekko str0m SFU.",
          sfuSession: {
            mode: "call",
            backend,
            callId: call.call_id,
            roomName: room_name,
            channelName: "Group Call (SFU)",
            canPublish: true,
            canPublishVideo: true,
            canShareScreen: true,
            connectionState: "connecting",
          },
        });
        void vekkoSfuClient
          .connect(room_name, token, {
            canPublish: true,
            microphone: settings,
            muted: microphoneMuted(get()),
            deafened,
            onVideoStats: (videoStats) => set({ videoStats }),
            onActiveSpeakers: (speakerIds) => set({ activeSpeakerIds: speakerIds }),
            onVideoTracksChanged: (videoTracks) => set({ videoTracks }),
            onConnectionState: (connectionState) =>
              set((s) => (s.sfuSession ? { sfuSession: { ...s.sfuSession, connectionState } } : s)),
            onPingSample: (rttMs) => get().recordPingSample(rttMs),
            onError: (msg) => set({ error: msg }),
          })
          .then(() => voiceTeardownP2p())
          .catch((e) =>
            set({
              error: formatError(e, "Failed to connect to Vekko str0m SFU."),
            }),
          );
        break;
      }
      case "SFU_SIGNAL": {
        void vekkoSfuClient.handleSignal(event.d);
        break;
      }
      case "SFU_ACTIVE_SPEAKERS": {
        if (get().sfuSession?.backend === "vox_str0m") {
          set({ activeSpeakerIds: event.d.speaker_ids });
          vekkoSfuClient.applyActiveSpeakers(event.d.speaker_ids);
        }
        break;
      }
      case "SFU_DIAGNOSTICS": {
        if (event.d.rtt_ms != null && Number.isFinite(event.d.rtt_ms)) {
          get().recordPingSample(event.d.rtt_ms);
        }
        break;
      }
      case "VOICE_CHANNEL_STATE": {
        const stateDto = event.d;
        set((s) => ({
          voiceChannelStates: {
            ...s.voiceChannelStates,
            [stateDto.channel_id]: stateDto,
          },
        }));
        break;
      }
      default:
        break;
    }
  },

  reset: () => {
    void stopNativeScreenShare();
    p2pClient.disconnect();
    void vekkoSfuClient.disconnect().catch(() => {});
    set({
      activeCall: null,
      incomingInvite: null,
      sfuSession: null,
      voiceChannelStates: {},
      activeSpeakerIds: [],
      videoStats: [],
      videoTracks: [],
      participantVolumes: {},
      screenAudioVolumes: {},
      pttActive: false,
      muted: false,
      deafened: false,
      cameraOn: false,
      screenSharing: false,
      loopbackActive: false,
      audioLevel: { level_db: -90, speaking: false, loopback_active: false },
      diagnostics: null,
      upgradeNotice: null,
      error: null,
    });
  },
}));

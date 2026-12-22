import { useUiStore } from "../stores/uiStore";
import type { VoiceSettingsDto } from "./ipc";

export type MicrophoneSettings = Pick<
  VoiceSettingsDto,
  "input_device" | "agc_enabled" | "rnnoise_enabled"
>;

async function resolveInputDeviceId(wantedLabel: string | null): Promise<string | undefined> {
  if (
    !wantedLabel ||
    typeof navigator === "undefined" ||
    !navigator.mediaDevices?.enumerateDevices
  ) {
    return undefined;
  }
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const match = devices.find(
      (d) =>
        d.kind === "audioinput" &&
        (d.deviceId === wantedLabel || d.label.toLowerCase() === wantedLabel.toLowerCase()),
    );
    return match?.deviceId;
  } catch {
    return undefined;
  }
}

export async function captureMicrophone(settings?: MicrophoneSettings): Promise<MediaStream> {
  const deviceId = await resolveInputDeviceId(settings?.input_device ?? null);
  const audio: MediaTrackConstraints = {
    echoCancellation: useUiStore.getState().echoCancellation,
    noiseSuppression: settings?.rnnoise_enabled ?? true,
    autoGainControl: settings?.agc_enabled ?? true,
    sampleRate: { ideal: 48000 },
    channelCount: { ideal: 1 },
  };
  const open = (constraints: MediaTrackConstraints) =>
    navigator.mediaDevices.getUserMedia({ audio: constraints, video: false });
  if (!deviceId) return open(audio);
  try {
    return await open({ ...audio, deviceId: { exact: deviceId } });
  } catch (error) {
    if (
      !(error instanceof DOMException) ||
      !["OverconstrainedError", "ConstraintNotSatisfiedError"].includes(error.name)
    )
      throw error;
    return open(audio);
  }
}

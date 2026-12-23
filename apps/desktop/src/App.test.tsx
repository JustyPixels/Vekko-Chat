import { VekkoTooltipProvider } from "./components/ui";
import { VoiceStageView } from "./components/layout/VoiceStageView";
import { RichMessageContent } from "./components/ui/RichMessageContent";
import { useVoiceStore } from "./stores/voiceStore";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";
import { ScreenShareModal } from "./components/layout/ScreenShareModal";
import { AuthScreen } from "./components/auth/AuthScreen";
import * as ipc from "./lib/ipc";
import { INITIAL_MESSAGES } from "./mock/previewData";
import { useAuthStore } from "./stores/authStore";
import { useThemeStore } from "./stores/themeStore";
import { useUiStore } from "./stores/uiStore";

describe("App (Phase 2 UI Foundation)", () => {
  beforeEach(() => {
    useThemeStore.getState().setTheme("dark");
    useThemeStore.getState().setDensity("comfortable");
    useAuthStore.setState({
      bootstrapped: true,
      wizardCompleted: false,
      wizardStep: 1,
      previewBypass: true,
      serverUrl: "",
      serverInfo: null,
      pendingEmail: "",
      user: null,
      sessions: [],
    });
    useUiStore.setState({
      activeScope: "comm-vekko-core",
      homeView: "friends",
      activeChannelId: "ch-general",
      memberListOpen: true,
      settingsOpen: false,
      settingsTab: "appearance",
      addCommunityModalOpen: false,
      viewMode: "normal",
      friendsTab: "online",
      searchQuery: "",
      replyToMessageId: null,
      messagesByChannel: INITIAL_MESSAGES,
      voiceSession: null,
    });
  });

  it("never shares a hidden source or silently replaces a closed window", async () => {
    const source = {
      id: "window:1",
      title: "QA window",
      kind: "window",
      app_name: "QA",
      pid: 1,
      width: 800,
      height: 600,
      thumbnail_data_url: null,
    };
    const list = vi.spyOn(ipc, "screenListSources").mockResolvedValue([source]);
    const confirm = vi.fn();
    try {
      render(
        <ScreenShareModal
          open
          onOpenChange={() => {}}
          defaultResolution="720p30"
          defaultAudio={false}
          onConfirm={confirm}
        />,
      );
      const start = screen.getByRole("button", { name: "Start sharing" });
      const win = await screen.findByRole("button", { name: /QA window/ });
      expect(start).toBeDisabled();
      fireEvent.click(win);
      expect(start).toBeEnabled();
      fireEvent.click(screen.getByRole("tab", { name: /Screens/ }));
      expect(start).toBeDisabled();
      fireEvent.click(screen.getByRole("tab", { name: /Windows|Applications/ }));
      fireEvent.click(screen.getByRole("button", { name: /QA window/ }));
      list.mockResolvedValue([{ ...source, id: "window:2", title: "Different window" }]);
      fireEvent.click(screen.getByRole("button", { name: /Refresh/ }));
      await screen.findByRole("button", { name: /Different window/ });
      expect(start).toBeDisabled();
      fireEvent.click(start);
      expect(confirm).not.toHaveBeenCalled();
    } finally {
      list.mockRestore();
    }
  });
  it("keeps credentials hidden until a server is selected", () => {
    useAuthStore.setState({ previewBypass: false, wizardCompleted: true, serverUrl: "" });
    render(<AuthScreen />);
    expect(screen.getByLabelText("Server Address")).toHaveValue("");
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect" })).toBeDisabled();
  });
  it("returns from preview without losing setup and supports offline exploration", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Back to setup" }));
    fireEvent.click(screen.getByRole("button", { name: "Explore offline preview" }));
    expect(screen.getByText("Offline preview")).toBeInTheDocument();
  });
  it("tracks the keyboard selection in Quick Switcher", async () => {
    render(<App />);
    act(() => useUiStore.getState().setQuickSwitcherOpen(true));
    const input = await screen.findByRole("combobox");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute(
      "aria-activedescendant",
      screen.getByRole("option", { selected: true }).id,
    );
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("renders main Discord-inspired layout and sends a preview message", () => {
    render(<App />);

    expect(screen.getByRole("navigation", { name: /communities and home/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "general" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: /community members/i })).toBeInTheDocument();

    const input = screen.getByLabelText("Message #general");
    fireEvent.change(input, { target: { value: "Testing Phase 2 message flow!" } });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(input).toHaveValue("Testing Phase 2 message flow!");
    fireEvent.submit(input.closest("form")!);

    expect(screen.getByText("Testing Phase 2 message flow!")).toBeInTheDocument();
  });

  it("navigates to Home -> Friends and switches tabs", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Home & Direct Messages" }));
    expect(screen.getByRole("heading", { name: "Friends" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Message Elena Vance" })).toBeInTheDocument();

    const online = screen.getByRole("tab", { name: "Online" });
    fireEvent.keyDown(online, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "Blocked" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("tab", { name: "Blocked" }), { key: "Home" });
    expect(online).toHaveAttribute("aria-selected", "true");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Blocked" }));
    fireEvent.click(screen.getByRole("tab", { name: "Blocked" }));
    expect(screen.getByText("Blocked User")).toBeInTheDocument();
  });

  it("reopens the camera at the selected resolution and releases the preview", async () => {
    const stop = vi.fn();
    const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
    const original = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });
    try {
      render(<App />);
      fireEvent.click(screen.getByRole("button", { name: "Open Settings" }));
      fireEvent.click(screen.getByText("Voice & Video"));
      fireEvent.click(screen.getByText("Test Camera"));
      await waitFor(() =>
        expect(getUserMedia).toHaveBeenCalledWith({
          audio: false,
          video: expect.objectContaining({ width: { ideal: 1280 } }),
        }),
      );
      fireEvent.change(screen.getByLabelText("Camera Resolution"), { target: { value: "480p30" } });
      await waitFor(() =>
        expect(getUserMedia).toHaveBeenCalledWith({
          audio: false,
          video: expect.objectContaining({ width: { ideal: 854 } }),
        }),
      );
      expect(stop).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByText("Stop Preview"));
      expect(stop).toHaveBeenCalledTimes(2);
      fireEvent.change(screen.getByLabelText("Camera Resolution"), { target: { value: "720p30" } });
    } finally {
      if (original) Object.defineProperty(navigator, "mediaDevices", original);
      else Reflect.deleteProperty(navigator, "mediaDevices");
    }
  });

  it("joins a voice channel, renders Voice Stage + Dock, and disconnects", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /engineering lounge/i }));
    expect(screen.getByText(/Voice Stage Preview — Engineering Lounge/i)).toBeInTheDocument();
    expect(screen.getByText("Voice Preview")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Disconnect voice channel" }));
    expect(screen.queryByText("Voice Preview")).not.toBeInTheDocument();
  });

  it("renders Loading, Error, and Empty QA states cleanly", () => {
    render(<App />);

    act(() => {
      useUiStore.getState().setViewMode("loading");
    });
    expect(screen.getByRole("status")).toHaveTextContent(/Loading #general history/i);

    act(() => {
      useUiStore.getState().setViewMode("error");
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/Connection Interrupted/i);
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    act(() => {
      useUiStore.getState().setViewMode("empty");
    });
    expect(screen.getByText("Welcome to #general")).toBeInTheDocument();
  });

  it("opens Settings, switches theme, and verifies real Rust Core IPC in Diagnostics", async () => {
    vi.spyOn(ipc, "fetchAppRuntimeInfo").mockResolvedValue({
      app_name: "Vekko",
      app_version: "0.1.0",
      protocol_version: 1,
      os: "windows",
      arch: "x86_64",
      media_engine_target: "Native Rust Media Engine (Planned Phase 8)",
      log_directory: "E:\\VekkoChat\\logs",
    });
    vi.spyOn(ipc, "pingRustCore").mockResolvedValue("pong");

    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Open Settings" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /alabaster light/i }));
    expect(document.documentElement.dataset.theme).toBe("light");

    fireEvent.click(screen.getByRole("tab", { name: "Diagnostics" }));
    await waitFor(() => {
      expect(screen.getByText("pong")).toBeInTheDocument();
    });
    expect(screen.getByText("v0.1.0 (v1)")).toBeInTheDocument();
  });
});

it("controls remote audio-only shares without muting the participant or leaving voice", () => {
  const state = useVoiceStore.getState();
  useVoiceStore.setState({
    activeCall: {
      call_id: "test",
      channel_id: "ch",
      initiator_id: "other",
      topology: "p2p",
      max_p2p_participants: 3,
      created_at: "",
      participants: [
        {
          user_id: "other",
          username: "other",
          display_name: "Other",
          muted: false,
          deafened: false,
          speaking: false,
          screen_sharing: true,
        },
      ],
    },
  });
  try {
    render(
      <VekkoTooltipProvider>
        <VoiceStageView channelName="Test" />
      </VekkoTooltipProvider>,
    );
    fireEvent.change(screen.getByLabelText("Shared audio volume for Other"), {
      target: { value: "0.35" },
    });
    expect(useVoiceStore.getState().screenAudioVolumes.other).toBe(0.35);
    fireEvent.click(screen.getByRole("button", { name: "Stop listening" }));
    expect(useVoiceStore.getState().screenAudioVolumes.other).toBe(0);
    expect(useVoiceStore.getState().activeCall?.call_id).toBe("test");
    expect(useVoiceStore.getState().participantVolumes.other).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Listen again" }));
    expect(useVoiceStore.getState().screenAudioVolumes.other).toBe(0.35);
  } finally {
    useVoiceStore.setState(state);
  }
});
it("replaces an allowed GIF URL with frame one, animates on hover and restores the badge", () => {
  const runtime = vi.spyOn(ipc, "isTauriRuntime").mockReturnValue(true);
  const drawImage = vi.fn();
  const ctx = vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
  try {
    const url = "https://media0.giphy.com/media/test/giphy.gif?x=1";
    const { container, rerender } = render(
      <RichMessageContent content={"Nice " + url} embedsAllowed />,
    );
    expect(screen.getByText("Nice")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    const gif = screen.getByRole("img", { name: "Animated GIF" });
    const img = container.querySelector("img")!;
    Object.defineProperties(img, { naturalWidth: { value: 320 }, naturalHeight: { value: 200 } });
    fireEvent.load(img);
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("GIF")).toBeInTheDocument();
    fireEvent.mouseEnter(gif);
    expect(screen.queryByText("GIF")).toBeNull();
    expect(container.querySelector("img")).toHaveAttribute("src", url);
    fireEvent.mouseLeave(gif);
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("GIF")).toBeInTheDocument();
    rerender(<RichMessageContent content={url} embedsAllowed={false} />);
    expect(screen.getByRole("link")).toHaveAttribute("href", url);
    expect(container.querySelector("canvas")).toBeNull();
  } finally {
    runtime.mockRestore();
    ctx.mockRestore();
  }
});

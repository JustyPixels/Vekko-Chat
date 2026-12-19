import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import App from "./App";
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

  it("renders main Discord-inspired layout and sends a preview message", () => {
    render(<App />);

    expect(screen.getByRole("navigation", { name: /communities and home/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "general" })).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: /community members/i })).toBeInTheDocument();

    const input = screen.getByLabelText("Message #general");
    fireEvent.change(input, { target: { value: "Testing Phase 2 message flow!" } });
    fireEvent.submit(input.closest("form")!);

    expect(screen.getByText("Testing Phase 2 message flow!")).toBeInTheDocument();
  });

  it("navigates to Home -> Friends and switches tabs", () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: "Home & Direct Messages" }));
    expect(screen.getByRole("heading", { name: "Friends" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Message Elena Vance" })).toBeInTheDocument();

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

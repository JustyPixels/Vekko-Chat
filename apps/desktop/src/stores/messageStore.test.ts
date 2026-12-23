import { beforeEach, describe, expect, it, vi } from "vitest";

import * as ipc from "../lib/ipc";
import type { MessageDto } from "../lib/ipc";
import { useMessageStore } from "./messageStore";

function sampleMessage(overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id: "01900000-0000-7000-8000-000000000001",
    channel_id: "ch-1",
    community_id: "comm-1",
    author_id: "user-1",
    author_username: "alice",
    author_display_name: "Alice",
    reply_to_id: null,
    reply_preview: null,
    client_nonce: null,
    content: "Hello Vekko",
    mentions_everyone: false,
    mentioned_user_ids: [],
    reactions: [],
    edited_at: null,
    deleted_at: null,
    created_at: "2026-12-04T00:00:00Z",
    ...overrides,
  };
}

describe("messageStore", () => {
  beforeEach(() => {
    useMessageStore.getState().reset();
  });

  it("does not mark an offline snapshot read and clears it on rejection", async () => {
    const list = vi
      .spyOn(ipc, "messagesList")
      .mockResolvedValueOnce({ offline: true, items: [sampleMessage()], has_more: false })
      .mockRejectedValueOnce("Forbidden");
    vi.spyOn(ipc, "outboxList").mockResolvedValue([]);
    const read = vi.spyOn(ipc, "channelsMarkRead");
    const store = useMessageStore.getState();
    await store.loadMessages("ch-1");
    expect(useMessageStore.getState().offlineChannel).toBe("ch-1");
    expect(read).not.toHaveBeenCalled();
    await store.loadMessages("ch-1");
    expect(list).toHaveBeenCalledTimes(2);
    expect(useMessageStore.getState().historyFailure).toEqual({ channelId: "ch-1", denied: true });
    expect(useMessageStore.getState().messagesByChannel["ch-1"]).toEqual([]);
    expect(useMessageStore.getState().offlineChannel).toBeNull();
    vi.restoreAllMocks();
  });

  it("retries by nonce and keeps the response inside its thread", async () => {
    const msg = sampleMessage({ thread_root_id: "root", client_nonce: "nonce" });
    const retry = vi.spyOn(ipc, "outboxRetry").mockResolvedValue(msg);
    await useMessageStore.getState().retryOutbox({
      channel_id: "ch-1",
      client_nonce: "nonce",
      content: "hello",
      reply_to_id: null,
      status: "retry",
      last_error: null,
      created_at: msg.created_at,
    });
    expect(retry).toHaveBeenCalledWith("ch-1", "nonce");
    expect(useMessageStore.getState().threadMessagesByRootId.root).toEqual([msg]);
    expect(useMessageStore.getState().messagesByChannel["ch-1"] ?? []).toEqual([]);
    vi.restoreAllMocks();
  });

  it("handles MESSAGE_CREATE, MESSAGE_UPDATE, and MESSAGE_DELETE gateway events", () => {
    const store = useMessageStore.getState();
    const msg = sampleMessage();

    store.applyGatewayEvent({ t: "MESSAGE_CREATE", d: msg }, "user-2");
    expect(useMessageStore.getState().messagesByChannel["ch-1"]).toHaveLength(1);

    // Duplicate client_nonce or id updates in place
    store.applyGatewayEvent(
      {
        t: "MESSAGE_UPDATE",
        d: { ...msg, content: "Edited content", edited_at: "2026-12-04T00:01:00Z" },
      },
      "user-2",
    );
    const updated = useMessageStore.getState().messagesByChannel["ch-1"];
    expect(updated).toHaveLength(1);
    expect(updated[0].content).toBe("Edited content");

    store.applyGatewayEvent(
      {
        t: "MESSAGE_DELETE",
        d: { id: msg.id, channel_id: "ch-1", deleted_at: "2026-12-04T00:02:00Z" },
      },
      "user-2",
    );
    expect(useMessageStore.getState().messagesByChannel["ch-1"]).toHaveLength(0);
  });

  it("tracks reactions, typing indicators, read updates, and DM threads", () => {
    const store = useMessageStore.getState();
    const msg = sampleMessage();
    store.applyGatewayEvent({ t: "MESSAGE_CREATE", d: msg }, "user-2");

    store.applyGatewayEvent(
      {
        t: "REACTION_ADD",
        d: { channel_id: "ch-1", message_id: msg.id, user_id: "user-2", emoji: "👍" },
      },
      "user-2",
    );
    expect(useMessageStore.getState().messagesByChannel["ch-1"][0].reactions).toEqual([
      { emoji: "👍", count: 1, reacted_by_me: true },
    ]);

    store.applyGatewayEvent(
      {
        t: "REACTION_REMOVE",
        d: { channel_id: "ch-1", message_id: msg.id, user_id: "user-2", emoji: "👍" },
      },
      "user-2",
    );
    expect(useMessageStore.getState().messagesByChannel["ch-1"][0].reactions).toEqual([]);

    store.applyGatewayEvent(
      {
        t: "TYPING_START",
        d: { channel_id: "ch-1", user_id: "user-1", display_name: "Alice", expires_in_ms: 5000 },
      },
      "user-2",
    );
    expect(useMessageStore.getState().typingByChannel["ch-1"]).toHaveLength(1);

    store.applyGatewayEvent(
      {
        t: "DM_CREATE",
        d: {
          channel_id: "dm-1",
          peer_user_id: "user-1",
          peer_username: "alice",
          peer_display_name: "Alice",
          peer_status: "online",
          last_message_id: null,
          last_message_preview: null,
          last_message_at: null,
          unread_count: 0,
        },
      },
      "user-2",
    );
    expect(useMessageStore.getState().dms).toHaveLength(1);

    store.setGatewayStatus({ status: "connected", resync_required: false, detail: null });
    expect(useMessageStore.getState().gatewayStatus).toBe("connected");
  });
});

it("keeps a gateway message received during a history refresh", async () => {
  const store = useMessageStore.getState();
  store.reset();
  vi.spyOn(ipc, "messagesList").mockResolvedValueOnce({ items: [], has_more: false });
  vi.spyOn(ipc, "outboxList").mockResolvedValue([]);
  try {
    const load = store.loadMessages("ch-1");
    store.applyGatewayEvent({ t: "MESSAGE_CREATE", d: sampleMessage() }, "user-1");
    await load;
    expect(useMessageStore.getState().messagesByChannel["ch-1"]).toHaveLength(1);
  } finally {
    vi.restoreAllMocks();
  }
});
it("does not restore history from a previous account after reset", async () => {
  const store = useMessageStore.getState();
  store.reset();
  vi.spyOn(ipc, "messagesList").mockResolvedValueOnce({
    items: [sampleMessage()],
    has_more: false,
  });
  vi.spyOn(ipc, "outboxList").mockResolvedValue([]);
  try {
    const load = store.loadMessages("ch-1");
    store.reset();
    await load;
    expect(useMessageStore.getState().messagesByChannel).toEqual({});
  } finally {
    vi.restoreAllMocks();
  }
});

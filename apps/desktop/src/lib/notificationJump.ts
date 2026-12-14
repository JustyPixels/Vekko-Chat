import { useCommunityStore } from "../stores/communityStore";
import { useMessageStore } from "../stores/messageStore";
import { type LiveNotificationItem, useNotificationStore } from "../stores/notificationStore";
import { useUiStore } from "../stores/uiStore";

export async function navigateToNotification(item: LiveNotificationItem): Promise<void> {
  const notifStore = useNotificationStore.getState();
  notifStore.markRead(item.id);
  notifStore.dismissToast(item.id);

  const ui = useUiStore.getState();
  if (item.kind === "friend_request") {
    ui.selectHome("friends");
    ui.setFriendsTab("pending");
    return;
  }

  if (!item.channelId) {
    return;
  }

  if (item.communityId) {
    const communityStore = useCommunityStore.getState();
    if (!communityStore.detailsById[item.communityId]) {
      await communityStore.loadCommunityDetails(item.communityId).catch(() => {});
    }
    ui.selectCommunity(item.communityId);
    ui.selectChannel(item.channelId);
  } else {
    const msgStore = useMessageStore.getState();
    if (!msgStore.dms.some((d) => d.channel_id === item.channelId)) {
      await msgStore.fetchDms().catch(() => {});
    }
    ui.selectDm(item.channelId);
  }

  if (item.messageId) {
    useMessageStore.getState().setHighlightedMessageId(item.messageId, "notification");
  }
}

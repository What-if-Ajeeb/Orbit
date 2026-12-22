import type { ChatHeaderModel, ChatHeaderStatus } from '../topbar/chatHeaderModel';
import { chatHeaderModel } from '../topbar/chatHeaderModel';
import type { ChannelChatHeader, TaskDetailHeaderInfo } from '../AgentChatView.types';

export type ChatHeaderScreenInput = {
  activeTitle: string;
  agentName: string;
  aiLabel: string;
  bindingName?: string | null;
  channel: ChannelChatHeader | null;
  detail: TaskDetailHeaderInfo | null;
  friendlyStep?: string | null;
  needsInputElsewhere?: boolean;
  runningElsewhere?: boolean;
  status?: ChatHeaderStatus;
  unreadElsewhere?: boolean;
};

/**
 * Maps the chat screen's three shapes (task detail, channel, main thread) onto
 * the conversation bar model. Channel binding falls back to the header's own
 * plugin name so a bound channel never loses its label.
 */
export function chatHeaderFor(input: ChatHeaderScreenInput): ChatHeaderModel {
  const shared = {
    status: input.status ?? 'idle',
    friendlyStep: input.friendlyStep,
    runningElsewhere: input.runningElsewhere,
    needsInputElsewhere: input.needsInputElsewhere,
    unreadElsewhere: input.unreadElsewhere,
  };

  if (input.detail) {
    return chatHeaderModel({
      ...shared,
      context: 'task',
      title: input.detail.title,
      taskStatus: input.detail.status,
    });
  }

  if (input.channel) {
    return chatHeaderModel({
      ...shared,
      context: 'channel',
      channelName: input.channel.name,
      bindingName: input.bindingName ?? input.channel.pluginName,
    });
  }

  return chatHeaderModel({
    ...shared,
    context: 'main',
    title: input.activeTitle,
    agentName: input.agentName,
    modelName: input.aiLabel,
  });
}

/** One status wins: a pending approval outranks running, which outranks a failure. */
export function chatHeaderStatus(input: {
  failed: boolean;
  needsInput: boolean;
  running: boolean;
}): ChatHeaderStatus {
  if (input.needsInput) {
    return 'needs';
  }

  if (input.running) {
    return 'working';
  }

  if (input.failed) {
    return 'error';
  }

  return 'idle';
}

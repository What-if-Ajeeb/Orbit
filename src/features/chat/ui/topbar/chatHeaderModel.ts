export type ChatHeaderContext = 'main' | 'channel' | 'history' | 'task';
export type ChatHeaderStatus = 'idle' | 'working' | 'needs' | 'error';
export type ChatHeaderIcon = 'chat' | 'channel' | 'history' | 'task';
export type ChatHeaderTone = 'muted' | 'working' | 'needs' | 'error';
export type ChatHeaderDot = 'attention' | 'running' | null;

/**
 * One dot rule for the bar and every conversation row: anything waiting on the
 * person (or unread) is attention; only background work is running.
 */
export function conversationDot(input: {
  needsInput?: boolean;
  running?: boolean;
  unread?: boolean;
}): ChatHeaderDot {
  if (input.needsInput || input.unread) {
    return 'attention';
  }

  if (input.running) {
    return 'running';
  }

  return null;
}

export type ChatHeaderModelInput = {
  context: ChatHeaderContext;
  title?: string | null;
  channelName?: string | null;
  bindingName?: string | null;
  historyDate?: string | null;
  agentName?: string | null;
  modelName?: string | null;
  status?: ChatHeaderStatus;
  friendlyStep?: string | null;
  taskStatus?: string | null;
  creatorMode?: boolean;
  runningElsewhere?: boolean;
  needsInputElsewhere?: boolean;
  unreadElsewhere?: boolean;
};

export type ChatHeaderModel = {
  leftAction: 'menu' | 'back';
  icon: ChatHeaderIcon;
  title: string;
  subtitle: string;
  subtitleTone: ChatHeaderTone;
  /** Dot beside the subtitle while a status applies. */
  statusDot: Exclude<ChatHeaderStatus, 'idle'> | null;
  /** Dot on the right overflow button. */
  dot: ChatHeaderDot;
};

function clean(value: string | null | undefined): string {
  return value?.trim() ?? '';
}

function statusCopy(status: ChatHeaderStatus, friendlyStep?: string | null): string {
  if (status === 'working') return clean(friendlyStep) || 'Working on it…';
  if (status === 'needs') return 'Needs input';
  if (status === 'error') return 'Could not finish';
  return '';
}

function statusTone(status: ChatHeaderStatus): ChatHeaderTone {
  if (status === 'working') return 'working';
  if (status === 'needs') return 'needs';
  if (status === 'error') return 'error';
  return 'muted';
}

function withCreatorMode(subtitle: string, creatorMode?: boolean): string {
  if (!creatorMode) return subtitle;
  return subtitle ? `${subtitle} · Creator mode` : 'Creator mode';
}

/**
 * One source of truth for the chat bar. Missing data stays empty; nothing is
 * inferred from a similar-sounding field.
 */
export function chatHeaderModel(input: ChatHeaderModelInput): ChatHeaderModel {
  const status = input.status ?? 'idle';
  const title = clean(input.title);
  const channel = clean(input.channelName);
  const who = clean(input.agentName) || clean(input.modelName);
  const dot = conversationDot({
    needsInput: input.needsInputElsewhere,
    running: input.runningElsewhere,
    unread: input.unreadElsewhere,
  });
  const statusText = statusCopy(status, input.friendlyStep);
  const baseTone = statusTone(status);

  if (input.context === 'task') {
    const subtitle =
      clean(input.taskStatus) ||
      (status === 'working'
        ? 'Working on it…'
        : status === 'needs'
          ? 'Needs input'
          : status === 'error'
            ? 'Could not finish'
            : '');

    return {
      leftAction: 'back',
      icon: 'task',
      title,
      subtitle: withCreatorMode(subtitle, input.creatorMode),
      subtitleTone: baseTone,
      statusDot: status === 'idle' ? null : status,
      dot,
    };
  }

  if (input.context === 'history') {
    const date = clean(input.historyDate);
    return {
      leftAction: 'back',
      icon: 'history',
      title,
      subtitle: withCreatorMode(
        statusText || `Chat history${date ? ` · ${date}` : ''}`,
        input.creatorMode
      ),
      subtitleTone: baseTone,
      statusDot: status === 'idle' ? null : status,
      dot,
    };
  }

  if (input.context === 'channel') {
    const binding = clean(input.bindingName) || who;
    return {
      leftAction: 'menu',
      icon: 'channel',
      title: channel || title,
      subtitle: withCreatorMode(
        statusText || `Channel${binding ? ` · ${binding}` : ''}`,
        input.creatorMode
      ),
      subtitleTone: baseTone,
      statusDot: status === 'idle' ? null : status,
      dot,
    };
  }

  return {
    leftAction: 'menu',
    icon: 'chat',
    title,
    subtitle: withCreatorMode(
      statusText || `Main thread${who ? ` · ${who}` : ''}`,
      input.creatorMode
    ),
    subtitleTone: baseTone,
    statusDot: status === 'idle' ? null : status,
    dot,
  };
}

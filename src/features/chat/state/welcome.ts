import type { ChatMessage, ChatStore, WelcomeTrigger } from '@/engine/chat/chat';

/**
 * One switchboard for the locally generated welcome message. Product can turn
 * a trigger off without touching chat storage or the AgentChatView.
 */
export const WELCOME_POLICY = {
  /** First time a channel is opened in a signed-in session. */
  channelFirstOpen: true,
  /** First time a fresh account opens its primary chat. */
  userFirstChat: true,
} as const;

export type WelcomePolicy = {
  channelFirstOpen: boolean;
  userFirstChat: boolean;
};

/** The welcome keeps the purpose on one line so the channel stays calm. */
export const WELCOME_PURPOSE_MAX_LENGTH = 140;

function welcomePurposeLine(purpose: string | null | undefined): string {
  const singleLine = purpose?.replace(/\s+/g, ' ').trim() ?? '';

  if (!singleLine) {
    return '';
  }

  const characters = Array.from(singleLine);
  const clipped =
    characters.length > WELCOME_PURPOSE_MAX_LENGTH
      ? `${characters.slice(0, WELCOME_PURPOSE_MAX_LENGTH - 1).join('').trimEnd()}…`
      : singleLine;

  return `\nPurpose: ${clipped}`;
}

export type WelcomeTemplate = {
  /** Exactly one question so the welcome stays a single, calm prompt. */
  question: string;
  starters: readonly [string, string, string];
};

const DEFAULT_TEMPLATE: WelcomeTemplate = {
  question: 'What would you like to work on?',
  starters: ['Plan my next step', 'Summarize something for me', 'Help me draft a message'],
};

/** Keyed by the final segment of a plugin id, e.g. `orbit.builtin.tasks`. */
const PLUGIN_TEMPLATES: Record<string, WelcomeTemplate> = {
  tasks: {
    question: 'What should we get done first?',
    starters: ['Plan my day', 'Add a reminder', 'Review overdue tasks'],
  },
  projects: {
    question: 'Which project should we move forward?',
    starters: ['Summarize a project', 'Plan the next milestone', 'List open tasks'],
  },
  memory: {
    question: 'What should I remember?',
    starters: ['Save a preference', 'Recall something', 'Review saved memories'],
  },
  files: {
    question: 'What file should we work with?',
    starters: ['Find a file', 'Summarize a document', 'Organize my files'],
  },
  browser: {
    question: 'What should we look up?',
    starters: ['Search the web', 'Compare two sources', 'Summarize a page'],
  },
  code: {
    question: 'What are we building?',
    starters: ['Explain an error', 'Plan a small feature', 'Review a snippet'],
  },
  buddy: {
    question: 'How is your day going?',
    starters: ['Check in with Buddy', 'Set a Buddy goal', 'Review Buddy progress'],
  },
  mcp: {
    question: 'Which app should we connect?',
    starters: ['List connected apps', 'Explain a tool', 'Test a connection'],
  },
  sandbox: {
    question: 'What should we try in the sandbox?',
    starters: ['Run a small script', 'Test an idea', 'Explain the sandbox'],
  },
  agent: {
    question: 'What should the agent handle?',
    starters: ['Plan a workflow', 'Review recent activity', 'Set up an agent task'],
  },
};

export function welcomeTemplateFor(
  pluginId: string | null | undefined
): WelcomeTemplate {
  const key = pluginId?.split('.').pop()?.trim().toLowerCase() ?? '';

  return PLUGIN_TEMPLATES[key] ?? DEFAULT_TEMPLATE;
}

export function buildWelcomeContent(input: {
  channelName?: string | null;
  purpose?: string | null;
  pluginName?: string | null;
  template: WelcomeTemplate;
}): string {
  const intro = input.channelName
    ? `Welcome to #${input.channelName}.`
    : 'Welcome to Orbit.';
  const context = input.pluginName ? ` ${input.pluginName} is here for context.` : '';
  const purpose = input.channelName ? welcomePurposeLine(input.purpose) : '';

  return `${intro}${context}${purpose}\n\n${input.template.question}`;
}

export function welcomeEnabled(
  trigger: WelcomeTrigger,
  policy: WelcomePolicy = WELCOME_POLICY
): boolean {
  return trigger === 'channel-first-open'
    ? policy.channelFirstOpen
    : policy.userFirstChat;
}

/**
 * Inserts one assistant welcome row only when the conversation is empty and a
 * model is configured. `turnKey` plus the unique message index makes repeated
 * focus events and racing opens idempotent.
 */
export async function ensureWelcomeMessage(input: {
  store: ChatStore;
  userId: number;
  conversationId: number;
  trigger: WelcomeTrigger;
  channelName?: string | null;
  purpose?: string | null;
  pluginId?: string | null;
  pluginName?: string | null;
  aiConfigured: boolean;
  policy?: WelcomePolicy;
}): Promise<ChatMessage | null> {
  if (!input.aiConfigured || !welcomeEnabled(input.trigger, input.policy)) {
    return null;
  }

  const existing = await input.store.listMessages(
    input.userId,
    input.conversationId,
    1
  );

  if (existing.length > 0) {
    return null;
  }

  const template = welcomeTemplateFor(input.pluginId);

  return input.store.addMessage(
    input.userId,
    input.conversationId,
    'assistant',
    buildWelcomeContent({
      channelName: input.channelName,
      purpose: input.purpose,
      pluginName: input.pluginName,
      template,
    }),
    [],
    [],
    {
      kind: 'welcome',
      welcome: {
        trigger: input.trigger,
        starters: [...template.starters],
      },
      turnKey: `welcome:${input.conversationId}`,
    }
  );
}

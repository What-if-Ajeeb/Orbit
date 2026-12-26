import {
  formatPluginMentionToken,
  pluginChatPrompt,
  type PluginMentionRef,
} from '@/engine/plugins/mentions';

/** Exact `@[Name]` token the composer resolves to this plugin. */
export function pluginChatMention(plugin: PluginMentionRef): string {
  return formatPluginMentionToken(plugin);
}

/** Prefilled chat route; the user still reviews and taps send. */
export function pluginChatHref(plugin: PluginMentionRef): string {
  const prompt = pluginChatPrompt(plugin);
  return `/chat?prompt=${encodeURIComponent(prompt)}&t=${Date.now()}`;
}

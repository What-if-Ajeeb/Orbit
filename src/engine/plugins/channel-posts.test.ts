import { describe, expect, it } from 'vitest';

import {
  channelPostKey,
  channelPostStateKey,
  evaluateChannelPost,
  normalizePluginChannelPost,
  parseChannelPostState,
  PLUGIN_POST_BODY_MAX,
  PLUGIN_POST_DAILY_LIMIT,
  PLUGIN_POST_DEDUPE_MS,
  PLUGIN_POST_HOURLY_LIMIT,
  pluginPostUrl,
  recordChannelPost,
  type PluginChannelPostState,
} from '@/engine/plugins/channel-posts';

function state(
  overrides: Partial<PluginChannelPostState> = {}
): PluginChannelPostState {
  return {
    declinedAt: null,
    channelId: null,
    postTimes: [],
    recent: [],
    ...overrides,
  };
}

describe('plugin channel posts', () => {
  it('normalizes title and body and keeps the plugin-home link', () => {
    expect(
      normalizePluginChannelPost(
        {
          title: '  Build\n finished  ',
          body: '  Release 42 is ready.  ',
          url: '/plugin/ci?screen=builds',
        },
        'ci',
        ['builds']
      )
    ).toEqual({
      title: 'Build finished',
      body: 'Release 42 is ready.',
      url: '/plugin/ci?screen=builds',
    });
  });

  it('rejects empty, oversized and malformed posts', () => {
    expect(normalizePluginChannelPost(null, 'ci')).toBeNull();
    expect(normalizePluginChannelPost({ title: '', body: 'x' }, 'ci')).toBeNull();
    expect(
      normalizePluginChannelPost(
        { title: 'Update', body: 'x'.repeat(PLUGIN_POST_BODY_MAX + 1) },
        'ci'
      )
    ).toBeNull();
    expect(
      normalizePluginChannelPost({ title: 'x'.repeat(121), body: 'ok' }, 'ci')
    ).toBeNull();
  });

  it('only accepts this plugin’s own plugin-home link', () => {
    expect(pluginPostUrl('ci', '/plugin/ci', [])).toBe('/plugin/ci');
    expect(pluginPostUrl('ci', '/plugin/other', [])).toBeNull();
    expect(pluginPostUrl('ci', 'https://evil.example/plugin/ci', [])).toBeNull();
    expect(pluginPostUrl('ci', '/plugin/ci?screen=builds', [])).toBeNull();
    expect(pluginPostUrl('ci', '/plugin/ci?screen=builds&x=1', ['builds'])).toBeNull();
    expect(pluginPostUrl('ci', '/plugin/ci?screen=missing', ['builds'])).toBeNull();
    expect(pluginPostUrl('ci', '/plugin/ci?screen=builds', ['builds'])).toBe(
      '/plugin/ci?screen=builds'
    );
  });

  it('round-trips bounded state and ignores corrupt JSON', () => {
    expect(parseChannelPostState(null)).toEqual(state());
    expect(parseChannelPostState('{oops')).toEqual(state());
    expect(
      parseChannelPostState(
        JSON.stringify({
          declinedAt: 10,
          channelId: 'ch_1',
          postTimes: [1, 'x', 2],
          recent: [{ key: 'k', at: 3 }, { key: 4, at: 5 }],
        })
      )
    ).toEqual({
      declinedAt: 10,
      channelId: 'ch_1',
      postTimes: [1, 2],
      recent: [{ key: 'k', at: 3 }],
    });
  });

  it('enforces the duplicate window, hourly cap and daily cap', () => {
    const now = 10 * 24 * 60 * 60 * 1000;
    const key = channelPostKey({ title: 'Update', body: 'Body' });
    const duplicate = state({
      recent: [{ key, at: now - PLUGIN_POST_DEDUPE_MS + 1 }],
    });
    expect(evaluateChannelPost(duplicate, now, key)).toBe('duplicate');
    expect(
      evaluateChannelPost(
        state({ recent: [{ key, at: now - PLUGIN_POST_DEDUPE_MS }] }),
        now,
        key
      )
    ).toBe('ok');

    const hourly = state({
      postTimes: Array.from(
        { length: PLUGIN_POST_HOURLY_LIMIT },
        (_, index) => now - index * 1_000
      ),
    });
    expect(evaluateChannelPost(hourly, now, key)).toBe('hourly');

    const daily = state({
      postTimes: Array.from(
        { length: PLUGIN_POST_DAILY_LIMIT },
        (_, index) => now - 2 * 60 * 60 * 1000 - index * 1_000
      ),
    });
    expect(evaluateChannelPost(daily, now, key)).toBe('daily');
  });

  it('records timestamps while pruning old windows', () => {
    const now = 10 * 24 * 60 * 60 * 1000;
    const key = channelPostKey({ title: 'Update', body: 'Body' });
    const recorded = recordChannelPost(
      state({
        postTimes: [now - 25 * 60 * 60 * 1000, now - 1_000],
        recent: [
          { key: 'old', at: now - PLUGIN_POST_DEDUPE_MS },
          { key: 'recent', at: now - 1_000 },
        ],
      }),
      now,
      key
    );

    expect(recorded.postTimes).toEqual([now - 1_000, now]);
    expect(recorded.recent).toEqual([
      { key: 'recent', at: now - 1_000 },
      { key, at: now },
    ]);
  });

  it('namespaces state per user and plugin', () => {
    expect(channelPostStateKey(7, 'ci')).not.toBe(channelPostStateKey(8, 'ci'));
    expect(channelPostStateKey(7, 'ci')).not.toBe(channelPostStateKey(7, 'mail'));
  });
});

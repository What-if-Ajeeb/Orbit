import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PluginEventBus } from '@/engine/plugins/events';
import { PluginPermissionManager, PluginPermissionError } from '@/engine/plugins/permissions';
import { MemoryPluginPersistence } from '@/engine/plugins/persistence';
import { createPluginSdk, type PluginSdkRegistry } from '@/engine/plugins/sdk';
import { PluginKeyValueStorage } from '@/engine/plugins/storage';
import type { PluginManifest } from '@/engine/plugins/types';
import { makeManifest } from '@/engine/plugins/__tests__/helpers';

function channelPostManifest(overrides: Partial<PluginManifest> = {}): PluginManifest {
  return makeManifest({
    pluginId: 'test.plugin',
    permissions: ['notifications.post'],
    events: { emits: ['channel.post'], listens: [] },
    routes: [{ id: 'builds', screen: 'plugin-home', title: 'Builds' }],
    ...overrides,
  });
}

function createSdk(
  manifest: PluginManifest,
  options: { granted?: boolean } = {}
) {
  const persistence = new MemoryPluginPersistence();
  const permissions = new PluginPermissionManager(persistence);
  const events = new PluginEventBus(() => 1_000);
  const received: unknown[] = [];

  events.subscribe('system', 'channel.post', (event) => {
    received.push(event);
  });

  const registry: PluginSdkRegistry = {
    getManifest: () => manifest,
    getRecord: () => null,
    hasPermission: (pluginId, permission) => permissions.has(pluginId, permission),
    approvePermissions: async () => undefined,
    registerTool: async () => () => undefined,
    getSettings: async () => ({}),
    setSetting: async () => undefined,
    deleteSetting: async () => undefined,
  };

  const sdk = createPluginSdk({
    pluginId: manifest.pluginId,
    manifest,
    registry,
    permissions,
    events,
    storage: new PluginKeyValueStorage(persistence),
    requestApproval: async () => false,
    logger: () => undefined,
  });

  return { sdk, permissions, received };
}

describe('sdk channel.post', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('requires the notifications.post grant', async () => {
    const { sdk } = createSdk(channelPostManifest());

    expect(() => sdk.events.emit('channel.post', { title: 'Build', body: 'Done' })).toThrow(
      PluginPermissionError
    );
  });

  it('requires the event to be declared in events.emits', async () => {
    const manifest = channelPostManifest({
      events: { emits: [], listens: [] },
    });
    const { sdk, permissions } = createSdk(manifest);
    await permissions.grant('test.plugin', ['notifications.post'], 'user', 'test');

    expect(() => sdk.events.emit('channel.post', { title: 'Build', body: 'Done' })).toThrow(
      /did not declare events.emits/
    );
  });

  it('emits a bounded post with its own route link', async () => {
    const { sdk, permissions, received } = createSdk(channelPostManifest());
    await permissions.grant('test.plugin', ['notifications.post'], 'user', 'test');

    sdk.events.emit('channel.post', {
      title: '  Build\n finished ',
      body: 'Release 42 is ready.',
      url: '/plugin/test.plugin?screen=builds',
    });

    expect(received).toEqual([
      {
        name: 'channel.post',
        payload: {
          title: 'Build finished',
          body: 'Release 42 is ready.',
          url: '/plugin/test.plugin?screen=builds',
        },
        origin: 'test.plugin',
        timestamp: 1_000,
      },
    ]);
  });

  it('rejects malformed posts and drops links to other screens', async () => {
    const { sdk, permissions, received } = createSdk(channelPostManifest());
    await permissions.grant('test.plugin', ['notifications.post'], 'user', 'test');

    expect(() => sdk.events.emit('channel.post', { title: '', body: 'x' })).toThrow(
      /channel.post needs/
    );
    expect(() =>
      sdk.events.emit('channel.post', { title: 'Build', body: 'x'.repeat(501) })
    ).toThrow(/channel.post needs/);

    sdk.events.emit('channel.post', {
      title: 'Build',
      body: 'Done',
      url: 'https://evil.example/plugin/test.plugin',
    });

    expect(received).toEqual([
      {
        name: 'channel.post',
        payload: { title: 'Build', body: 'Done' },
        origin: 'test.plugin',
        timestamp: 1_000,
      },
    ]);
  });

  it('keeps channel posts host-only', () => {
    const manifest = channelPostManifest({
      events: { emits: ['channel.post'], listens: ['channel.post'] },
    });
    const { sdk, permissions } = createSdk(manifest);
    return permissions
      .grant('test.plugin', ['notifications.post'], 'user', 'test')
      .then(() => {
        expect(() => sdk.events.subscribe('channel.post', () => undefined)).toThrow(
          /host event/
        );
      });
  });
});

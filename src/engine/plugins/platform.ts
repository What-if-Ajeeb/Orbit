import type { SQLiteDatabase } from 'expo-sqlite';

import { agentToolRegistry } from '@/engine/ai/tool-registry';
import { getUserForSession } from '@/platform/auth/auth';
import { getStoredSessionToken } from '@/platform/storage/session-storage';
import { loadMonitorSettings } from '@/engine/monitoring/settings';
import {
  refreshMcpTools,
  setMcpToolGate,
  type McpSyncResult,
} from '@/engine/mcp/registry';
import { loadMcpServers, type McpServerConfig } from '@/engine/mcp/settings';
import { PluginStore, type PluginType } from '@/engine/plugins/plugin-store';

import { getMobileSandboxManager } from '@/engine/sandbox/manager';
import { installSandboxMcpFetch } from '@/engine/sandbox/mcp-fetch';

import { pluginApprovalService } from '@/engine/plugins/approvals';
import { presentPluginPostNotification } from '@/engine/plugins/channel-post-notifications';
import { createPluginChannelPostHandler } from '@/engine/plugins/channel-post-service';
import {
  CORE_PLUGIN_IDS,
  DIAGNOSTICS_MANIFEST,
  DIAGNOSTICS_PLUGIN_ID,
  registerBuiltinImplementations,
} from '@/engine/plugins/builtins';
import { registerBundledCatalog } from '@/engine/plugins/catalog';
import { PluginEventBus } from '@/engine/plugins/events';
import { syncMcpPluginRecords, mcpPluginAllowsTool, type McpPluginSyncResult } from '@/engine/plugins/mcp-bridge';
import { NATIVE_PLUGIN_MANIFESTS } from '@/engine/plugins/native/index';
import { PluginPermissionManager } from '@/engine/plugins/permissions';
import { SqlitePluginPersistence, type PluginPersistence } from '@/engine/plugins/persistence';
import { PluginRegistry } from '@/engine/plugins/registry';
import { PluginKeyValueStorage } from '@/engine/plugins/storage';
import type {
  PluginManifest,
  PluginPermission,
  PluginPlatform as PluginPlatformName,
  PluginRuntimeStats,
  PluginSummary,
  PluginTrustLevel,
} from '@/engine/plugins/types';
import type { PluginToolHost } from '@/engine/plugins/tools';

import { APP_VERSION } from '@/shared/constants/app-version';
const LEGACY_MIGRATION_KEY = 'legacy.plugins.migrated.v1';
const DIAGNOSTICS_KEY = 'builtin.diagnostics.installed.v1';
const NATIVE_PLUGIN_KEY_PREFIX = 'native.plugin.installed.v1.';

export type PluginNavigationContribution = ReturnType<
  PluginRegistry['getNavigationEntries']
>[number];
export type PluginWidgetContribution = ReturnType<
  PluginRegistry['getWidgets']
>[number];
export type PluginSettingsContribution = ReturnType<
  PluginRegistry['getSettingsSections']
>[number];

const toolHost: PluginToolHost = {
  register(tool) {
    agentToolRegistry.register(tool);
  },
  unregister(name) {
    return agentToolRegistry.unregister(name);
  },
  has(name) {
    return agentToolRegistry.get(name) !== null;
  },
};

export type PluginPlatformSnapshot = {
  version: number;
  ready: boolean;
  error: string | null;
  summaries: PluginSummary[];
  stats: PluginRuntimeStats;
  navigation: PluginNavigationContribution[];
  widgets: PluginWidgetContribution[];
  settingsSections: PluginSettingsContribution[];
  corePluginIds: string[];
};

export type PluginPlatformOptions = {
  db: SQLiteDatabase;
  appVersion?: string;
  platform: PluginPlatformName;
  persistence?: PluginPersistence;
  requestPermissionApproval?: (input: {
    pluginId: string;
    pluginName: string;
    trustLevel: PluginTrustLevel;
    permissions: import('@/engine/plugins/types').PluginPermission[];
    reason: string;
  }) => Promise<boolean>;
  confirmSensitiveTool?: (input: {
    pluginId: string;
    pluginName: string;
    toolName: string;
  }) => Promise<boolean>;
  logger?: (message: string, detail?: unknown) => void;
};

/**
 * Composition root for the ORBIT plugin platform.
 *
 * It owns the only permission manager, event bus, registry and persistence
 * instance in the app. The five Cordis spine plugins keep running under the
 * harness; they are adopted into this registry for visibility and are never
 * mounted or executed a second time.
 */
export class PluginPlatformRuntime {
  readonly persistence: PluginPersistence;
  readonly permissions: PluginPermissionManager;
  readonly events: PluginEventBus;
  readonly registry: PluginRegistry;
  readonly storage: PluginKeyValueStorage;
  readonly appVersion: string;
  readonly platform: PluginPlatformName;

  private initializePromise: Promise<void> | null = null;
  private ready = false;
  private disposed = false;
  private batching = false;
  private error: string | null = null;
  private bootstrapMs: number | null = null;
  private snapshot: PluginPlatformSnapshot | null = null;
  private snapshotVersion = 0;
  private readonly listeners = new Set<() => void>();
  private readonly disposers: (() => void)[] = [];
  private readonly db: SQLiteDatabase;
  private readonly logger: (message: string, detail?: unknown) => void;

  constructor(options: PluginPlatformOptions) {
    this.db = options.db;
    this.platform = options.platform;
    this.appVersion = options.appVersion ?? APP_VERSION;
    this.logger =
      options.logger ??
      ((message, detail) => {
        console.warn(message, detail);
      });
    this.persistence =
      options.persistence ?? new SqlitePluginPersistence(options.db);
    this.permissions = new PluginPermissionManager(this.persistence);
    this.events = new PluginEventBus(Date.now, (error, event) => {
      this.logger(`Plugin event handler failed for ${event}.`, error);
    });
    this.storage = new PluginKeyValueStorage(this.persistence);
    this.registry = new PluginRegistry({
      appVersion: this.appVersion,
      platform: this.platform,
      persistence: this.persistence,
      permissions: this.permissions,
      events: this.events,
      toolHost,
      storage: this.storage,
      logger: this.logger,
      requestPermissionApproval:
        options.requestPermissionApproval ??
        (async (input) =>
          pluginApprovalService.requestPermissions({
            pluginId: input.pluginId,
            pluginName: input.pluginName,
            trustLevel: input.trustLevel,
            permissions: input.permissions,
            reason: input.reason,
          })),
      confirmSensitiveTool:
        options.confirmSensitiveTool ??
        (async (input) =>
          pluginApprovalService.requestTool({
            pluginId: input.pluginId,
            pluginName: input.pluginName,
            trustLevel:
              this.registry.getRecord(input.pluginId)?.trustLevel ?? 'untrusted',
            toolName: input.toolName,
            permissions: ['ai.invoke'],
            reason: `Run the "${input.toolName}" tool?`,
          })),
    });

    this.disposers.push(
      this.registry.subscribe(() => {
        this.snapshot = null;
        this.snapshotVersion += 1;

        if (!this.batching) {
          this.emitChange();
        }
      })
    );

    const handleChannelPost = createPluginChannelPostHandler({
      db: this.db,
      persistence: this.persistence,
      getPlugin: (pluginId) => {
        const record = this.registry.getRecord(pluginId);
        return record
          ? { manifest: record.manifest, trustLevel: record.trustLevel }
          : null;
      },
      hasPostPermission: (pluginId) =>
        this.permissions.has(pluginId, 'notifications.post'),
      resolveUserId: async () => {
        const token = await getStoredSessionToken();
        if (!token) return null;
        const user = await getUserForSession(this.db, token);
        return user?.id ?? null;
      },
      requestChannel: (input) =>
        pluginApprovalService.requestChannel(input),
      loadSettings: loadMonitorSettings,
      notify: presentPluginPostNotification,
    });

    this.disposers.push(
      this.events.subscribe('system', 'channel.post', (event) => {
        void handleChannelPost(event).catch((error) => {
          this.logger('Plugin channel post failed.', error);
        });
      })
    );

    this.disposers.push(
      getMobileSandboxManager().onAudit((record) => {
        void this.persistence
          .appendPermissionAudit({
            pluginId: record.pluginId || 'unknown.sandbox.plugin',
            event: 'sandbox_operation',
            permissions: record.permission
              ? [record.permission as PluginPermission]
              : [],
            source: 'system',
            detail: `Sandbox ${record.operation}: ${record.decision} (${record.reasonCode}); resource ${record.resourceHash ?? 'none'}; ${record.bytes} bytes; ${record.durationMs} ms.`,
            createdAt: record.at,
          })
          .catch((error) => {
            this.logger('Could not persist sandbox audit.', error);
          });
      })
    );

    // Install the Android MCP fetch gate before the tool gate. The installer
    // self-guards on Platform.OS, so iOS and web keep their original transport.
    installSandboxMcpFetch();

    // Install the gate before bootstrap finishes. Until MCP records are synced,
    // the registry has no matching record and every tool call is denied.
    this.installMcpToolGate();
  }

  /**
   * Re-installs the real MCP tool gate for this runtime. The provider installs
   * a fail-closed gate before the platform module loads; returning an already
   * initialized singleton (for example after Fast Refresh) must hand control
   * back to the live registry.
   */
  installMcpToolGate(): void {
    setMcpToolGate((serverId) =>
      mcpPluginAllowsTool(this.registry, this.permissions, serverId)
    );
  }

  private emitChange(): void {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener();
      } catch (error) {
        this.logger('Plugin platform listener failed.', error);
      }
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    if (this.disposed) {
      return () => undefined;
    }

    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  isDisposed(): boolean {
    return this.disposed;
  }

  /** Releases registry, event-bus and sandbox audit subscriptions. */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.disposed = true;

    for (const dispose of this.disposers.splice(0)) {
      try {
        dispose();
      } catch (error) {
        this.logger('Plugin platform subscription cleanup failed.', error);
      }
    }

    this.listeners.clear();
    this.events.clear();
    this.snapshot = null;
    pluginApprovalService.denyAll();
  }

  getSnapshot = (): PluginPlatformSnapshot => {
    if (!this.snapshot) {
      this.snapshot = {
        version: this.snapshotVersion,
        ready: this.ready,
        error: this.error,
        summaries: this.registry.getSummaries(),
        stats: this.registry.getRuntimeStats(
          this.bootstrapMs,
          this.error
        ),
        navigation: this.registry.getNavigationEntries(),
        widgets: this.registry.getWidgets(),
        settingsSections: this.registry.getSettingsSections(),
        corePluginIds: [...CORE_PLUGIN_IDS],
      };
    }

    return this.snapshot;
  };

  isReady(): boolean {
    return this.ready;
  }

  getError(): string | null {
    return this.error;
  }

  async initialize(): Promise<void> {
    this.initializePromise ??= this.bootstrap();
    return this.initializePromise;
  }

  private async bootstrap(): Promise<void> {
    const started = Date.now();
    this.batching = true;

    try {
      const [, saved] = await Promise.all([
        this.permissions.initialize(),
        this.persistence.loadPlugins(),
      ]);
      const resumable = await this.registry.restore(saved);

      registerBundledCatalog(this.registry);
      registerBuiltinImplementations(this.registry);

      await this.adoptCorePlugins();
      await this.migrateLegacyPlugins();
      await this.ensureDiagnostics();
      await this.ensureNativePlugins();

      const servers = await loadMcpServers();
      await this.syncMcpServers(servers);

      await this.resumePlugins(resumable);

      this.ready = true;
      this.bootstrapMs = Date.now() - started;
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
      this.bootstrapMs = Date.now() - started;
      this.logger('Plugin platform failed to start.', error);
      throw error;
    } finally {
      this.batching = false;
      this.snapshot = null;
      this.snapshotVersion += 1;
      this.emitChange();
    }
  }

  private async adoptCorePlugins(): Promise<void> {
    const manifests = this.registry
      .getCatalogEntries()
      .filter((entry) => CORE_PLUGIN_IDS.includes(entry.manifest.pluginId))
      .map((entry) => entry.manifest);

    if (manifests.length === 0) {
      return;
    }

    await this.persistence.transaction(async () => {
      for (const manifest of manifests) {
        try {
          await this.registry.adopt(manifest, {
            trustLevel: 'official',
            source: 'builtin',
            status: 'running',
            enabled: true,
            detail: 'Core Cordis service observed by the plugin platform.',
          });
        } catch (error) {
          this.logger(`Could not adopt core plugin ${manifest.pluginId}.`, error);
        }
      }

      return true;
    });
  }

  private async ensureDiagnostics(): Promise<void> {
    const marker = await this.persistence.getMeta(DIAGNOSTICS_KEY);

    if (marker) {
      return;
    }

    try {
      const existing = this.registry.getRecord(DIAGNOSTICS_PLUGIN_ID);

      if (!existing || existing.status === 'available') {
        if (existing?.status === 'available') {
          await this.registry.install(DIAGNOSTICS_PLUGIN_ID);
        }
      }

      const record = this.registry.getRecord(DIAGNOSTICS_PLUGIN_ID);

      if (record && ['installed', 'disabled'].includes(record.status)) {
        await this.permissions.grant(
          DIAGNOSTICS_PLUGIN_ID,
          DIAGNOSTICS_MANIFEST.permissions,
          'core',
          'Built-in plugin auto-granted its UI contribution permission.'
        );
        await this.registry.enable(DIAGNOSTICS_PLUGIN_ID);
      }

      await this.persistence.setMeta(DIAGNOSTICS_KEY, new Date().toISOString());
    } catch (error) {
      this.logger('Could not install the built-in diagnostics plugin.', error);
    }
  }

  /**
   * Installs and enables reviewed native plugins once per install. Permissions
   * are granted from the trusted built-in source; per-call approval is still
   * required for sensitive tools (browser handoff, MCP sync, sandbox runs).
   *
   * Existing installs also reconcile their persisted manifest with the
   * manifest shipped in this app build, so a bundled permission or metadata
   * fix reaches devices that already initialized the plugin.
   */
  private async ensureNativePlugins(): Promise<void> {
    const manifests = NATIVE_PLUGIN_MANIFESTS.filter((manifest) =>
      manifest.platformSupport.includes(this.platform)
    );

    if (manifests.length === 0) {
      return;
    }

    const initialization = await Promise.all(
      manifests.map(async (manifest) => ({
        manifest,
        marker: `${NATIVE_PLUGIN_KEY_PREFIX}${manifest.pluginId}`,
        initialized: Boolean(
          await this.persistence.getMeta(
            `${NATIVE_PLUGIN_KEY_PREFIX}${manifest.pluginId}`
          )
        ),
      }))
    );

    for (const { manifest, marker, initialized } of initialization) {
      try {
        let record = this.registry.getRecord(manifest.pluginId);

        if (initialized) {
          if (
            !record ||
            !['installed', 'disabled', 'error'].includes(record.status)
          ) {
            continue;
          }

          const reconciled = await this.registry.reconcileBundledManifest(
            manifest,
            {
              approveAddedPermissions: manifest.permissions,
              grantSource: 'core',
              grantDetail: `Reviewed native plugin ${manifest.pluginId} refreshed its bundled permissions.`,
            }
          );

          if (reconciled.changed && reconciled.record.status === 'error') {
            await this.registry.enable(manifest.pluginId);
          }

          continue;
        }

        if (!record || record.status === 'available') {
          if (record?.status === 'available') {
            await this.registry.install(manifest.pluginId);
          }
        }

        record = this.registry.getRecord(manifest.pluginId);

        if (record && ['installed', 'disabled', 'error'].includes(record.status)) {
          await this.registry.reconcileBundledManifest(manifest, {
            approveAddedPermissions: manifest.permissions,
            grantSource: 'core',
            grantDetail: `Reviewed native plugin ${manifest.pluginId} initialized its declared permissions.`,
          });

          const missing = this.permissions.missing(
            manifest.pluginId,
            manifest.permissions
          );

          if (missing.length > 0) {
            await this.permissions.grant(
              manifest.pluginId,
              missing,
              'core',
              `Reviewed native plugin ${manifest.pluginId} initialized its declared permissions.`
            );
          }

          const current = this.registry.getRecord(manifest.pluginId);

          if (current && current.status !== 'running') {
            await this.registry.enable(manifest.pluginId);
          }
        }

        await this.persistence.setMeta(marker, new Date().toISOString());
      } catch (error) {
        this.logger(`Could not initialize native plugin ${manifest.pluginId}.`, error);
      }
    }
  }

  private async resumePlugins(pluginIds: string[]): Promise<void> {
    if (pluginIds.length === 0) {
      return;
    }

    let order: string[];

    try {
      order = this.registry.getStartupOrder();
    } catch {
      order = [...pluginIds].sort();
    }

    await this.persistence.transaction(async () => {
      for (const pluginId of order) {
        if (!pluginIds.includes(pluginId)) {
          continue;
        }

        const record = this.registry.getRecord(pluginId);

        if (!record || !['installed', 'disabled'].includes(record.status)) {
          continue;
        }

        try {
          await this.registry.enable(pluginId);
        } catch (error) {
          this.logger(`Could not resume plugin ${pluginId}.`, error);
        }
      }

      return true;
    });
  }

  private legacyManifest(plugin: {
    id: number;
    name: string;
    type: PluginType;
    createdAt: number;
  }): PluginManifest {
    const category =
      plugin.type === 'tool'
        ? 'tool'
        : plugin.type === 'overlay'
          ? 'ui'
          : plugin.type === 'provider'
            ? 'provider'
            : 'storage';

    return {
      manifestVersion: 1,
      pluginId: `legacy.local.plugin-${plugin.id}`,
      name: plugin.name.slice(0, 120) || `Legacy plugin ${plugin.id}`,
      version: '0.0.0',
      description:
        'Imported from the legacy plugin store. Its executable code was not migrated and will never run in ORBIT 2.0.',
      author: { name: 'Legacy device plugin' },
      publisher: {
        id: 'local.legacy',
        name: 'Imported from this device',
        verified: false,
      },
      category,
      icon: 'time-outline',
      minimumOrbitVersion: '1.0.0',
      platformSupport: ['android', 'ios', 'web'],
      entryPoint: { kind: 'declarative', screen: 'plugin-home' },
      permissions: [],
      capabilities: [],
      dependencies: [],
      optionalDependencies: [],
      routes: [],
      navigationEntries: [],
      dashboardWidgets: [],
      settingsSections: [],
      settingsSchema: [],
      toolbarActions: [],
      contextActions: [],
      mcpTools: [],
      events: { emits: [], listens: [] },
      lifecycleHooks: [],
      dataSchemaVersion: 1,
      updatePolicy: 'manual',
    };
  }

  /**
   * Imports legacy `plugins` rows as disabled, untrusted records. The original
   * rows and any `overlays` rows stay untouched so an older ORBIT build can
   * still read its data; no legacy code is loaded or evaluated.
   */
  private async migrateLegacyPlugins(): Promise<void> {
    const marker = await this.persistence.getMeta(LEGACY_MIGRATION_KEY);

    if (marker) {
      return;
    }

    try {
      const legacy = await new PluginStore(this.db).listPlugins();

      for (const plugin of legacy) {
        const manifest = this.legacyManifest(plugin);

        if (this.registry.getRecord(manifest.pluginId)) {
          continue;
        }

        await this.registry.adopt(manifest, {
          trustLevel: 'untrusted',
          source: 'legacy',
          status: 'disabled',
          enabled: false,
          legacy: true,
          detail:
            'Legacy plugin record imported for audit. Executable code is not migrated.',
        });
      }

      await this.persistence.setMeta(
        LEGACY_MIGRATION_KEY,
        String(legacy.length)
      );
    } catch (error) {
      this.logger('Legacy plugin migration failed.', error);
      throw error;
    }
  }

  async syncMcpServers(
    servers?: McpServerConfig[],
    options: { refreshTools?: boolean } = {}
  ): Promise<{ plugins: McpPluginSyncResult; tools: McpSyncResult | null }> {
    const list = servers ?? (await loadMcpServers());
    const plugins = await syncMcpPluginRecords({
      registry: this.registry,
      permissions: this.permissions,
      servers: list,
    });

    let tools: McpSyncResult | null = null;

    if (options.refreshTools) {
      try {
        tools = await refreshMcpTools(list);
      } catch (error) {
        this.logger('MCP tool refresh failed after a settings change.', error);
      }
    }

    this.snapshot = null;
    this.snapshotVersion += 1;

    if (!this.batching) {
      this.emitChange();
    }

    return { plugins, tools };
  }

  isCorePlugin(pluginId: string): boolean {
    return CORE_PLUGIN_IDS.includes(pluginId);
  }

  isMcpPlugin(pluginId: string): boolean {
    return this.registry.getRecord(pluginId)?.manifest.entryPoint.kind === 'mcp';
  }
}

let platformSingleton: PluginPlatformRuntime | null = null;

export function getPluginPlatform(): PluginPlatformRuntime | null {
  return platformSingleton;
}

/**
 * Returns the process-wide platform, creating it on first call. Callers pass
 * the current SQLite handle; a different handle replaces a disposed instance
 * (this happens in development Fast Refresh).
 */
export function initializePluginPlatform(
  options: PluginPlatformOptions
): PluginPlatformRuntime {
  if (!platformSingleton || platformSingleton.isDisposed()) {
    platformSingleton = new PluginPlatformRuntime(options);
    return platformSingleton;
  }

  platformSingleton.installMcpToolGate();
  return platformSingleton;
}

export function disposePluginPlatform(): void {
  const current = platformSingleton;
  platformSingleton = null;
  current?.dispose();
  setMcpToolGate(null);
}

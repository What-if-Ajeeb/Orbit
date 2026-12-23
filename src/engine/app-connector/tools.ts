import { createAgentAction, getAgentAction } from '@/engine/agent-actions/service';
import { stableJson } from '@/engine/agent-runtime/hash';
import { toolFail, toolOk, type AgentTool } from '@/engine/ai/tool-registry';
import type { JsonSchema } from '@/engine/ai/types';

import { recordAppAudit } from './audit';
import { matchApps } from './matching';
import { getRegisteredApp, listRegisteredApps } from './registry';
import { buildAppConnectorPorts, refreshInstalledApps } from './service';
import { executeRoutedAction, routeAppAction } from './router';
import {
  APP_ACTIONS,
  isAppActionKind,
  type AppActionInput,
  type IntentSpec,
  type RoutePlan,
} from './types';

function newAppActionId(): string {
  const random =
    typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);

  return `action_${Date.now()}_${random}`;
}

const resolveParameters: JsonSchema = {
  type: 'object',
  properties: {
    query: { type: 'string', minLength: 1, maxLength: 120 },
    limit: { type: 'integer', minimum: 1, maximum: 10 },
  },
  required: ['query'],
  additionalProperties: false,
};

const actionParameters: JsonSchema = {
  type: 'object',
  properties: {
    targetAppQuery: { type: 'string', maxLength: 120 },
    packageName: { type: 'string', maxLength: 255 },
    action: { type: 'string', enum: [...APP_ACTIONS] },
    recipient: { type: 'string', maxLength: 320 },
    subject: { type: 'string', maxLength: 300 },
    body: { type: 'string', maxLength: 8_000 },
    url: { type: 'string', maxLength: 4_096 },
    extras: {
      type: 'object',
      additionalProperties: true,
      description: 'Optional primitive extras forwarded to the intent.',
    },
    requiresConfirmation: { type: 'boolean' },
  },
  required: ['action'],
  additionalProperties: false,
};

const executeParameters: JsonSchema = {
  type: 'object',
  properties: {
    actionId: { type: 'string', maxLength: 160 },
    packageName: { type: 'string', maxLength: 255 },
    appName: { type: 'string', maxLength: 120 },
    action: { type: 'string', enum: [...APP_ACTIONS] },
    recipient: { type: 'string', maxLength: 320 },
    body: { type: 'string', maxLength: 8_000 },
    intentSpec: { type: 'object' },
    requiresConfirmation: { type: 'boolean' },
  },
  required: ['actionId', 'packageName', 'action', 'intentSpec'],
  additionalProperties: false,
};

/** Read-only app lookup. Never enables an app or grants an action. */
export const APP_RESOLVE_TOOL: AgentTool = {
  definition: {
    name: 'app_resolve',
    description:
      'Find a connected app on this phone by name, nickname or package. Returns matching apps and the actions each one supports. This only reads the local app registry.',
    parameters: resolveParameters,
  },
  meta: { source: 'builtin', permissions: ['app.registry.read'] },
  async execute(context, args) {
    const query = typeof args.query === 'string' ? args.query.trim() : '';

    if (!query) {
      return { content: toolFail('Type an app name to look for.'), trace: '' };
    }

    const apps = (await listRegisteredApps(context.db, context.userId)).filter(
      (app) => app.enabled && app.available
    );
    const matches = matchApps(query, apps);
    const limit =
      typeof args.limit === 'number' && Number.isFinite(args.limit)
        ? Math.max(1, Math.min(10, Math.floor(args.limit)))
        : 5;

    return {
      content: toolOk({
        needsDisambiguation: matches.needsDisambiguation,
        matches: matches.candidates.slice(0, limit).map((match) => ({
          packageName: match.app.packageName,
          appName: match.app.appName,
          aliases: match.app.aliases,
          actions: match.app.actions,
          grantedActions: match.app.grantedActions,
          score: Number(match.score.toFixed(2)),
          matchedOn: match.matchedOn,
        })),
        note:
          matches.candidates.length === 0
            ? 'No connected app matches. Ask the user to connect it in Connect your apps.'
            : undefined,
      }),
      trace: `App search: ${query}`,
    };
  },
};

/**
 * Prepares an approval card for a hand-off to another app. It never fires an
 * intent: the card must be approved first, then app_action_execute runs it.
 */
export const APP_ACTION_TOOL: AgentTool = {
  definition: {
    name: 'app_action',
    description:
      'Prepare an approval card to open another app with a message, email, call, link or note. Nothing is sent or opened until the user approves the exact card. Use app_resolve first when the app name is unclear.',
    parameters: actionParameters,
  },
  meta: { source: 'builtin', permissions: ['app.action.prepare'] },
  async execute(context, args) {
    const input: AppActionInput = {
      targetAppQuery:
        typeof args.targetAppQuery === 'string' ? args.targetAppQuery.trim() : undefined,
      packageName: typeof args.packageName === 'string' ? args.packageName.trim() : undefined,
      action: isAppActionKind(args.action) ? args.action : 'launch',
      recipient: typeof args.recipient === 'string' ? args.recipient : undefined,
      subject: typeof args.subject === 'string' ? args.subject : undefined,
      body: typeof args.body === 'string' ? args.body : undefined,
      url: typeof args.url === 'string' ? args.url : undefined,
      extras:
        args.extras && typeof args.extras === 'object' && !Array.isArray(args.extras)
          ? (args.extras as Record<string, string | number | boolean>)
          : undefined,
      requiresConfirmation:
        typeof args.requiresConfirmation === 'boolean' ? args.requiresConfirmation : undefined,
    };

    if (!input.targetAppQuery && !input.packageName) {
      return {
        content: toolFail('Choose an app by name or package first.'),
        trace: '',
      };
    }

    const apps = await listRegisteredApps(context.db, context.userId);
    const ports = await buildAppConnectorPorts(context.db, context.userId);
    const routed = await routeAppAction(ports, apps, input);

    if (!routed.ok) {
      await recordAppAudit(context.db, {
        userId: context.userId,
        conversationId: context.conversationId ?? null,
        agentId: context.agent?.id ?? null,
        packageName: input.packageName ?? null,
        action: input.action,
        recipient: input.recipient ?? null,
        status: 'blocked',
        detail: `${routed.code}: ${routed.message}`,
      });

      const candidates = routed.candidates
        ?.map((candidate) => candidate.app.appName)
        .join(', ');
      return {
        content: toolFail(
          candidates ? `${routed.message} (${candidates})` : routed.message
        ),
        trace: '',
      };
    }

    const plan = routed.plan;
    const actionId = newAppActionId();

    try {
      const record = await createAgentAction(context.db, {
        id: actionId,
        userId: context.userId,
        conversationId: context.conversationId,
        agent: context.agent ?? {
          id: 'orbit-workspace',
          name: 'ORBIT workspace',
          role: 'master',
          description: 'Local workspace agent',
          icon: 'sparkles-outline',
        },
        kind: 'app',
        payload: {
          actionId,
          packageName: plan.app.packageName,
          appName: plan.app.appName,
          action: plan.action,
          ...(plan.prefill.recipient ? { recipient: plan.prefill.recipient } : {}),
          ...(plan.prefill.subject ? { subject: plan.prefill.subject } : {}),
          ...(plan.prefill.body ? { body: plan.prefill.body } : {}),
          ...(plan.prefill.url ? { url: plan.prefill.url } : {}),
          intentSpec: plan.candidate.spec,
          resolution: plan.resolution,
          userSteps: plan.userSteps,
          requiresConfirmation: plan.requiresConfirmation,
        },
      });

      await recordAppAudit(context.db, {
        userId: context.userId,
        conversationId: context.conversationId ?? null,
        agentId: context.agent?.id ?? null,
        actionId: record.id,
        packageName: plan.app.packageName,
        appName: plan.app.appName,
        action: plan.action,
        recipient: plan.prefill.recipient ?? null,
        status: 'proposed',
        detail: `Prepared for ${plan.resolution.label}.`,
        intentJson: JSON.stringify(plan.candidate.spec),
      });

      return {
        content: toolOk({
          actionId: record.id,
          status: record.status,
          title: record.title,
          app: plan.app.appName,
          action: plan.action,
          requiresConfirmation: plan.requiresConfirmation,
          note: 'Approval card prepared. Nothing was sent or opened. The user must confirm it.',
        }),
        trace: `App action card ready · ${record.id}`,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The app action card failed.';

      await recordAppAudit(context.db, {
        userId: context.userId,
        conversationId: context.conversationId ?? null,
        agentId: context.agent?.id ?? null,
        packageName: plan.app.packageName,
        appName: plan.app.appName,
        action: plan.action,
        recipient: plan.prefill.recipient ?? null,
        status: 'failed',
        detail: message,
        intentJson: JSON.stringify(plan.candidate.spec),
      });

      return { content: toolFail(message), trace: '' };
    }
  },
};

/**
 * Internal follow-up. It refuses unless a matching approval card is in the
 * executing state, so it cannot be used as a shortcut around the card.
 */
export const APP_ACTION_EXECUTE_TOOL: AgentTool = {
  definition: {
    name: 'app_action_execute',
    description:
      'Internal follow-up for an approved app action card. Never call this directly; app_action prepares the card and the user approves it.',
    parameters: executeParameters,
  },
  meta: { source: 'builtin', permissions: ['app.action.execute'] },
  async execute(context, args) {
    const actionId = typeof args.actionId === 'string' ? args.actionId.trim() : '';
    const packageName = typeof args.packageName === 'string' ? args.packageName.trim() : '';
    const intentSpec =
      args.intentSpec && typeof args.intentSpec === 'object' && !Array.isArray(args.intentSpec)
        ? (args.intentSpec as IntentSpec)
        : null;

    if (!actionId || !packageName || !intentSpec || !isAppActionKind(args.action)) {
      return { content: toolFail('The approved app action is incomplete.'), trace: '' };
    }

    const record = await getAgentAction(context.db, actionId);

    if (!record || record.userId !== context.userId) {
      return { content: toolFail('This app action is not available.'), trace: '' };
    }

    if (record.status !== 'executing' || record.toolName !== 'app_action_execute') {
      return {
        content: toolFail('This app action has no active approval. Confirm the card first.'),
        trace: '',
      };
    }

    if (stableJson(record.toolArgs.intentSpec) !== stableJson(intentSpec)) {
      return {
        content: toolFail('The intent changed after approval. Confirm the exact card again.'),
        trace: '',
      };
    }

    const app = await getRegisteredApp(context.db, context.userId, packageName);

    if (!app || !app.enabled || !app.available) {
      return { content: toolFail('This app is no longer connected.'), trace: '' };
    }

    if (
      (args.action === 'send_message' ||
        args.action === 'compose_email' ||
        args.action === 'call' ||
        args.action === 'create_note' ||
        args.action === 'share') &&
      !app.grantedActions.includes(args.action)
    ) {
      return {
        content: toolFail(`You have not allowed ${app.appName} to do that.`),
        trace: '',
      };
    }

    const ports = await buildAppConnectorPorts(context.db, context.userId);
    const plan: RoutePlan = {
      app: { packageName: app.packageName, appName: app.appName, iconUri: app.iconUri },
      action: args.action,
      requiresConfirmation: args.requiresConfirmation !== false,
      external: args.action !== 'launch',
      candidate: {
        id: 'approved-card',
        label: 'Approved app action',
        spec: intentSpec,
        userSteps: [],
        canSetRecipient: true,
      },
      resolution: {
        packageName,
        activityName: '',
        label: app.appName,
      },
      prefill: {
        ...(typeof args.recipient === 'string' ? { recipient: args.recipient } : {}),
        ...(typeof args.body === 'string' ? { body: args.body } : {}),
      },
      userSteps: [],
    };
    const result = await executeRoutedAction(ports, plan, { confirmed: true });

    await recordAppAudit(context.db, {
      userId: context.userId,
      conversationId: context.conversationId ?? null,
      agentId: context.agent?.id ?? null,
      actionId,
      packageName,
      appName: app.appName,
      action: args.action,
      recipient: typeof args.recipient === 'string' ? args.recipient : null,
      status: result.ok ? 'executed' : 'failed',
      detail: result.ok ? `Opened ${result.resolution.label}.` : result.message,
      intentJson: JSON.stringify(intentSpec),
    });

    return result.ok
      ? {
          content: toolOk({
            opened: true,
            app: app.appName,
            activity: result.resolution.label,
            note: 'The app is open. Finish the action there.',
          }),
          trace: `Opened ${app.appName}`,
        }
      : { content: toolFail(result.message), trace: '' };
  },
};

export const APP_CONNECTOR_TOOLS = [APP_RESOLVE_TOOL, APP_ACTION_TOOL, APP_ACTION_EXECUTE_TOOL];

/** Kept for the Refresh action in the UI. */
export { refreshInstalledApps };

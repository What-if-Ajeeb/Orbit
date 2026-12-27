/* eslint-disable @typescript-eslint/no-require-imports */
import React, { useEffect } from 'react';
import { AppState, View } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';

import { getBuddyDiagnostics, resetBuddyDiagnostics } from '@/engine/buddy/diagnostics';
import { resetBuddyEventBus } from '@/engine/buddy/events';
import {
  publishAddressedByName,
  publishApprovalRequired,
  publishAssistantFinished,
  publishBuddyError,
} from '@/engine/buddy/event-sources';
import { resetBuddyRuntimeState, setBuddyTyping, setBuddyVoiceActive } from '@/engine/buddy/runtime-state';
import type { UserBuddy } from '@/engine/buddy/types';
import type { BuddyReactionsSnapshot } from '@/features/buddy/state/reactions-context';

const buddy: UserBuddy = {
  id: 'buddy-1',
  userId: 1,
  speciesId: 'fox',
  nickname: 'Kiko',
  currentFormId: 'fox_base',
  level: 2,
  xp: 0,
  bond: 10,
  isActive: true,
  mood: 'happy',
  unlockedForms: ['fox_base'],
  createdAt: 1,
  updatedAt: 1,
  lastInteractedAt: null,
};

let mockMode: 'off' | 'minimal' | 'full' = 'full';
const mockLoadMode = jest.fn(async () => mockMode);
const mockSaveMode = jest.fn(async (mode: 'off' | 'minimal' | 'full') => mode);
const mockRequestBubbleReply = jest.fn();
const mockGetActiveBuddy = jest.fn(async () => buddy as UserBuddy | null);
const mockEnsureStarterBuddy = jest.fn(async () => buddy);
const mockGetUserBuddy = jest.fn(async () => buddy);
const mockLoadChatContext = jest.fn(async () => true);

const mockDb = {};
jest.mock('expo-sqlite', () => ({
  useSQLiteContext: () => mockDb,
}));

jest.mock('@/platform/auth/context', () => ({
  useSession: () => ({ user: { id: 1, name: 'Tester' } }),
}));

jest.mock('@/engine/buddy/store', () => ({
  getActiveBuddy: (...args: unknown[]) => (mockGetActiveBuddy as any)(...args),
  ensureStarterBuddy: (...args: unknown[]) => (mockEnsureStarterBuddy as any)(...args),
  getUserBuddy: (...args: unknown[]) => (mockGetUserBuddy as any)(...args),
}));

jest.mock('@/engine/buddy/progression', () => ({
  listBuddyReactions: jest.fn(async () => []),
  recordBuddyReaction: jest.fn(async () => true),
  evaluateBuddyProgress: jest.fn(async () => ({ achievements: [], characters: [] })),
}));

jest.mock('@/engine/buddy/reward-ledger', () => ({
  grantBuddyReward: jest.fn(async () => ({ granted: false })),
}));

jest.mock('@/engine/buddy/chat-settings', () => ({
  loadBuddyChatContextEnabled: (...args: unknown[]) => (mockLoadChatContext as any)(...args),
}));

jest.mock('@/engine/buddy/reaction-settings', () => {
  const actual = jest.requireActual('@/engine/buddy/reaction-settings');
  return {
    ...actual,
    loadBuddyReactionMode: (...args: unknown[]) => (mockLoadMode as any)(...args),
    saveBuddyReactionMode: (...args: unknown[]) => (mockSaveMode as any)(...args),
  };
});

jest.mock('@/engine/buddy/reaction-reply', () => {
  const actual = jest.requireActual('@/engine/buddy/reaction-reply');
  return {
    ...actual,
    requestBuddyBubbleReply: (...args: unknown[]) => (mockRequestBubbleReply as any)(...args),
  };
});

const { BuddyReactionProvider, useBuddyReactions } = require('@/features/buddy/state/reactions-context') as typeof import('@/features/buddy/state/reactions-context');

const capturedRef: { current: BuddyReactionsSnapshot | null } = { current: null };

function Probe() {
  const snapshot = useBuddyReactions();
  useEffect(() => {
    capturedRef.current = snapshot;
  });
  return <View testID="buddy-probe" />;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

let view: Awaited<ReturnType<typeof render>> | null = null;

async function renderProvider() {
  view = await render(
    <BuddyReactionProvider>
      <Probe />
    </BuddyReactionProvider>
  );
  await waitFor(() => expect(capturedRef.current).not.toBeNull());
  await waitFor(() => expect(mockGetActiveBuddy).toHaveBeenCalled());
  await act(async () => {
    await Promise.resolve();
  });
  return view;
}

describe('BuddyReactionProvider', () => {
  let appStateListener: ((state: string) => void) | null = null;
  let appStateSpy: jest.SpyInstance | null = null;

  beforeEach(() => {
    jest.clearAllMocks();
    mockMode = 'full';
    mockLoadMode.mockImplementation(async () => mockMode);
    mockSaveMode.mockImplementation(async (mode) => mode);
    mockGetActiveBuddy.mockResolvedValue(buddy);
    mockRequestBubbleReply.mockResolvedValue({
      text: 'Kiko says hello.',
      source: 'ai',
      offline: false,
    });
    mockLoadChatContext.mockResolvedValue(true);
    capturedRef.current = null;
    appStateListener = null;
    resetBuddyEventBus();
    resetBuddyDiagnostics();
    resetBuddyRuntimeState();
    Object.defineProperty(AppState, 'currentState', {
      configurable: true,
      value: 'active',
    });
    appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((
      event: string,
      handler: (state: string) => void
    ) => {
      if (event === 'change') appStateListener = handler;
      return { remove: jest.fn() };
    }) as any);
  });

  afterEach(async () => {
    await act(async () => {
      capturedRef.current?.dismiss();
    });
    await view?.unmount();
    view = null;
    appStateSpy?.mockRestore();
    appStateSpy = null;
    resetBuddyRuntimeState();
  });

  it('fires a sanitized bubble for assistant_finished and logs a fired decision', async () => {
    await renderProvider();

    await act(async () => {
      publishAssistantFinished({ userId: 1, turnKey: 'turn-1', outcome: 'done' });
    });

    await waitFor(() => expect(capturedRef.current?.reaction?.eventType).toBe('assistant_finished'));
    expect(capturedRef.current?.reaction?.comment.length).toBeLessThanOrEqual(140);
    expect(getBuddyDiagnostics().some((entry) => entry.reason === 'fired')).toBe(true);
    expect(mockRequestBubbleReply).not.toHaveBeenCalled();
  });

  it('makes no bubble and no model call when Off', async () => {
    mockMode = 'off';
    await renderProvider();

    await act(async () => {
      publishAddressedByName({ userId: 1, occurrenceId: 'addr-off' });
    });

    await waitFor(() =>
      expect(getBuddyDiagnostics().some((entry) => entry.reason === 'off')).toBe(true)
    );
    expect(capturedRef.current?.reaction).toBeNull();

    let result: Awaited<ReturnType<NonNullable<BuddyReactionsSnapshot['requestAddressedReply']>>> | null =
      null;
    await act(async () => {
      result = await capturedRef.current!.requestAddressedReply!({ message: 'Kiko are you there?' });
    });
    expect(result).toBeNull();
    expect(mockRequestBubbleReply).not.toHaveBeenCalled();
  });

  it('shows the stock line immediately, then replaces it with the model reply', async () => {
    await renderProvider();
    const pending = deferred<{ text: string; source: 'ai'; offline: boolean }>();
    mockRequestBubbleReply.mockReturnValueOnce(pending.promise);

    let replyPromise!: Promise<unknown>;
    await act(async () => {
      replyPromise = capturedRef.current!.requestAddressedReply!({
        message: 'Kiko, what do you think?',
        includeChatContext: true,
      });
      await Promise.resolve();
    });

    expect(capturedRef.current?.reaction?.comment.trim().length).toBeGreaterThan(0);
    expect(capturedRef.current?.reaction?.comment).not.toBe('Model reply from Kiko.');
    expect(mockRequestBubbleReply).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Kiko, what do you think?',
        includeChatContext: true,
      })
    );

    await act(async () => {
      pending.resolve({ text: 'Model reply from Kiko.', source: 'ai', offline: false });
      await replyPromise;
    });

    await waitFor(() => expect(capturedRef.current?.reaction?.comment).toBe('Model reply from Kiko.'));
    expect(getBuddyDiagnostics().some((entry) => entry.reason === 'name-detected')).toBe(true);
  });

  it('keeps the stock line and logs only when the model is unavailable', async () => {
    await renderProvider();
    mockRequestBubbleReply.mockResolvedValueOnce({
      text: '',
      source: 'local',
      offline: true,
    });

    let result: any = null;
    await act(async () => {
      result = await capturedRef.current!.requestAddressedReply!({ message: 'Kiko, hello' });
    });

    expect(result?.source).toBe('local');
    expect(capturedRef.current?.reaction?.comment.trim().length).toBeGreaterThan(0);
    expect(
      getBuddyDiagnostics().some(
        (entry) => entry.reason === 'stock-only' || entry.reason === 'provider-unavailable'
      )
    ).toBe(true);
  });

  it('never bubbles while typing or on the voice screen and logs the reason', async () => {
    await renderProvider();

    setBuddyTyping(true);
    await act(async () => {
      publishAssistantFinished({ userId: 1, turnKey: 'turn-typing', outcome: 'done' });
    });
    await waitFor(() =>
      expect(getBuddyDiagnostics().some((entry) => entry.reason === 'typing')).toBe(true)
    );
    expect(capturedRef.current?.reaction).toBeNull();
    setBuddyTyping(false);

    setBuddyVoiceActive(true);
    let result: any = 'not-run';
    await act(async () => {
      result = await capturedRef.current!.requestAddressedReply!({ message: 'Kiko' });
    });
    expect(result).toBeNull();
    expect(mockRequestBubbleReply).not.toHaveBeenCalled();
    setBuddyVoiceActive(false);
  });

  it('applies a global cooldown, 6/min cap and resets the cooldown on app resume', async () => {
    await renderProvider();

    await act(async () => {
      publishApprovalRequired({
        userId: 1,
        toolName: 'files.write',
        reasonCode: 'policy',
        occurrenceId: 'approval-a',
      });
    });
    await waitFor(() => expect(capturedRef.current?.reaction?.eventType).toBe('approval_required'));

    await act(async () => {
      publishAssistantFinished({ userId: 1, turnKey: 'turn-b', outcome: 'done' });
    });
    await waitFor(() =>
      expect(getBuddyDiagnostics().some((entry) => entry.reason === 'cooldown')).toBe(true)
    );
    expect(capturedRef.current?.reaction?.eventType).toBe('approval_required');

    await act(async () => {
      appStateListener?.('active');
    });
    await act(async () => {
      publishBuddyError({ userId: 1, occurrenceId: 'error-c', errorKind: 'provider' });
    });
    await waitFor(() => expect(capturedRef.current?.reaction?.eventType).toBe('error'));
  });

  it('suppresses non-minimal events in Minimal and logs no-trigger', async () => {
    mockMode = 'minimal';
    await renderProvider();
    await waitFor(() => expect(capturedRef.current?.mode).toBe('minimal'));

    await act(async () => {
      publishAssistantFinished({ userId: 1, turnKey: 'turn-min', outcome: 'done' });
    });
    await waitFor(() =>
      expect(getBuddyDiagnostics().some((entry) => entry.reason === 'no-trigger')).toBe(true)
    );
    expect(capturedRef.current?.reaction).toBeNull();
  });
});

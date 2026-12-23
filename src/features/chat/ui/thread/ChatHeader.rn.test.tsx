/* eslint-disable @typescript-eslint/no-require-imports */
import { act, render } from '@testing-library/react-native';

import { useThrottledValue } from '@/shared/hooks/useThrottledValue';

import { EMPTY_ACTIVITY } from '../topbar/activitySelector';
import { ChatHeader } from './ChatHeader';

let mockBarRenders = 0;

jest.mock('@/features/chat/ui/topbar/ChatTopBar', () => {
  const ReactModule = require('react');
  const { View } = require('react-native');

  return {
    ChatTopBar: ({ model }: { model: { title: string } }) => {
      mockBarRenders += 1;
      return ReactModule.createElement(View, {
        testID: 'chat-top-bar',
        accessibilityLabel: model.title,
      });
    },
  };
});

const noop = () => undefined;

const PROPS = {
  activeTitle: 'Launch plan',
  activity: EMPTY_ACTIVITY,
  agentName: 'Research Agent',
  aiLabel: 'Ollama · local',
  bindingName: null,
  channel: null,
  detail: null,
  friendlyStep: null,
  onLeftPress: noop,
  onMore: noop,
  onPress: noop,
  status: 'idle' as const,
  unreadElsewhere: false,
};

describe('ChatHeader', () => {
  beforeEach(() => {
    mockBarRenders = 0;
  });

  it('does not repaint when the thread rerenders with the same selection', async () => {
    const view = await render(<ChatHeader {...PROPS} />);

    expect(mockBarRenders).toBe(1);

    for (let tick = 0; tick < 30; tick += 1) {
      await act(async () => {
        view.rerender(<ChatHeader {...PROPS} />);
      });
    }

    expect(mockBarRenders).toBe(1);
  });

  it('repaints once when selected activity or the step changes', async () => {
    const view = await render(<ChatHeader {...PROPS} />);

    await act(async () => {
      view.rerender(
        <ChatHeader
          {...PROPS}
          activity={{
            needsInputElsewhere: true,
            runningElsewhere: false,
            perChannel: {},
          }}
        />
      );
    });
    expect(mockBarRenders).toBe(2);

    await act(async () => {
      view.rerender(<ChatHeader {...PROPS} friendlyStep="Drafting the email" />);
    });
    expect(mockBarRenders).toBe(3);
  });

  it('throttles the friendly step to at most one repaint per 1.5 s', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(0);

    function StreamingHeader({ step }: { step: string }) {
      const friendlyStep = useThrottledStep(step);
      return <ChatHeader {...PROPS} friendlyStep={friendlyStep} status="working" />;
    }

    try {
      const view = await render(<StreamingHeader step="step-0" />);
      expect(mockBarRenders).toBe(1);

      for (let tick = 1; tick <= 30; tick += 1) {
        await act(async () => {
          view.rerender(<StreamingHeader step={`step-${tick}`} />);
          jest.advanceTimersByTime(100);
        });
      }

      // 3 s of stream: initial paint, an immediate first step, then at most
      // one repaint per 1.5 s window.
      expect(mockBarRenders).toBeLessThanOrEqual(4);
    } finally {
      jest.useRealTimers();
    }
  });
});

function useThrottledStep(step: string): string {
  return useThrottledValue(step, 1500);
}

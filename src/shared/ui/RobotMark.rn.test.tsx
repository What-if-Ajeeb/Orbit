import React from 'react';
import { render } from '@testing-library/react-native';

import { RobotMark } from './RobotMark';

jest.mock('@/shared/hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
}));

describe('RobotMark', () => {
  it('renders the body, ears, feet and the three dot color layers', async () => {
    const view = await render(<RobotMark size={44} active />);

    const hidden = { includeHiddenElements: true } as const;

    expect(view.getByTestId('robot-mark', hidden)).toBeTruthy();
    for (const id of [
      'robot-body',
      'robot-ear-left',
      'robot-ear-right',
      'robot-foot-left',
      'robot-foot-right',
      'robot-dot-coral',
      'robot-dot-amber',
      'robot-dot-rose',
    ]) {
      expect(view.getByTestId(id, hidden)).toBeTruthy();
    }

    expect(view.getByTestId('robot-dot-coral', hidden).props.tintColor).toBe('#D97757');
    expect(view.getByTestId('robot-dot-amber', hidden).props.tintColor).toBe('#E8B04A');
    expect(view.getByTestId('robot-dot-rose', hidden).props.tintColor).toBe('#F0707F');
  });
});

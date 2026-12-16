import React from 'react';
import { View } from 'react-native';
import { render } from '@testing-library/react-native';

import { MessageBlock } from './MessageBlock';

jest.mock('@/shared/theme/context', () => ({
  useStyles: (factory: (theme: { colors: Record<string, string> }) => unknown) =>
    factory({ colors: {} }),
}));

describe('MessageBlock', () => {
  it('renders the fixed slot order', async () => {
    const view = await render(
      <MessageBlock
        leading={<View testID="slot-leading" />}
        context={<View testID="slot-context" />}
        body={<View testID="slot-body" />}
        cards={<View testID="slot-cards" />}
        work={<View testID="slot-work" />}
        actions={<View testID="slot-actions" />}
        followUps={<View testID="slot-followups" />}
      />
    );

    expect(view.getAllByTestId(/^slot-/).map((node) => node.props.testID)).toEqual([
      'slot-leading',
      'slot-context',
      'slot-body',
      'slot-cards',
      'slot-work',
      'slot-actions',
      'slot-followups',
    ]);
  });
});

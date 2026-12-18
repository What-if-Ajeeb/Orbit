import React from 'react';
import { render } from '@testing-library/react-native';

import { AppText } from './AppText';

describe('AppText', () => {
  it('renders without a ThemeProvider', async () => {
    const view = await render(<AppText>Provider-free text</AppText>);

    expect(view.getByText('Provider-free text')).toBeTruthy();
  });
});

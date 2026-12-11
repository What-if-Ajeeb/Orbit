/* eslint-disable @typescript-eslint/no-require-imports */
import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';

import {
  ApprovalPromptCard,
  ApprovalPromptEmpty,
} from '@/features/chat/ui/actions/ApprovalPromptCard';

jest.setTimeout(30_000);

jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactModule = require('react');
  const Icon = () => ReactModule.createElement(require('react-native').View, null, null);

  return {
    __esModule: true,
    default: Object.assign(Icon, { glyphMap: new Proxy({}, { get: () => true }) }),
  };
});

jest.mock('@/shared/theme/context', () => {
  const colors = {
    surface: '#111',
    surfaceAlt: '#222',
    border: '#333',
    text: '#fff',
    textMuted: '#aaa',
    textFaint: '#777',
    accent: '#f80',
    accentSoft: '#420',
    danger: '#f00',
    dangerSoft: '#400',
    success: '#0f0',
    successSoft: '#040',
    warning: '#fa0',
    warningSoft: '#440',
    inverse: '#fff',
    onInverse: '#000',
  };

  return {
    useAppTheme: () => ({ colors }),
    useStyles: (factory: (theme: { colors: typeof colors }) => unknown) => factory({ colors }),
  };
});

const CHOICES = [
  { id: 'documents', label: 'Documents' },
  { id: 'downloads', label: 'Downloads' },
];

function askUser(overrides: Partial<React.ComponentProps<typeof ApprovalPromptCard>> = {}) {
  return (
    <ApprovalPromptCard
      kind="ask_user"
      title="Which folder?"
      message="Where should I put the export?"
      effect="Orbit will save the export in the folder you pick."
      primaryLabel="Answer"
      choices={CHOICES}
      selectedChoiceId={null}
      onSelectChoice={jest.fn()}
      onPrimary={jest.fn()}
      onNotNow={jest.fn()}
      {...overrides}
    />
  );
}

describe('ApprovalPromptCard', () => {
  it('asks a question with choices and keeps the named action disabled until one is picked', async () => {
    const onSelectChoice = jest.fn();
    const view = await render(askUser({ onSelectChoice }));

    expect(view.getByText('Which folder?')).toBeTruthy();
    expect(view.getByText('Where should I put the export?')).toBeTruthy();
    expect(view.getByText('Orbit will save the export in the folder you pick.')).toBeTruthy();
    expect(view.getByText('Read-only')).toBeTruthy();
    expect(view.getByLabelText('Answer').props.accessibilityState.disabled).toBe(true);

    fireEvent.press(view.getByLabelText('Documents'));
    expect(onSelectChoice).toHaveBeenCalledWith('documents');
  });

  it('calls the named action once a choice is selected', async () => {
    const onPrimary = jest.fn();
    const view = await render(
      askUser({ selectedChoiceId: 'documents', onPrimary })
    );

    const answer = view.getByLabelText('Answer');
    expect(answer.props.accessibilityState.disabled).toBe(false);

    fireEvent.press(answer);
    expect(onPrimary).toHaveBeenCalledTimes(1);
  });

  it('shows a busy state and blocks both actions', async () => {
    const view = await render(askUser({ state: 'busy', selectedChoiceId: 'documents' }));

    expect(view.getByLabelText('Answer').props.accessibilityState).toMatchObject({
      busy: true,
      disabled: true,
    });
    expect(view.getByLabelText('Not now').props.accessibilityState.disabled).toBe(true);
  });

  it('shows success with Undo', async () => {
    const onUndo = jest.fn();
    const view = await render(
      askUser({
        state: 'success',
        successMessage: 'Answer sent.',
        onUndo,
      })
    );

    expect(view.getByText('Answer sent.')).toBeTruthy();
    expect(view.queryByLabelText('Answer')).toBeNull();

    fireEvent.press(view.getByLabelText('Undo'));
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it('shows an error with Retry', async () => {
    const onRetry = jest.fn();
    const view = await render(
      askUser({
        state: 'error',
        selectedChoiceId: 'documents',
        errorMessage: 'The answer could not be sent.',
        onRetry,
      })
    );

    expect(view.getByText('The answer could not be sent.')).toBeTruthy();
    expect(view.getByLabelText('Not now')).toBeTruthy();

    fireEvent.press(view.getByLabelText('Retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('holds an outbound message with a named action and the exact effect', async () => {
    const onPrimary = jest.fn();
    const view = await render(
      <ApprovalPromptCard
        kind="outbound_hold"
        title="Hold this reply?"
        message="Thanks for the details - I have attached the invoice."
        effect="Keeps this reply on this device for 60 seconds. Nothing is sent."
        primaryLabel="Hold message"
        onPrimary={onPrimary}
        onNotNow={jest.fn()}
      />
    );

    expect(view.getByText('Hold this reply?')).toBeTruthy();
    expect(
      view.getByText('Keeps this reply on this device for 60 seconds. Nothing is sent.')
    ).toBeTruthy();
    expect(view.getByText('Asks first')).toBeTruthy();

    fireEvent.press(view.getByLabelText('Hold message'));
    expect(onPrimary).toHaveBeenCalledTimes(1);
  });

  it('has a calm empty state when nothing is pending', async () => {
    const view = await render(<ApprovalPromptEmpty />);

    expect(view.getByText('Nothing needs you')).toBeTruthy();
    expect(view.getByText(/waits here/)).toBeTruthy();
  });
});

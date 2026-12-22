/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import { OnboardingFlow } from '@/features/onboarding/ui/OnboardingFlow';

// Rendering the full flow is heavier than the average component test.
jest.setTimeout(30_000);

let mockParams: { replay?: string } = {};
const mockReplace = jest.fn();
const mockBack = jest.fn();
const mockCanGoBack = jest.fn(() => true);
const mockComplete = jest.fn(async () => undefined);

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  useRouter: () => ({
    back: mockBack,
    canGoBack: mockCanGoBack,
    replace: mockReplace,
  }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('@/shared/theme/context', () => {
  const { lightColors, lightGlass, lightGlassShadow } = require('@/shared/theme/theme');
  const theme = {
    colors: lightColors,
    glass: lightGlass,
    glassShadow: lightGlassShadow,
    isLight: true,
    mode: 'light',
    resolvedMode: 'light',
    setMode: jest.fn(),
    toggleMode: jest.fn(),
  };

  return {
    useAppTheme: () => theme,
    useStyles: (factory: (value: typeof theme) => unknown) => factory(theme),
  };
});

jest.mock('@/platform/auth/context', () => ({
  useSession: () => ({ user: null, isLoading: false }),
}));

jest.mock('@/features/onboarding/state/context', () => ({
  useOnboarding: () => ({ completed: false, isLoading: false, complete: mockComplete }),
}));

jest.mock('@/shared/hooks/useReducedMotion', () => ({
  useReducedMotion: () => true,
}));

jest.mock('@/shared/ui/Brand', () => {
  const { View } = require('react-native');
  return { Brand: () => <View testID="brand-mark" /> };
});

jest.mock('react-native-svg', () => {
  const { View } = require('react-native');
  const MockSvg = ({ children }: { children?: React.ReactNode }) => <View>{children}</View>;

  return {
    __esModule: true,
    default: MockSvg,
    Circle: MockSvg,
    Defs: MockSvg,
    Ellipse: MockSvg,
    Line: MockSvg,
    LinearGradient: MockSvg,
    Stop: MockSvg,
    Svg: MockSvg,
  };
});

jest.mock('lucide-react-native', () => {
  const { View } = require('react-native');
  const Icon = () => <View />;

  return {
    Bell: Icon,
    Briefcase: Icon,
    CalendarDays: Icon,
    CheckCircle2: Icon,
    ChevronLeft: Icon,
    FileText: Icon,
    Flag: Icon,
    KeyRound: Icon,
    ListChecks: Icon,
    Lock: Icon,
    MessageSquare: Icon,
    Search: Icon,
    Send: Icon,
    Share2: Icon,
    ShieldCheck: Icon,
    SlidersHorizontal: Icon,
    Sparkles: Icon,
    Target: Icon,
    Wrench: Icon,
    X: Icon,
  };
});

function renderFlow() {
  return render(<OnboardingFlow />);
}

beforeEach(() => {
  mockParams = {};
  mockReplace.mockClear();
  mockBack.mockClear();
  mockCanGoBack.mockReturnValue(true);
  mockComplete.mockClear();
});

describe('OnboardingFlow', () => {
  it('starts on the welcome page and moves through the three pages', async () => {
    const view = await renderFlow();
    await act(async () => {});

    expect(
      view.getByText('Your AI partner for the things you actually need to do')
    ).toBeTruthy();
    expect(view.getByRole('button', { name: 'Get started' })).toBeTruthy();
    expect(view.queryByText('Back')).toBeNull();
    expect(view.getByLabelText('Onboarding progress').props.accessibilityValue).toEqual({
      min: 1,
      max: 3,
      now: 1,
    });

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Get started' }));
    });

    expect(view.getByText('What ORBIT can do')).toBeTruthy();
    expect(view.getByText('Back')).toBeTruthy();
    expect(view.getByText('Tools')).toBeTruthy();
    expect(view.getByText('Skills')).toBeTruthy();
    expect(view.getByText('Agents')).toBeTruthy();
    expect(view.getByLabelText('Onboarding progress').props.accessibilityValue).toEqual({
      min: 1,
      max: 3,
      now: 2,
    });

    await act(async () => {
      fireEvent.press(view.getByLabelText('Go back'));
    });

    expect(
      view.getByText('Your AI partner for the things you actually need to do')
    ).toBeTruthy();
    expect(view.queryByText('Back')).toBeNull();
  });

  it('skips straight to the last page from the middle of the flow', async () => {
    const view = await renderFlow();
    await act(async () => {});

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Get started' }));
    });

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Skip to the last step' }));
    });

    expect(view.getByText('You stay in control')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Create account' })).toBeTruthy();
    expect(view.queryByText('Skip')).toBeNull();
  });

  it('completes on the last page and sends a signed-out user to account creation', async () => {
    const view = await renderFlow();
    await act(async () => {});

    for (const label of ['Get started', 'Continue']) {
      await act(async () => {
        fireEvent.press(view.getByRole('button', { name: label }));
      });
    }

    expect(view.getByText('You stay in control')).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Create account' }));
    });

    await waitFor(() => expect(mockComplete).toHaveBeenCalledTimes(1));
    expect(mockReplace).toHaveBeenCalledWith('/sign-up');
  });

  it('offers the sign-in path for an existing account', async () => {
    const view = await renderFlow();
    await act(async () => {});

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'I already have an account' }));
    });

    await waitFor(() => expect(mockComplete).toHaveBeenCalledTimes(1));
    expect(mockReplace).toHaveBeenCalledWith('/sign-in');
  });

  it('returns to settings instead of changing destination in replay mode', async () => {
    mockParams = { replay: '1' };
    const view = await renderFlow();
    await act(async () => {});

    expect(view.queryByRole('button', { name: 'I already have an account' })).toBeNull();

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Get started' }));
    });
    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Continue' }));
    });

    expect(view.getByRole('button', { name: 'Done' })).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Done' }));
    });

    await waitFor(() => expect(mockComplete).toHaveBeenCalledTimes(1));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import { OnboardingFlow } from '@/features/onboarding/ui/OnboardingFlow';

// Rendering the full six-page flow is heavier than the average component test,
// and the first case pays the cold-start cost in the full suite.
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
  it('starts on page one and moves through the six pages', async () => {
    const view = await renderFlow();
    await act(async () => {});

    expect(view.getByText('Your AI partner for everyday work')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Get Started' })).toBeTruthy();
    expect(view.queryByText('Back')).toBeNull();

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Get Started' }));
    });

    expect(view.getByText('Understand what matters')).toBeTruthy();
    expect(view.getByText('Back')).toBeTruthy();
    expect(view.getByLabelText('Onboarding progress').props.accessibilityValue).toEqual({
      min: 1,
      max: 6,
      now: 2,
    });

    await act(async () => {
      fireEvent.press(view.getByLabelText('Go back'));
    });

    expect(view.getByText('Your AI partner for everyday work')).toBeTruthy();
    expect(view.queryByText('Back')).toBeNull();
  });

  it('shows the five-step action plan and local environment note', async () => {
    const view = await renderFlow();
    await act(async () => {});

    for (let index = 0; index < 3; index += 1) {
      await act(async () => {
        fireEvent.press(
          view.getByRole('button', {
            name: index === 0 ? 'Get Started' : 'Next',
          })
        );
      });
    }

    expect(view.getByText('Turn ideas into action')).toBeTruthy();
    expect(view.getByText('Provide an instruction')).toBeTruthy();
    expect(view.getByText('Plan the work')).toBeTruthy();
    expect(view.getByText('Gather information')).toBeTruthy();
    expect(view.getByText('Prepare the result')).toBeTruthy();
    expect(view.getByText('Review the outcome')).toBeTruthy();
    expect(
      view.getByText(
        'ORBIT operates in a local-based environment, allowing delegated tasks to continue in the background.'
      )
    ).toBeTruthy();
  });

  it('completes on page six and sends a signed-out user to account creation', async () => {
    const view = await renderFlow();
    await act(async () => {});

    for (let index = 0; index < 5; index += 1) {
      await act(async () => {
        fireEvent.press(
          view.getByRole('button', {
            name: index === 0 ? 'Get Started' : 'Next',
          })
        );
      });
    }

    expect(view.getByText("All set! Let's go")).toBeTruthy();
    expect(view.getByRole('button', { name: 'Enter ORBIT' })).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Enter ORBIT' }));
    });

    await waitFor(() => expect(mockComplete).toHaveBeenCalledTimes(1));
    expect(mockReplace).toHaveBeenCalledWith('/sign-up');
  });

  it('returns to settings instead of changing destination in replay mode', async () => {
    mockParams = { replay: '1' };
    const view = await renderFlow();
    await act(async () => {});

    for (let index = 0; index < 5; index += 1) {
      await act(async () => {
        fireEvent.press(
          view.getByRole('button', {
            name: index === 0 ? 'Get Started' : 'Next',
          })
        );
      });
    }

    expect(view.getByRole('button', { name: 'Done' })).toBeTruthy();

    await act(async () => {
      fireEvent.press(view.getByRole('button', { name: 'Done' }));
    });

    await waitFor(() => expect(mockComplete).toHaveBeenCalledTimes(1));
    expect(mockBack).toHaveBeenCalledTimes(1);
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

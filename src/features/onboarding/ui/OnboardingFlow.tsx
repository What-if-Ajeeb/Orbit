import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { Animated, BackHandler, Easing } from 'react-native';

import { useSession } from '@/platform/auth/context';
import { useOnboarding } from '@/features/onboarding/state/context';
import { useReducedMotion } from '@/shared/hooks/useReducedMotion';
import { ONBOARDING_STEP_COUNT } from '@/features/onboarding/state/onboarding';

import { OnboardingContainer } from '@/features/onboarding/ui/OnboardingContainer';
import {
  CapabilitiesPage,
  ControlPage,
  WelcomePage,
  type OnboardingPageProps,
} from '@/features/onboarding/ui/OnboardingPages';

const PAGES: ((props: OnboardingPageProps) => ReactElement)[] = [
  WelcomePage,
  CapabilitiesPage,
  ControlPage,
];

/**
 * Three-page first-run story: what ORBIT is, what it can do, and how approvals
 * work. Permissions are never requested here; they appear only when a task
 * actually needs them. The route is also reachable from Settings with
 * `?replay=1`; in replay mode the final action returns instead of changing the
 * authenticated destination.
 */
export function OnboardingFlow() {
  const router = useRouter();
  const { replay } = useLocalSearchParams<{ replay?: string }>();
  const { user } = useSession();
  const { complete } = useOnboarding();
  const reducedMotion = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const navigatingRef = useRef(false);
  const [transition] = useState(() => new Animated.Value(1));
  const isReplay = replay === '1' || replay === 'true';
  const Page = PAGES[index] ?? WelcomePage;
  const isLastPage = index === PAGES.length - 1;

  const exitReplay = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace(user ? '/settings' : '/sign-in');
  }, [router, user]);

  const goBack = useCallback(() => {
    if (busyRef.current || navigatingRef.current) {
      return;
    }

    if (index > 0) {
      navigatingRef.current = true;
      setDirection(-1);
      setIndex((current) => Math.max(0, current - 1));
      return;
    }

    if (isReplay) {
      exitReplay();
    }
  }, [exitReplay, index, isReplay]);

  const skipToEnd = useCallback(() => {
    if (busyRef.current || navigatingRef.current || isLastPage) {
      return;
    }

    navigatingRef.current = true;
    setDirection(1);
    setIndex(PAGES.length - 1);
  }, [isLastPage]);

  const finishTo = useCallback(
    (destination: Href) => {
      if (busyRef.current) {
        return;
      }

      busyRef.current = true;
      setBusy(true);

      void (async () => {
        try {
          await complete();

          if (isReplay) {
            exitReplay();
            return;
          }

          router.replace(destination);
        } catch (error) {
          console.warn('Could not finish onboarding.', error);
          busyRef.current = false;
          setBusy(false);
        }
      })();
    },
    [complete, exitReplay, isReplay, router]
  );

  const goNext = useCallback(() => {
    if (busyRef.current || navigatingRef.current) {
      return;
    }

    if (!isLastPage) {
      navigatingRef.current = true;
      setDirection(1);
      setIndex((current) => Math.min(PAGES.length - 1, current + 1));
      return;
    }

    finishTo(user ? '/' : '/sign-up');
  }, [finishTo, isLastPage, user]);

  useEffect(() => {
    if (reducedMotion) {
      transition.setValue(1);
      navigatingRef.current = false;
      return;
    }

    transition.setValue(0);
    const animation = Animated.timing(transition, {
      duration: 260,
      easing: Easing.out(Easing.cubic),
      toValue: 1,
      useNativeDriver: true,
    });

    animation.start(({ finished }) => {
      if (finished) {
        navigatingRef.current = false;
      }
    });

    return () => {
      animation.stop();
      navigatingRef.current = false;
    };
  }, [index, reducedMotion, transition]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (busyRef.current || navigatingRef.current) {
        return true;
      }

      if (index > 0) {
        goBack();
        return true;
      }

      if (isReplay) {
        exitReplay();
        return true;
      }

      return false;
    });

    return () => subscription.remove();
  }, [exitReplay, goBack, index, isReplay]);

  const translateX = transition.interpolate({
    inputRange: [0, 1],
    outputRange: [direction * 18, 0],
  });
  const primaryLabel = isReplay && isLastPage
    ? 'Done'
    : index === 0
      ? 'Get started'
      : index === PAGES.length - 1
        ? user
          ? 'Open ORBIT'
          : 'Create account'
        : 'Continue';

  return (
    <OnboardingContainer
      busy={busy}
      onBack={goBack}
      onClose={exitReplay}
      onPrimary={goNext}
      onSkip={!isReplay && !isLastPage ? skipToEnd : undefined}
      primaryLabel={primaryLabel}
      replay={isReplay}
      showBack={index > 0}
      step={index + 1}
      total={ONBOARDING_STEP_COUNT}
    >
      <Animated.View
        style={{
          opacity: transition,
          transform: [{ translateX }],
        }}
      >
        <Page
          onSignIn={() => finishTo('/sign-in')}
          showSignIn={!isReplay && !user}
        />
      </Animated.View>
    </OnboardingContainer>
  );
}

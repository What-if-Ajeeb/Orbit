import { OnboardingPage } from './OnboardingPage';
import { OrbitGlow, OrbitHero } from './OrbitIllustration';
import {
  ActionPlanPreview,
  ControlPreview,
  InsightCards,
  ProactivePreview,
} from './OnboardingPreviews';

export function WelcomePage() {
  return (
    <OnboardingPage
      centered
      description="Plan, do, and stay ahead with a proactive AI that understands your goals."
      eyebrow="Welcome to ORBIT"
      title="Your AI partner for everyday work"
      visual={<OrbitHero />}
    />
  );
}

export function UnderstandPage() {
  return (
    <OnboardingPage
      description="ORBIT learns your work, preferences and priorities to give the right help at the right time."
      eyebrow="Understand"
      title="Understand what matters"
      visual={<InsightCards />}
      wide
    />
  );
}

export function ProactivePage() {
  return (
    <OnboardingPage
      description="ORBIT keeps an eye on your tasks, schedule and connected apps, and reaches out when it needs you."
      eyebrow="Proactive"
      title="Get proactive help 24/7"
      visual={<ProactivePreview />}
      wide
    />
  );
}

export function ActionPage() {
  return (
    <OnboardingPage
      description="From simple to multi-step work, ORBIT can plan, use the right tools and get things done for you."
      eyebrow="Action"
      title="Turn ideas into action"
      visual={<ActionPlanPreview />}
      wide
    />
  );
}

export function ControlPage() {
  return (
    <OnboardingPage
      description="You're always in charge. Review, approve and manage what ORBIT does for you."
      eyebrow="Control"
      title="Your work, your control"
      visual={<ControlPreview />}
      wide
    />
  );
}

export function ReadyPage() {
  return (
    <OnboardingPage
      centered
      description="Your workspace is ready. Start a task, ask a question, or explore what ORBIT can do for you."
      eyebrow="Ready"
      title="All set! Let's go"
      visual={<OrbitGlow />}
    />
  );
}

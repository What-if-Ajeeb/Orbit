import { Redirect } from 'expo-router';

/** Buddy reaction mode now toggles with #buddy-mute / #buddy-minimal / #buddy-full. */
export default function BuddyReactionsSettingsRedirect() {
  return <Redirect href="/chat" />;
}

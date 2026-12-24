import { Redirect } from 'expo-router';

/** Legacy Buddy deep links now open the chat area where Buddy mode lives. */
export default function BuddyLegacyRedirect() {
  return <Redirect href="/chat" />;
}

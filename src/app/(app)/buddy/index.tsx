import { Redirect } from 'expo-router';

/** Legacy Buddy route: Buddy now lives inside the chat area. */
export default function BuddyRedirect() {
  return <Redirect href="/chat" />;
}

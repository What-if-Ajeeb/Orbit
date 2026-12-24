import { Redirect } from 'expo-router';

/** Buddy chat context now toggles with #buddy-context inside the chat area. */
export default function BuddyChatSettingsRedirect() {
  return <Redirect href="/chat" />;
}

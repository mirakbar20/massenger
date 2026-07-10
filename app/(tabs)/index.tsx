// ============================================================
// Tabs Index — Redirect to chats tab by default
// ============================================================

import { Redirect } from 'expo-router';

export default function TabsIndex() {
  return <Redirect href="/(tabs)/chats" />;
}

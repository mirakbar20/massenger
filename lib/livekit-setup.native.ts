// ============================================================
// LiveKit native setup (iOS/Android)
// ------------------------------------------------------------
// registerGlobals() installs the WebRTC globals that livekit-client needs on
// React Native. It MUST run before any `new Room()` / connect() call, so this
// module is imported for its side effect from app/_layout.tsx at startup.
// ============================================================

import { registerGlobals, AudioSession } from '@livekit/react-native';

registerGlobals();

export async function startAudioSession() {
  try {
    await AudioSession.startAudioSession();
  } catch (e) {
    if (__DEV__) console.warn('[LiveKit] startAudioSession failed:', e);
  }
}

export async function stopAudioSession() {
  try {
    await AudioSession.stopAudioSession();
  } catch (e) {
    if (__DEV__) console.warn('[LiveKit] stopAudioSession failed:', e);
  }
}

const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Allow .mjs sources (some deps ship ESM)
config.resolver.sourceExts = [
  'mjs',
  ...config.resolver.sourceExts,
];

// NOTE: the previous config force-resolved `livekit-client` to a local stub
// (__mocks__/livekit-client.js), which disabled real calls on every platform.
// Real WebRTC now comes from @livekit/react-native + @livekit/react-native-webrtc
// (see lib/livekit-setup.native.ts -> registerGlobals()), so the stub is gone
// and the real livekit-client is bundled everywhere.

module.exports = config;

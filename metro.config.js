const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// Добавляем .mjs в расширения
config.resolver.sourceExts = [
  'mjs',
  ...config.resolver.sourceExts,
];

// Форсируем UMD бандл для livekit-client
// Metro пытается взять .esm.mjs из поля "exports", но он не компилирован
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    moduleName === 'livekit-client' ||
    moduleName.startsWith('livekit-client/')
  ) {
    return {
      filePath: path.resolve(
        __dirname,
        '__mocks__/livekit-client.js'
      ),
      type: 'sourceFile',
    };
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;

const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// Добавляем .mjs в расширения
config.resolver.sourceExts = [
  'mjs',
  ...config.resolver.sourceExts,
];

module.exports = config;

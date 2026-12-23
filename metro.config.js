const { getDefaultConfig } = require('expo/metro-config');

// The "@/..." alias needs nothing here: Expo's Metro reads "paths" from tsconfig.json.
/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

module.exports = config;

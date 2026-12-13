const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Required so Drizzle's generated migrations can import .sql files.
config.resolver.sourceExts.push('sql');

module.exports = config;

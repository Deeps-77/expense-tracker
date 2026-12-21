const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Required so Drizzle's generated migrations can import .sql files.
config.resolver.sourceExts.push('sql');

// @ungap/structured-clone (pulled in by unpdf's bundled PDF.js) crashes when
// PDF.js passes `null` options to structuredClone. Alias it to a local shim
// that handles null/undefined options safely.
const structuredCloneShim = path.resolve(
  __dirname,
  'src/lib/shims/ungap-structured-clone.js',
);
const upstreamResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    moduleName === '@ungap/structured-clone' ||
    moduleName.startsWith('@ungap/structured-clone/')
  ) {
    return { filePath: structuredCloneShim, type: 'sourceFile' };
  }
  if (upstreamResolveRequest) {
    return upstreamResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;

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
// Text-only PDF import never decodes embedded images, so skip bundling
// unpdf's OpenJPEG/JBIG2 image decoders.
const unpdfImageDecoderShim = path.resolve(
  __dirname,
  'src/lib/shims/unpdf-image-decoder.js',
);
const unpdfDecoderImport =
  /^\.\/pdfjs-(?:openjpeg|jbig2)(?:_nowasm_fallback)?\.mjs$/;
const upstreamResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    moduleName === '@ungap/structured-clone' ||
    moduleName.startsWith('@ungap/structured-clone/')
  ) {
    return { filePath: structuredCloneShim, type: 'sourceFile' };
  }
  if (
    unpdfDecoderImport.test(moduleName) &&
    /[\\/]unpdf[\\/]dist[\\/]pdfjs-decoders\.mjs$/.test(
      context.originModulePath ?? '',
    )
  ) {
    return { filePath: unpdfImageDecoderShim, type: 'sourceFile' };
  }
  if (upstreamResolveRequest) {
    return upstreamResolveRequest(context, moduleName, platform);
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;

/** @type {import('@babel/core').ConfigFunction} */
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    // Lets Drizzle's generated `migrations.js` inline imported .sql files.
    plugins: [['inline-import', { extensions: ['.sql'] }]],
  };
};

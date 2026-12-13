module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    // Lets Metro bundle Drizzle migrations and the offline privacy policies as strings.
    plugins: [['inline-import', { extensions: ['.sql', '.md'] }]],
  };
};

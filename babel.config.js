// babel-preset-expo adds the react-native-worklets plugin by itself when the package is
// installed. Don't list it here as well: running it twice breaks worklets.
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
  };
};

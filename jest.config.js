const preset = require('jest-expo/jest-preset');

const TRANSFORM = '\\.[jt]sx?$';
const [babelJest, babelOptions] = preset.transform[TRANSFORM];

module.exports = {
  preset: 'jest-expo',
  globalSetup: '<rootDir>/jest/globalSetup.js',
  setupFiles: ['<rootDir>/jest/setup.js'],
  // The app is built with the React Compiler (`experiments.reactCompiler` in app.json), which
  // caches what a component or hook computes. jest-expo leaves it off, so tests would run code
  // that behaves differently from the app: a value the compiler keeps stale would look fine here.
  transform: {
    [TRANSFORM]: [babelJest, { ...babelOptions, caller: { ...babelOptions.caller, supportsReactCompiler: true } }],
  },
};

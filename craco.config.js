const path = require('path');
const fs = require('fs');

module.exports = {
  webpack: {
    configure: (webpackConfig) => {
      const webpack = require('webpack');
      webpackConfig.resolve.fallback = {
        ...(webpackConfig.resolve.fallback || {}),
        buffer: require.resolve('buffer/'),
        stream: false,
        crypto: false,
      };
      const uint8 = path.resolve(
        __dirname,
        'node_modules/bitcoinjs-lib/node_modules/uint8array-tools/src/mjs/browser.js',
      );
      if (fs.existsSync(uint8)) {
        webpackConfig.resolve.alias = {
          ...(webpackConfig.resolve.alias || {}),
          'uint8array-tools': uint8,
        };
      }
      webpackConfig.plugins.push(
        new webpack.ProvidePlugin({
          Buffer: ['buffer', 'Buffer'],
          process: 'process/browser.js',
        }),
      );
      const smLoader = webpackConfig.module.rules.find(
        (r) => r.enforce === 'pre' && r.use && r.use.some && r.use.some((u) => u.loader && u.loader.includes('source-map-loader')),
      );
      if (smLoader) smLoader.exclude = [/node_modules\/@noble/];
      return webpackConfig;
    },
  },
  // bitcoinjs-lib's CJS build requires valibot's ESM file. Jest leaves
  // node_modules untransformed unless the package is named here.
  jest: {
    configure: (jestConfig) => {
      jestConfig.transformIgnorePatterns = [
        '[/\\\\]node_modules[/\\\\](?!.*(bitcoinjs-lib|valibot|uint8array-tools)[/\\\\]).+\\.(js|jsx|mjs|cjs|ts|tsx)$',
        '^.+\\.module\\.(css|sass|scss)$',
      ];
      // The Cloudflare Worker tree is Node/Workers source, not CRA app code.
      jestConfig.testPathIgnorePatterns = [
        ...(jestConfig.testPathIgnorePatterns || []),
        '<rootDir>/cloudflare/',
      ];
      jestConfig.modulePathIgnorePatterns = [
        ...(jestConfig.modulePathIgnorePatterns || []),
        '<rootDir>/cloudflare/',
      ];
      jestConfig.watchPathIgnorePatterns = [
        ...(jestConfig.watchPathIgnorePatterns || []),
        '<rootDir>/cloudflare/',
      ];
      return jestConfig;
    },
  },
};

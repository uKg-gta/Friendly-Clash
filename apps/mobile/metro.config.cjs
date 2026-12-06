/* eslint-disable @typescript-eslint/no-require-imports, no-undef */
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const workspaceRoot = path.resolve(__dirname, '../..');
const config = getDefaultConfig(__dirname);
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules'), path.resolve(workspaceRoot, 'node_modules')];
const baseResolver = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'ws') {
    // Colyseus' default ESM export targets Node and imports Node streams.
    // Resolve the package's browser condition so React Native uses its
    // built-in global WebSocket implementation instead.
    return context.resolveRequest(
      {
        ...context,
        unstable_conditionNames: ['browser'],
      },
      moduleName,
      platform,
    );
  }

  return baseResolver
    ? baseResolver(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;

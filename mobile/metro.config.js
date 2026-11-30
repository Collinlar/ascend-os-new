const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");
const { withNativeWind } = require("nativewind/metro");

const projectRoot = __dirname;
const repoRoot = path.resolve(projectRoot, "..");
const sharedLib = path.join(repoRoot, "lib");
const mobileModules = path.join(projectRoot, "node_modules");

const config = getDefaultConfig(projectRoot);

// The shared business logic lives in the repo's lib/ and is imported in
// place (lib/money.ts, lib/ids.ts, lib/pos/...). Metro must watch it.
config.watchFolders = [sharedLib];

config.resolver.nodeModulesPaths = [mobileModules];

// A bare import ("react", "ulid") from a file in ../lib must come from
// mobile/node_modules only. Walking up from lib/ would find the web app's
// node_modules and its React 18, and two copies of React break hooks.
//
// Hierarchical lookup is switched off for those requests only. Packages
// inside mobile/node_modules keep it, because many of them ship their own
// nested copies (semver, picomatch) that a global switch-off cannot find.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const fromShared =
    context.originModulePath.startsWith(sharedLib + path.sep) &&
    !moduleName.startsWith(".") &&
    !path.isAbsolute(moduleName);

  if (fromShared) {
    return context.resolveRequest(
      {
        ...context,
        originModulePath: path.join(projectRoot, "package.json"),
        nodeModulesPaths: [mobileModules],
        disableHierarchicalLookup: true,
      },
      moduleName,
      platform,
    );
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = withNativeWind(config, { input: "./src/global.css" });

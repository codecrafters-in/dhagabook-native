// Monorepo: let Metro see packages/* and the hoisted root node_modules.
const { getDefaultConfig } = require("expo/metro-config");
const path = require("path");
// An installed app cannot reach localhost, so a cloud build without the API address must stop here.
if (process.env.EAS_BUILD && !process.env.EXPO_PUBLIC_API_URL) throw new Error("Set EXPO_PUBLIC_API_URL for this build: the app would look for its API on localhost.");
const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");
const config = getDefaultConfig(projectRoot);
config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, "node_modules"), path.resolve(workspaceRoot, "node_modules")];
module.exports = config;

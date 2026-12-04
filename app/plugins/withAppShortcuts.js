// QA-I10: App Shortcuts must be declared in the app target. Copies the QuickHeart intents + shared code and the
// AppShortcutsProvider into ios/<app>/QuickHeartShortcuts/ and adds them to the app target's sources.
const { withXcodeProject, IOSConfig } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const FILES = [
  ['targets/quick-heart/Shared.swift', 'Shared.swift'],
  ['targets/quick-heart/Intents.swift', 'Intents.swift'],
  ['plugins/app-shortcuts/AppShortcuts.swift', 'AppShortcuts.swift'],
];

module.exports = function withAppShortcuts(config) {
  return withXcodeProject(config, (cfg) => {
    const root = cfg.modRequest.projectRoot;
    const project = cfg.modResults;
    const appName = cfg.modRequest.projectName;
    const destDir = path.join(cfg.modRequest.platformProjectRoot, appName, 'QuickHeartShortcuts');
    fs.mkdirSync(destDir, { recursive: true });
    for (const [src, name] of FILES) {
      fs.copyFileSync(path.join(root, src), path.join(destDir, name));
      const rel = `${appName}/QuickHeartShortcuts/${name}`;
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
        filepath: rel,
        groupName: `${appName}/QuickHeartShortcuts`,
        project,
      });
    }
    return cfg;
  });
};

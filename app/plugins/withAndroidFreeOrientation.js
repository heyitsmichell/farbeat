// Local config plugin (QA R15-11): drop the portrait lock on Android only. Google Play's Tier 3 foldable rule (April 2027)
// fails when a fixed orientation letterboxes the app in small split-screen windows. iOS keeps `orientation: 'portrait'`.
// Also adds `density` to MainActivity configChanges so folding (density can change) does not recreate the activity.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withAndroidFreeOrientation(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    const main = app?.activity?.find((a) => a.$['android:name'] === '.MainActivity');
    if (main) {
      delete main.$['android:screenOrientation'];
      const changes = (main.$['android:configChanges'] || '').split('|').filter(Boolean);
      if (!changes.includes('density')) changes.push('density');
      main.$['android:configChanges'] = changes.join('|');
    }
    return cfg;
  });
};

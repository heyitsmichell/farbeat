// Local config plugin (QA-P2-191): saving a video needs the storage permission only on Android 9 and older. Libraries ask for
// it up to Android 12, so the app's own line replaces theirs. Newer phones never see it.
const { withAndroidManifest } = require('expo/config-plugins');

const NAME = 'android.permission.WRITE_EXTERNAL_STORAGE';
module.exports = function withOldAndroidSave(config) {
  return withAndroidManifest(config, (c) => {
    const m = c.modResults.manifest;
    m.$['xmlns:tools'] = 'http://schemas.android.com/tools';
    m['uses-permission'] = [
      ...(m['uses-permission'] ?? []).filter((p) => p.$['android:name'] !== NAME),
      { $: { 'android:name': NAME, 'android:maxSdkVersion': '28', 'tools:replace': 'android:maxSdkVersion' } },
    ];
    return c;
  });
};

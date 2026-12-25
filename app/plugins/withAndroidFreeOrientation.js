// Local config plugin (QA R15-11): drop the portrait lock on Android only. Google Play's Tier 3 foldable rule (April 2027)
// fails when a fixed orientation letterboxes the app in small split-screen windows. iOS keeps `orientation: 'portrait'`.
// Also adds `density` to MainActivity configChanges so folding (density can change) does not recreate the activity.
// R15-20: phones stay portrait at runtime instead: MainActivity locks portrait only for a full-screen app on a tall phone
// display (display smallest width < 600 dp via maximumWindowMetrics, aspect >= 1.6, not in multi-window, no hinge).
const { withAndroidManifest, withMainActivity } = require('expo/config-plugins');

const MARK = '// R15-20 phone portrait';

const METHODS = `
  ${MARK}: a full-screen app on a tall phone display stays portrait. Foldables and tablets (smallest width >= 600 dp),
  // near-square or landscape cover screens (flip phones, aspect < 1.6) and split-screen windows all rotate freely,
  // so the app is never letterboxed there (Play large-screen / foldable quality rules). A device with a hinge never
  // asks for portrait: on large screens Android 16 ignores the request, so releasing it can be lost (QA-P2-238).
  // Foldables and flips therefore follow the phone's own auto-rotate setting.
  private fun applyPhonePortrait(inSplit: Boolean = isInMultiWindowMode) {
    var w: Float; var h: Float
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) {
      val b = windowManager.maximumWindowMetrics.bounds
      w = b.width() / resources.displayMetrics.density; h = b.height() / resources.displayMetrics.density
    } else { w = resources.configuration.screenWidthDp.toFloat(); h = resources.configuration.screenHeightDp.toFloat() }
    val sw = minOf(w, h); val aspect = maxOf(w, h) / maxOf(sw, 1f)
    val phone = sw < 600f && aspect >= 1.6f && !inSplit &&
      !packageManager.hasSystemFeature("android.hardware.sensor.hinge_angle")
    val want = if (phone) android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT else android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
    if (requestedOrientation != want) requestedOrientation = want
  }

  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    super.onConfigurationChanged(newConfig)
    applyPhonePortrait()
  }

  override fun onMultiWindowModeChanged(isInMultiWindowMode: Boolean, newConfig: android.content.res.Configuration) {
    super.onMultiWindowModeChanged(isInMultiWindowMode, newConfig)
    applyPhonePortrait(isInMultiWindowMode)
  }
`;

function withPhonePortrait(config) {
  return withMainActivity(config, (cfg) => {
    let src = cfg.modResults.contents;
    if (cfg.modResults.language !== 'kt' || src.includes(MARK)) return cfg;
    const onCreate = /super\.onCreate\((null|savedInstanceState)\)\n/;
    if (!onCreate.test(src)) throw new Error('withAndroidFreeOrientation: super.onCreate not found in MainActivity.kt');
    src = src.replace(onCreate, (m) => `${m}    applyPhonePortrait() ${MARK}\n`);
    const end = src.lastIndexOf('}');
    src = src.slice(0, end) + METHODS + src.slice(end);
    cfg.modResults.contents = src;
    return cfg;
  });
}

module.exports = function withAndroidFreeOrientation(config) {
  config = withAndroidManifest(config, (cfg) => {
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
  return withPhonePortrait(config);
};

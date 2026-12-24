// A widget or notification link that arrives while Android is restarting a closed app reaches onNewIntent before
// React Native is ready, and RN drops it: the app then opens on Today or on an older link's page.
// Keeping the newest intent on the activity lets Linking.getInitialURL() read it once the app is up.
const { withMainActivity } = require('expo/config-plugins');

const MARK = '// newest link';
const METHOD = `
  override fun onNewIntent(intent: android.content.Intent) {
    setIntent(intent) ${MARK}
    super.onNewIntent(intent)
  }
`;

function addNewestLink(src) {
  if (src.includes(MARK)) return src;
  if (/fun onNewIntent\(/.test(src)) throw new Error('withNewestLink: MainActivity.kt already overrides onNewIntent');
  const end = src.lastIndexOf('}');
  if (end < 0) throw new Error('withNewestLink: MainActivity.kt has no class body');
  return src.slice(0, end) + METHOD + src.slice(end);
}

module.exports = function withNewestLink(config) {
  return withMainActivity(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') throw new Error('withNewestLink: MainActivity is not Kotlin');
    cfg.modResults.contents = addNewestLink(cfg.modResults.contents);
    return cfg;
  });
};
module.exports.addNewestLink = addNewestLink;

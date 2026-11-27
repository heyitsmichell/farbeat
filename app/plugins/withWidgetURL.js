// ADR-004 (PROPOSED, unvalidated on device): per-target widget deep links.
//
// NOTE: the installed @expo/ui (swift-ui/modifiers) already exports `widgetURL(url)`, so the JS
// layer in src/widgets/CoupleWidget.tsx uses it directly. This plugin is the fallback for the case
// where that modifier is not honoured by the generated widget target: it patches the generated
// Swift widget entry view to add `.widgetURL(URL(string: "farbeat://home"))`.
//
// No-op safe: if the target directory/files are not found (prebuild layout differs, Android only,
// plugin version drift), it logs a TODO and returns the config untouched. It never throws.
const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const DEFAULT_URL = 'farbeat://home';

function findSwiftFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) findSwiftFiles(p, out);
    else if (e.name.endsWith('.swift')) out.push(p);
  }
  return out;
}

function patchSwift(file, url) {
  const src = fs.readFileSync(file, 'utf8');
  if (src.includes('.widgetURL(') || !/containerBackground\(/.test(src)) return false;
  // Heuristic: append .widgetURL after the first containerBackground(...) { ... } call.
  const patched = src.replace(/(\.containerBackground\([^)]*\)\s*\{[^}]*\})/, `$1\n      .widgetURL(URL(string: "${url}"))`);
  if (patched === src) return false;
  fs.writeFileSync(file, patched);
  return true;
}

module.exports = function withWidgetURL(config, props = {}) {
  const url = props.url || DEFAULT_URL;
  return withDangerousMod(config, [
    'ios',
    (cfg) => {
      try {
        const iosDir = cfg.modRequest.platformProjectRoot;
        const candidates = fs
          .existsSync(iosDir)
          ? fs.readdirSync(iosDir, { withFileTypes: true }).filter((d) => d.isDirectory() && /widget/i.test(d.name))
          : [];
        let patched = 0;
        for (const d of candidates) {
          for (const f of findSwiftFiles(path.join(iosDir, d.name))) if (patchSwift(f, url)) patched++;
        }
        if (!patched) {
          console.warn('[withWidgetURL] TODO(ADR-004): no widget Swift target patched (not found or already has widgetURL). Falling back to JS widgetURL modifier / app-root tap.');
        }
      } catch (e) {
        console.warn('[withWidgetURL] TODO(ADR-004): skipped due to', e && e.message);
      }
      return cfg;
    },
  ]);
};

// Ships brand fonts + sky art inside the expo-widgets extension (ExpoWidgetsTarget).
// expo-widgets has no resources option, so after everything else ran (withFinalizedMod = pbxproj is on disk) we:
//  - copy the .ttf files from targets/quick-heart/fonts into ios/ExpoWidgetsTarget/Fonts and add them to its Resources phase
//  - generate ios/ExpoWidgetsTarget/WidgetAssets.xcassets from assets/delight/sky/*.png (imageset names = file stems, e.g. "sky-day-clear")
//  - add UIAppFonts to the target's Info.plist
//  - copy targets/quick-heart/PrivacyInfo.xcprivacy into the extension
// Idempotent; never throws (logs a warning instead). Android is untouched.
const { withFinalizedMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const TARGET = 'ExpoWidgetsTarget';
// Sky art is drawn as gradients today (containerBackground takes no image); flip on when final art and an image layer land.
const SHIP_SKY_ART = false;

function sync(projectRoot, platformRoot) {
  const targetDir = path.join(platformRoot, TARGET);
  if (!fs.existsSync(targetDir)) return console.warn(`[withWidgetResources] ${TARGET} dir missing, skipping`);
  const fontsSrc = path.join(projectRoot, 'targets', 'quick-heart', 'fonts');
  const skySrc = path.join(projectRoot, 'assets', 'delight', 'sky');
  const fontFiles = fs.existsSync(fontsSrc) ? fs.readdirSync(fontsSrc).filter((f) => f.endsWith('.ttf')) : [];

  const fontsDir = path.join(targetDir, 'Fonts');
  fs.mkdirSync(fontsDir, { recursive: true });
  for (const f of fontFiles) fs.copyFileSync(path.join(fontsSrc, f), path.join(fontsDir, f));

  // Apple wants a privacy manifest per extension that reads shared UserDefaults; both widget extensions do the same.
  // Own folder: the main app already has a file reference called PrivacyInfo.xcprivacy.
  const privacySrc = path.join(projectRoot, 'targets', 'quick-heart', 'PrivacyInfo.xcprivacy');
  const hasPrivacy = fs.existsSync(privacySrc);
  if (hasPrivacy) {
    fs.mkdirSync(path.join(targetDir, 'Privacy'), { recursive: true });
    fs.copyFileSync(privacySrc, path.join(targetDir, 'Privacy', 'PrivacyInfo.xcprivacy'));
  } else console.warn('[withWidgetResources] privacy manifest missing');

  const catalog = path.join(targetDir, 'WidgetAssets.xcassets');
  if (SHIP_SKY_ART) fs.mkdirSync(catalog, { recursive: true });
  if (SHIP_SKY_ART) fs.writeFileSync(path.join(catalog, 'Contents.json'), JSON.stringify({ info: { author: 'xcode', version: 1 } }, null, 2));
  const skies = SHIP_SKY_ART && fs.existsSync(skySrc) ? fs.readdirSync(skySrc).filter((f) => f.endsWith('.png')) : [];
  for (const f of skies) {
    const name = f.replace(/\.png$/, '');
    const set = path.join(catalog, `${name}.imageset`);
    fs.mkdirSync(set, { recursive: true });
    fs.copyFileSync(path.join(skySrc, f), path.join(set, f));
    fs.writeFileSync(
      path.join(set, 'Contents.json'),
      JSON.stringify({ images: [{ idiom: 'universal', filename: f }], info: { author: 'xcode', version: 1 } }, null, 2),
    );
  }

  // Info.plist: UIAppFonts (text edit, keeps the generated file otherwise intact)
  const plistPath = path.join(targetDir, 'Info.plist');
  if (fs.existsSync(plistPath) && fontFiles.length) {
    let s = fs.readFileSync(plistPath, 'utf8');
    s = s.replace(/\s*<key>UIAppFonts<\/key>\s*<array>[\s\S]*?<\/array>/, '');
    const block = `<key>UIAppFonts</key>\n\t<array>\n${fontFiles.map((f) => `\t\t<string>${f}</string>`).join('\n')}\n\t</array>\n\t`;
    s = s.replace(/<dict>/, (m) => `${m}\n\t${block.trimEnd()}`);
    fs.writeFileSync(plistPath, s);
  }

  // pbxproj: add refs to the target's Resources build phase
  let xcode;
  try { xcode = require('xcode'); } catch { xcode = require(require.resolve('xcode', { paths: [require.resolve('@expo/config-plugins')] })); }
  const projDir = fs.readdirSync(platformRoot).find((d) => d.endsWith('.xcodeproj'));
  if (!projDir) return console.warn('[withWidgetResources] no .xcodeproj, skipping pbx edit');
  const pbxPath = path.join(platformRoot, projDir, 'project.pbxproj');
  const proj = xcode.project(pbxPath);
  proj.parseSync();
  const targets = proj.pbxNativeTargetSection();
  const targetUuid = Object.keys(targets).find((k) => !k.endsWith('_comment') && String(targets[k].name || '').replace(/"/g, '') === TARGET);
  if (!targetUuid) return console.warn(`[withWidgetResources] ${TARGET} not in pbxproj, skipping`);
  // Find THIS target's Resources phase through its own buildPhases list. xcode's addResourceFile/pbxResourcesBuildPhaseObj
  // matched the main app's phase instead, so build 8be0347c copied the fonts into Farbeat.app, not the extension.
  const objects = proj.hash.project.objects;
  const target = targets[targetUuid];
  const phaseOf = (type) => {
    const sec = objects[type] || {};
    const bp = (target.buildPhases || []).find((p) => sec[p.value]);
    return bp ? sec[bp.value] : null;
  };
  let res = phaseOf('PBXResourcesBuildPhase');
  if (!res) {
    proj.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', targetUuid, 'app_extension', '""');
    res = phaseOf('PBXResourcesBuildPhase');
  }
  if (!res) return console.warn('[withWidgetResources] no Resources phase for ' + TARGET);
  const wanted = [...fontFiles.map((f) => `Fonts/${f}`), ...(hasPrivacy ? ['Privacy/PrivacyInfo.xcprivacy'] : []), ...(SHIP_SKY_ART ? ['WidgetAssets.xcassets'] : [])];
  const refs = proj.pbxFileReferenceSection();
  const buildFiles = proj.pbxBuildFileSection();
  // expo-widgets creates a PBXGroup named and pathed ExpoWidgetsTarget; files are added relative to it.
  let group = proj.findPBXGroupKey({ name: TARGET }) || proj.findPBXGroupKey({ path: TARGET }) || proj.findPBXGroupKey({ name: `"${TARGET}"` }) || proj.findPBXGroupKey({ path: `"${TARGET}"` });
  if (!group) group = proj.addPbxGroup([], TARGET, TARGET).uuid;
  let changed = false;
  for (const rel of wanted) {
    let refUuid = Object.keys(refs).find((k) => !k.endsWith('_comment') && String(refs[k].path || '').replace(/"/g, '') === rel);
    if (!refUuid) {
      const f = proj.addFile(rel, group, { lastKnownFileType: rel.endsWith('.xcassets') ? 'folder.assetcatalog' : 'file' });
      if (!f) continue;
      refUuid = f.fileRef;
    }
    if (res.files.some(({ value }) => buildFiles[value] && buildFiles[value].fileRef === refUuid)) continue;
    const bf = { uuid: proj.generateUuid(), fileRef: refUuid, basename: path.basename(rel), group: 'Resources' };
    proj.addToPbxBuildFileSection(bf);
    res.files.push({ value: bf.uuid, comment: `${bf.basename} in Resources` });
    changed = true;
  }
  if (changed) fs.writeFileSync(pbxPath, proj.writeSync());
}

module.exports = function withWidgetResources(config) {
  return withFinalizedMod(config, [
    'ios',
    (cfg) => {
      try {
        sync(cfg.modRequest.projectRoot, cfg.modRequest.platformProjectRoot);
      } catch (e) {
        console.warn('[withWidgetResources] failed, widgets fall back to system fonts/no sky art:', e && (process.env.WWR_DEBUG ? e.stack : e.message));
      }
      return cfg;
    },
  ]);
};

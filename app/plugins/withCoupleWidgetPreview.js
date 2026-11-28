// Local config plugin: expo-widgets has no picker-preview / max-resize option for Android, so patch the generated
// appwidget-provider XML for CoupleWidget after expo-widgets ran. Must be registered AFTER 'expo-widgets'.
// Idempotent. Also exported as applyCoupleWidgetPreview(androidDir) for patching an existing android/ folder.
const { withFinalizedMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const PREVIEW_LAYOUT = `<?xml version="1.0" encoding="utf-8"?>
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
  android:layout_width="match_parent"
  android:layout_height="match_parent"
  android:background="@drawable/couple_widget_preview_bg">
  <LinearLayout
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:orientation="vertical"
    android:gravity="center_vertical"
    android:padding="14dp">
    <TextView android:layout_width="wrap_content" android:layout_height="wrap_content"
      android:text="Mika  ·  ~10:39" android:textColor="#4F4046" android:textSize="13sp" android:textStyle="bold" />
    <TextView android:layout_width="wrap_content" android:layout_height="wrap_content"
      android:text="Missing you" android:textColor="#A63759" android:textSize="26sp" android:textStyle="bold" />
    <TextView android:layout_width="wrap_content" android:layout_height="wrap_content"
      android:layout_marginTop="14dp"
      android:text="12 days to go" android:textColor="#2A1F24" android:textSize="15sp" android:textStyle="bold" />
  </LinearLayout>
</FrameLayout>
`;
const PREVIEW_BG = `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
  <solid android:color="#FBF6F1" />
  <corners android:radius="24dp" />
</shape>
`;

function applyCoupleWidgetPreview(androidDir) {
  const res = path.join(androidDir, 'app', 'src', 'main', 'res');
  const xmlFile = path.join(res, 'xml', 'couple_widget_info.xml');
  if (!fs.existsSync(xmlFile)) {
    console.warn('[withCoupleWidgetPreview] couple_widget_info.xml not found, skipping');
    return false;
  }
  fs.mkdirSync(path.join(res, 'layout'), { recursive: true });
  fs.mkdirSync(path.join(res, 'drawable'), { recursive: true });
  fs.writeFileSync(path.join(res, 'layout', 'couple_widget_preview.xml'), PREVIEW_LAYOUT);
  fs.writeFileSync(path.join(res, 'drawable', 'couple_widget_preview_bg.xml'), PREVIEW_BG);
  let xml = fs.readFileSync(xmlFile, 'utf8');
  const attrs = {
    'android:previewLayout': '@layout/couple_widget_preview',
    'android:previewImage': '@drawable/couple_widget_preview_bg',
    'android:minResizeWidth': '110dp',
    'android:minResizeHeight': '110dp',
    'android:maxResizeWidth': '400dp',
    'android:maxResizeHeight': '400dp',
  };
  for (const [k, v] of Object.entries(attrs)) {
    const re = new RegExp(`\\s*${k}="[^"]*"`);
    xml = re.test(xml) ? xml.replace(re, `\n  ${k}="${v}"`) : xml.replace(/\s*\/>\s*$/, `\n  ${k}="${v}" />\n`);
  }
  fs.writeFileSync(xmlFile, xml);
  return true;
}

module.exports = (config) =>
  // Finalized mods run after every dangerous mod, so expo-widgets has written couple_widget_info.xml by now.
  // (A dangerous mod registered after expo-widgets runs BEFORE it, so it always found no file: QA-O26.)
  withFinalizedMod(config, ['android', (c) => {
    applyCoupleWidgetPreview(c.modRequest.platformProjectRoot);
    return c;
  }]);
module.exports.applyCoupleWidgetPreview = applyCoupleWidgetPreview;

jest.mock('expo/config-plugins', () => ({
  withAndroidManifest: (config: unknown) => config,
  withMainActivity: (config: any, action: (c: any) => any) => action(config),
}));
const plugin = require('../plugins/withAndroidFreeOrientation');

const source = 'class MainActivity : ReactActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {\n    super.onCreate(null)\n  }\n}\n';

test('a hinged device never asks for portrait, and the split-screen flag comes from the callback', () => {
  const out: string = plugin({ modResults: { language: 'kt', contents: source } }).modResults.contents;
  expect(out).toContain('!inSplit &&\n      !packageManager.hasSystemFeature("android.hardware.sensor.hinge_angle")');
  expect(out).toContain('applyPhonePortrait(isInMultiWindowMode)');
});

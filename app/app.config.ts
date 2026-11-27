import type { ExpoConfig, ConfigContext } from 'expo/config';

const GROUP = 'group.app.farbeat';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Farbeat',
  slug: 'farbeat',
  scheme: 'farbeat',
  version: '1.0.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon/icon.png',
  runtimeVersion: { policy: 'fingerprint' },
  owner: 'mixhell',
  updates: { url: 'https://u.expo.dev/44d7606b-d188-4c84-9ff5-12efc370f113' },
  ios: {
    bundleIdentifier: 'app.farbeat',
    icon: './assets/icon/icon.png',
    supportsTablet: false,
    infoPlist: { NSMicrophoneUsageDescription: 'Farbeat records the short voice notes you leave for your person.' },
    entitlements: {
      'com.apple.security.application-groups': [GROUP],
      // Shared Keychain group for the widget token (ADR-014/015); same value as targets/quick-heart.
      'keychain-access-groups': ['$(AppIdentifierPrefix)app.farbeat.shared'],
    },
  },
  android: {
    package: 'app.farbeat',
    // All real data lives on the server; a restored local backup only brings back stale/undecryptable session state.
    allowBackup: false,
    permissions: ['android.permission.RECORD_AUDIO'],
    adaptiveIcon: {
      foregroundImage: './assets/icon/adaptive-icon.png',
      backgroundColor: '#FFF7F1',
      monochromeImage: './assets/icon/monochrome.png',
    },
  },
  extra: {
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    eas: { projectId: '44d7606b-d188-4c84-9ff5-12efc370f113' },
  },
  plugins: [
    'expo-router',
    [
      'expo-widgets',
      {
        groupIdentifier: GROUP,
        enableAndroid: true,
        enablePushNotifications: true, // needed for Live Activity push-to-start (ADR-011)
        frequentUpdates: true, // NSSupportsLiveActivitiesFrequentUpdates — visit-day ETA updates
        widgets: [
          {
            name: 'CoupleWidget',
            displayName: 'Couple',
            description: 'Your partner\'s vibe, local time and the countdown to your next visit.',
            ios: { supportedFamilies: ['systemSmall', 'systemMedium', 'accessoryRectangular'] },
            android: {
              minWidth: 110,
              minHeight: 110,
              targetCellWidth: 2,
              targetCellHeight: 2,
              resizeMode: 'both',
              // Picker preview + max resize are patched by ./plugins/withCoupleWidgetPreview.js (no option in expo-widgets).
            },
          },
          // NOTE: VisitLiveActivity is intentionally NOT listed here. Expo docs (verified
          // 2026-11-26): "Do not add a widgets[] entry for a Live Activity" — it is declared
          // only via createLiveActivity() in src/widgets/VisitLiveActivity.tsx.
        ],
      },
    ],
    ['expo-notifications', { enableBackgroundRemoteNotifications: true }],
    'expo-secure-store',
    ['expo-audio', { microphonePermission: 'Farbeat records the short voice notes you leave for your person.' }],
    ['expo-image-picker', { photosPermission: 'Farbeat lets you pick a photo to send your person.' }],
    'expo-sqlite',
    ['@sentry/react-native/expo', { organization: process.env.SENTRY_ORG, project: process.env.SENTRY_PROJECT }],
    './plugins/withCoupleWidgetPreview.js', // after expo-widgets (patches its generated provider XML)
    './plugins/withWidgetURL.js',
    // MUST stay last (ADR-014 verification): it adds the QuickHeart extension target after expo-widgets' ExpoWidgetsTarget exists.
    '@bacons/apple-targets',
  ],
  experiments: { typedRoutes: true },
});

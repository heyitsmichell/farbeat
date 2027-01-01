import type { ExpoConfig, ConfigContext } from 'expo/config';

const GROUP = 'group.app.farbeat';

/**
 * QA-B12: a preview/production build with placeholder or missing keys must fail at config time, not ship broken.
 * QA-O51: the preview profile may use RevenueCat Test Store keys (test_*); production never may.
 */
export function assertReleaseEnv(env: NodeJS.ProcessEnv = process.env) {
  const profile = env.EAS_BUILD_PROFILE;
  if (profile !== 'preview' && profile !== 'production') return;
  const rcVars = env.EAS_BUILD_PLATFORM === 'ios' ? ['EXPO_PUBLIC_RC_IOS_KEY']
    : env.EAS_BUILD_PLATFORM === 'android' ? ['EXPO_PUBLIC_RC_ANDROID_KEY']
    : ['EXPO_PUBLIC_RC_ANDROID_KEY', 'EXPO_PUBLIC_RC_IOS_KEY'];
  const problems: string[] = [];
  const url = env.EXPO_PUBLIC_SUPABASE_URL;
  if (!url || url.includes('STAGING_REF') || url.includes('PROD_REF')) problems.push('EXPO_PUBLIC_SUPABASE_URL (missing or still a placeholder)');
  else if (!url.startsWith('https://')) problems.push('EXPO_PUBLIC_SUPABASE_URL (must start with https://)');
  if (!env.EXPO_PUBLIC_SUPABASE_ANON_KEY) problems.push('EXPO_PUBLIC_SUPABASE_ANON_KEY (missing)');
  for (const v of rcVars) {
    const k = env[v];
    if (!k) problems.push(`${v} (missing)`);
    else if (profile === 'production' && k.startsWith('test_')) problems.push(`${v} (is a Test Store key)`);
  }
  if (profile === 'production' && !env.EXPO_PUBLIC_TURNSTILE_SITE_KEY) problems.push('EXPO_PUBLIC_TURNSTILE_SITE_KEY (missing)');
  if (problems.length) {
    throw new Error(`Cannot build the "${profile}" profile. Set these as EAS environment variables for this profile: ${problems.join(', ')}.`);
  }
}

export default ({ config }: ConfigContext): ExpoConfig => {
  assertReleaseEnv();
  return {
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
    deploymentTarget: '17.0', // same floor as the widget target (targets/quick-heart)
    buildNumber: '1', // appVersionSource is remote in eas.json: EAS overrides this on production builds
    icon: './assets/icon/icon.png',
    supportsTablet: false,
    config: { usesNonExemptEncryption: false }, // QA-I03: only standard HTTPS/OS crypto, so skip the export-compliance prompt
    privacyManifests: {
      NSPrivacyTracking: false,
      NSPrivacyAccessedAPITypes: [
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryUserDefaults', NSPrivacyAccessedAPITypeReasons: ['CA92.1', '1C8F.1'] }, // own settings, and what the widgets read
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp', NSPrivacyAccessedAPITypeReasons: ['C617.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategorySystemBootTime', NSPrivacyAccessedAPITypeReasons: ['35F9.1'] },
        { NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryDiskSpace', NSPrivacyAccessedAPITypeReasons: ['E174.1'] },
      ],
      // [type, linked to the person, purposes]. Crash reports carry no user id (sentryConfig.ts). Same answers as the App Privacy form.
      NSPrivacyCollectedDataTypes: ([
        ['Name', true, ['AppFunctionality']],
        ['EmailAddress', true, ['AppFunctionality']],
        ['UserID', true, ['AppFunctionality']],
        ['EmailsOrTextMessages', true, ['AppFunctionality']], // letters and notes between the two
        ['PhotosorVideos', true, ['AppFunctionality']],
        ['AudioData', true, ['AppFunctionality']],
        ['OtherUserContent', true, ['AppFunctionality']],
        ['PurchaseHistory', true, ['AppFunctionality']],
        ['ProductInteraction', true, ['AppFunctionality', 'Analytics']], // counting which features are used
        ['DeviceID', true, ['AppFunctionality']], // push token
        ['CoarseLocation', true, ['AppFunctionality']], // the city someone picks for the map; never read from the phone
        ['CrashData', false, ['AppFunctionality']],
        ['PerformanceData', false, ['AppFunctionality']],
      ] as [string, boolean, string[]][]).map(([type, linked, purposes]) => ({
        NSPrivacyCollectedDataType: `NSPrivacyCollectedDataType${type}`,
        NSPrivacyCollectedDataTypeLinked: linked,
        NSPrivacyCollectedDataTypeTracking: false,
        NSPrivacyCollectedDataTypePurposes: purposes.map((p) => `NSPrivacyCollectedDataTypePurpose${p}`),
      })),
    },
    infoPlist: {
      NSMicrophoneUsageDescription: 'Farbeat records the voice notes and little videos you make for your person.',
      NSPhotoLibraryAddUsageDescription: 'Farbeat adds a video to your Photos only when you tap Save to phone.',
    },
    entitlements: {
      'com.apple.security.application-groups': [GROUP],
      // Shared Keychain group for the widget token (ADR-014/015); same value as targets/quick-heart.
      'keychain-access-groups': ['$(AppIdentifierPrefix)app.farbeat.shared'],
      // Only builds signed with the paid team can carry it (the free signing breaks). Without it the check answers 'off'.
      ...(process.env.SENSITIVE_CHECK === '1' ? { 'com.apple.developer.sensitivecontentanalysis.client': ['analysis'] } : {}),
    },
  },
  android: {
    package: 'app.farbeat',
    versionCode: 1, // appVersionSource is remote in eas.json: EAS overrides this on production builds
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      // Saving a video adds a new file, which needs no permission. Farbeat never reads the gallery.
      'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.READ_MEDIA_AUDIO',
    ],
    // All real data lives on the server; a restored local backup only brings back stale/undecryptable session state.
    allowBackup: false,
    // FCM: needed for Expo push tokens on Android. Git ignores the file, so EAS gets it as a file variable (QA-P2-377).
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? './google-services.json',
    permissions: ['android.permission.RECORD_AUDIO'],
    adaptiveIcon: {
      foregroundImage: './assets/icon/adaptive-icon.png',
      backgroundImage: './assets/icon/adaptive-background.png',
      backgroundColor: '#C2456A', // fallback behind the gradient layer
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
      'expo-splash-screen',
      {
        image: './assets/splash/splash-icon.png',
        imageWidth: 256, // artwork is ~60% of a 390-pt screen
        resizeMode: 'contain',
        backgroundColor: '#FFF7F1',
        dark: { image: './assets/splash/splash-icon-dark.png', backgroundColor: '#33284A' },
        // Android 12+ shows the splash icon through a circle 2/3 of its width; these copies pad the artwork to fit it.
        android: { image: './assets/splash/splash-icon-android.png', dark: { image: './assets/splash/splash-icon-android-dark.png' } },
      },
    ],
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
    ['expo-notifications', { enableBackgroundRemoteNotifications: true, icon: './assets/icon/notification-icon.png', color: '#C2456A' }],
    ['expo-local-authentication', { faceIDPermission: 'Farbeat uses Face ID to keep your space private.' }],
    ['expo-secure-store', { faceIDPermission: false }], // no biometric gate in the app (QA-I12)
    ['expo-audio', { microphonePermission: 'Farbeat records the voice notes and little videos you make for your person.', enableBackgroundPlayback: false }],
    ['expo-image-picker', { photosPermission: 'Farbeat lets you pick photos to send your person and keep in your shared memories.', cameraPermission: 'Farbeat uses the camera when you take a photo or film a little video for your person.' }],
    ['expo-camera', { cameraPermission: 'Farbeat uses the camera when you take a photo or film a little video for your person.', microphonePermission: 'Farbeat records the voice notes and little videos you make for your person.', recordAudioAndroid: true, barcodeScannerEnabled: false }],
    ['expo-video', { supportsBackgroundPlayback: false, supportsPictureInPicture: false }],
    'expo-sqlite',
    ['@sentry/react-native/expo', { organization: process.env.SENTRY_ORG ?? 'farbeat', project: process.env.SENTRY_PROJECT ?? 'farbeat-app', url: 'https://sentry.io/' }],
    './plugins/withOldAndroidSave.js',
    './plugins/withCoupleWidgetPreview.js', // after expo-widgets (patches its generated provider XML)
    './plugins/withWidgetURL.js',
    './plugins/withAppShortcuts.js', // QA-I10: App Shortcuts provider in the app target
    './plugins/withWidgetResources.js', // fonts + sky art into ExpoWidgetsTarget (finalized mod, order-independent)
    './plugins/withNewestLink.js', // a widget link opened while Android restarts the app is not lost
    './plugins/withAndroidFreeOrientation.js', // R15-11: no portrait lock on Android (Play Tier 3 foldables); iOS stays portrait
    // MUST stay last (ADR-014 verification): it adds the QuickHeart extension target after expo-widgets' ExpoWidgetsTarget exists.
    '@bacons/apple-targets',
  ],
  experiments: { typedRoutes: true },
};
};

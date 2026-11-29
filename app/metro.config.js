const { getSentryExpoConfig } = require('@sentry/react-native/metro');

// Same as the default Expo config, plus debug IDs for Sentry source maps.
module.exports = getSentryExpoConfig(__dirname);

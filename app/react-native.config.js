// Google sign-in stays out of the iPhone app until Sign in with Apple is in (App Review 4.8). Remove this when both arrive.
module.exports = { dependencies: { 'react-native-nitro-google-signin': { platforms: { ios: null } } } };

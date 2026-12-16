// Component tests run once per platform preset (iOS, Android, web).
const base = {
  testMatch: ['<rootDir>/tests/components/**/*.test.tsx'],
  setupFiles: ['<rootDir>/tests/components/setup.js'],
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@unimodules/.*|unimodules|sentry-expo|native-base|react-native-svg)',
  ],
};

module.exports = {
  projects: [
    { ...base, preset: 'jest-expo/ios', displayName: 'ios' },
    { ...base, preset: 'jest-expo/android', displayName: 'android' },
    { ...base, preset: 'jest-expo/web', displayName: 'web' },
  ],
};

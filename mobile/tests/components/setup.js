// The library's own in-memory mock (used by the UI preferences store).
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// Icon fonts load asynchronously from the asset registry, which does not
// exist under Jest. Icons render no text, so a stand-in is enough here.
jest.mock('@expo/vector-icons', () => {
  const Icon = () => null;
  return new Proxy({}, { get: () => Icon });
});

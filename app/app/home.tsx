import { Redirect } from 'expo-router';
// Deep link farbeat://home. The root gate in _layout decides sign-in / pairing / tabs.
export default function Home() { return <Redirect href="/(tabs)" />; }

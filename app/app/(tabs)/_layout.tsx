import { View } from 'react-native';
import { Tabs, ThemeProvider, DefaultTheme, DarkTheme } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SunIcon, TogetherIcon, UsIcon, type IconComp } from '../../src/components/icons';
import { useTheme } from '../../src/theme/useTheme';
import { fonts, radii } from '../../src/theme/tokens';

/** Active tab: deep-rose label with a blush pill behind the icon. */
function TabIcon({ Icon, color, focused }: { Icon: IconComp; color: unknown; focused: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ backgroundColor: focused ? (c.tabBar === c.surface ? c.blush : c.blushTint) : 'transparent', borderRadius: radii.pill, paddingHorizontal: 16, paddingVertical: 4 }}>
      <Icon color={String(color)} size={24} strokeWidth={2.2} />
    </View>
  );
}

export default function TabsLayout() {
  const { c, mode } = useTheme();
  const insets = useSafeAreaInsets();
  const bottomPad = Math.max(insets.bottom, 12);
  // The tab bar has rounded top corners; paint what shows behind them (and behind each screen) with the
  // look's background. The navigator's default theme paints #F2F2F2 there, which showed in every look.
  return (
    <ThemeProvider value={{ ...(mode === 'light' ? DefaultTheme : DarkTheme), colors: { ...(mode === 'light' ? DefaultTheme : DarkTheme).colors, background: c.bg, card: c.tabBar, border: c.border, text: c.text, primary: c.link } }}>
    <View style={{ flex: 1, backgroundColor: c.bg }}>
    <Tabs screenOptions={{
      headerShown: false, sceneStyle: { backgroundColor: c.bg }, tabBarActiveTintColor: c.link, tabBarInactiveTintColor: c.textMuted,
      tabBarLabelStyle: { fontFamily: fonts.bold, fontSize: 12 },
      tabBarStyle: { backgroundColor: c.tabBar, borderTopWidth: mode === 'oled' ? 1 : 0, borderTopColor: c.border, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg, height: 62 + bottomPad, paddingTop: 8, paddingBottom: bottomPad,
        shadowColor: c.shadow, shadowOpacity: mode === 'light' ? 0.1 : 0, shadowRadius: 14, shadowOffset: { width: 0, height: -6 }, elevation: 12 },
    }}>
      <Tabs.Screen name="index" options={{ title: 'Today', tabBarIcon: ({ color, focused }) => <TabIcon Icon={SunIcon} color={color} focused={focused} /> }} />
      <Tabs.Screen name="together" options={{ title: 'Together', tabBarIcon: ({ color, focused }) => <TabIcon Icon={TogetherIcon} color={color} focused={focused} /> }} />
      <Tabs.Screen name="us" options={{ title: 'Us', tabBarIcon: ({ color, focused }) => <TabIcon Icon={UsIcon} color={color} focused={focused} /> }} />
    </Tabs>
    </View>
    </ThemeProvider>
  );
}

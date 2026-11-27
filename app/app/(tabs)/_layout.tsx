import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { theme } from '../../theme';

const ICONS = { index: 'home', learn: 'book-open', practice: 'target', leaderboard: 'bar-chart-2' } as const;

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        sceneStyle: { backgroundColor: theme.ink },
        tabBarActiveTintColor: theme.lime,
        tabBarInactiveTintColor: theme.muted,
        tabBarStyle: { height: 84, paddingTop: 8, backgroundColor: theme.ink, borderTopColor: theme.line, borderTopWidth: 1 },
        tabBarLabelStyle: { fontFamily: theme.font.bold, fontSize: 12 },
        tabBarIcon: ({ color }) =>
          route.name === 'compete' ? <MaterialCommunityIcons name="sword-cross" size={22} color={String(color)} /> : <Feather name={ICONS[route.name as keyof typeof ICONS]} size={22} color={String(color)} />,
      })}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="learn" options={{ title: 'Learn' }} />
      <Tabs.Screen name="practice" options={{ title: 'Practice' }} />
      <Tabs.Screen name="compete" options={{ title: 'Compete' }} />
      <Tabs.Screen name="leaderboard" options={{ title: 'Board' }} />
    </Tabs>
  );
}

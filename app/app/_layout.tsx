import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { JetBrainsMono_500Medium, JetBrainsMono_700Bold, JetBrainsMono_800ExtraBold } from '@expo-google-fonts/jetbrains-mono';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';
import { useFonts } from 'expo-font';
import * as Notifications from 'expo-notifications';
import { router, Stack, type Href } from 'expo-router';
import { useEffect } from 'react';
import { Linking, StatusBar } from 'react-native';
import { api } from '../lib/api';
import { handleRsvpAction, isRsvpAction, setupNotifications } from '../lib/push';
import { UpdatePrompts } from '../lib/update-card';
import { theme } from '../theme';

const SECTION_PATHS: Record<string, [string, string]> = {
  '/feed': ['/leaderboard', 'feed'],
  '/leaderboard/feed': ['/leaderboard', 'feed'],
  '/badges': ['/leaderboard', 'badges'],
  '/leaderboard/badges': ['/leaderboard', 'badges'],
  '/contests': ['/compete', 'contests'],
  '/duels': ['/compete', 'duels'],
  '/compete/duels': ['/compete', 'duels'],
  '/compete/virtuals': ['/compete', 'virtuals'],
  '/practice/daily': ['/practice', 'daily'],
  '/practice/upsolves': ['/practice', 'upsolves'],
  '/practice/saved': ['/practice', 'saved'],
};

function pushPath(path: string): void {
  const section = SECTION_PATHS[path];
  if (section) router.push({ pathname: section[0], params: { section: section[1] } } as Href);
  else router.push(path.replace(/^\/compete(?=\/(duel|virtual)\/)/, '') as Href);
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    JetBrainsMono_500Medium,
    JetBrainsMono_700Bold,
    JetBrainsMono_800ExtraBold,
    SpaceGrotesk_700Bold,
  });
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    setupNotifications().catch(console.warn);
  }, []);

  useEffect(() => {
    if (!response || !fontsLoaded) return;
    Notifications.clearLastNotificationResponse();
    if (isRsvpAction(response)) {
      handleRsvpAction(response).catch(console.warn);
      return;
    }
    const { contestId, screen, url, rsvp, path, duelId } = response.notification.request.content.data ?? {};
    if (response.actionIdentifier === 'duel_decline') return;
    if (response.actionIdentifier === 'duel_accept') {
      api(`/duels/${duelId}/accept`, 'POST').catch(console.warn).finally(() => router.push(`/duel/${duelId}` as Href));
      return;
    }
    if (screen === 'reason') {
      router.push({ pathname: '/reason', params: { contestId: String(contestId), rsvp: rsvp ? '1' : '' } });
    } else if (typeof path === 'string') {
      pushPath(path);
    } else if (typeof url === 'string') {
      Linking.openURL(url);
    }
  }, [response, fontsLoaded]);

  if (!fontsLoaded) return null;
  return (
    <>
      <StatusBar barStyle="light-content" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.ink } }} />
      <UpdatePrompts />
    </>
  );
}

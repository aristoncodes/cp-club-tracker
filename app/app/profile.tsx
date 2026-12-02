import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { api, type Me } from '../lib/api';
import { ProfileView } from '../lib/profile-view';
import { theme } from '../theme';
import { ErrorLine, ScreenHeader, Skeleton } from '../lib/ui';

export default function MyProfile() {
  const [id, setId] = useState<number | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    api<Me>('/me').then((me) => setId(me.user.id)).catch((err: Error) => setError(err.message));
  }, []);
  useFocusEffect(load);

  if (error) return <View style={{ padding: theme.gutter, paddingTop: 48 }}><ErrorLine message={error} onRetry={load} /></View>;
  return id ? <ProfileView id={id} own /> : <View style={{ padding: theme.gutter, paddingTop: 48, gap: 12 }}><ScreenHeader title="Profile" centred /><Skeleton rows={4} /></View>;
}

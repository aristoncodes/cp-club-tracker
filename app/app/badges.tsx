import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { BadgesPanel } from '../lib/badges-panel';
import { ScreenHeader } from '../lib/ui';
import { theme } from '../theme';

export default function Badges() {
  const { user } = useLocalSearchParams<{ user?: string }>();
  return (
    <View style={styles.page}>
      <ScreenHeader title="Badges" />
      <BadgesPanel user={user} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, padding: theme.gutter, paddingTop: 48, gap: 12 },
});

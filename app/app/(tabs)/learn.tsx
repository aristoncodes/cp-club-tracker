import { StyleSheet, Text, View } from 'react-native';
import { common } from '../../lib/ui';
import { theme } from '../../theme';

export default function Learn() {
  return (
    <View style={styles.page}>
      <Text style={common.title}>Learn</Text>
      <View style={common.card}>
        <Text style={common.muted}>Learn is on its way. Ladders, topics and problems from CP Ladder land here soon.</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, paddingTop: 56, paddingHorizontal: theme.gutter, gap: 14 },
});

import * as React from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { colorsLight, fontFamily } from '../../theme/theme';

type Props = {
  icon: string;
  title: string;
  count?: number;
  // The first heading under a screen header sits closer to it than headings between sections.
  first?: boolean;
};

// A page-level section heading, deliberately heavier than SectionLabel so it can't be confused with
// eyebrow sub-labels (month bands, field groups) inside a section.
export default function SectionHeading({ icon, title, count, first = false }: Props) {
  return (
    <View style={[styles.row, first ? styles.first : null]} accessibilityRole="header">
      <Icon source={icon} size={18} color={colorsLight.textMuted} />
      <Text style={styles.title}>{title}</Text>
      {count != null && count > 0 ? <Text style={styles.count}>{count}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: 32,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  first: {
    paddingTop: 24,
  },
  title: {
    fontFamily: fontFamily.semibold,
    fontWeight: '600',
    fontSize: 17,
    letterSpacing: -0.3,
    color: colorsLight.text,
    includeFontPadding: false,
  },
  count: {
    fontFamily: fontFamily.medium,
    fontWeight: '500',
    fontSize: 15,
    color: colorsLight.textFaint,
    includeFontPadding: false,
  },
});

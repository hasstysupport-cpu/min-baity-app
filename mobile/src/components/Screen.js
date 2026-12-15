import { useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { COLORS, RADIUS, SPACE } from '../lib/constants';
import Icon from './Icon';
import { Txt } from './ui';

// Every screen shares this shell: the black page, an RTL header with a back
// arrow, and a scroll area that can carry a pull-to-refresh control.
//
// The back arrow points right, which is backwards in an RTL app: "onward" is to
// the left there, so leaving a screen is a right-pointing chevron. It is the
// same glyph on every screen instead of a text character on some of them.
export default function Screen({
  children,
  title,
  subtitle,
  leading,
  right,
  back = false,
  scroll = true,
  padded = true,
  refreshing = false,
  onRefresh,
  footer,
  contentStyle,
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const header =
    title || back ? (
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
        <View style={styles.headerRow}>
          {back ? (
            <Pressable
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="رجوع"
              style={styles.backButton}
            >
              <Icon name="chevron-forward" size={20} color={COLORS.ink} />
            </Pressable>
          ) : null}
          {leading ? <View style={styles.leading}>{leading}</View> : null}
          <View style={{ flex: 1 }}>
            {title ? <Txt variant="title">{title}</Txt> : null}
            {subtitle ? (
              <Txt variant="meta" color={COLORS.muted} style={{ marginTop: 2 }}>
                {subtitle}
              </Txt>
            ) : null}
          </View>
          {right}
        </View>
      </View>
    ) : null;

  const body = <View style={[padded && styles.padded, contentStyle]}>{children}</View>;

  return (
    <View style={[styles.root, { paddingTop: header ? 0 : insets.top }]}>
      {header}
      {scroll ? (
        <ScrollView
          contentContainerStyle={[styles.scrollContent, footer ? styles.scrollWithFooter : { paddingBottom: SPACE.xxl + insets.bottom }]}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={
            onRefresh ? (
              <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.accent} />
            ) : undefined
          }
        >
          {body}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{body}</View>
      )}
      {footer ? <View style={[styles.footer, { paddingBottom: insets.bottom + SPACE.md }]}>{footer}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.md,
    backgroundColor: COLORS.bg,
  },
  leading: { marginEnd: SPACE.md },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  backButton: {
    width: 46,
    height: 46,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: { paddingBottom: SPACE.xxl },
  // The footer sits under the scroll area rather than on top of it, so nothing
  // needs to be padded out of its way. This only keeps the last row off the
  // footer's hairline.
  scrollWithFooter: { paddingBottom: SPACE.lg },
  padded: { paddingHorizontal: SPACE.lg },
  footer: {
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    backgroundColor: COLORS.card,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.md,
  },
});

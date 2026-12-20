// The app's own dialog, because the phone's is not ours.
//
// Every confirmation, refusal and notice used to be an Alert: the white Android
// card with an "OK" in the system font, sitting on top of a dark red app. It is
// the first thing a person sees when they tap the wrong thing, and it looks like
// a different product. This draws the same moment in Flash's own language — the
// dark surface, the red primary, Rubik, the app's words on the buttons instead
// of "OK".
//
// One provider at the root, and any screen asks for a dialog with useDialog().

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import Icon from './Icon';
import { Txt } from './ui';
import { COLORS, RADIUS, SPACE } from '../lib/constants';

const DialogContext = createContext(null);

export function useDialog() {
  const value = useContext(DialogContext);
  // A screen rendered outside the provider still works: it just has nowhere to
  // draw, so the call is a no-op rather than a crash.
  return value || { show: () => {}, close: () => {} };
}

export function DialogProvider({ children }) {
  const [dialog, setDialog] = useState(null);

  const close = useCallback(() => setDialog(null), []);
  const show = useCallback((config) => {
    setDialog({ confirmLabel: 'تمام', ...config });
  }, []);

  const value = useMemo(() => ({ show, close }), [show, close]);

  const confirm = () => {
    const action = dialog?.onConfirm;
    setDialog(null);
    if (action) action();
  };
  const cancel = () => {
    const action = dialog?.onCancel;
    setDialog(null);
    if (action) action();
  };

  const danger = dialog?.tone === 'danger';
  const twoButtons = Boolean(dialog?.cancelLabel);

  return (
    <DialogContext.Provider value={value}>
      {children}
      <Modal visible={Boolean(dialog)} transparent animationType="fade" onRequestClose={cancel} statusBarTranslucent>
        <View style={styles.scrim}>
          <View style={styles.card} testID="flash-dialog">
            <View style={[styles.icon, danger && { backgroundColor: COLORS.dangerSoft }]}>
              <Icon
                name={danger ? 'warning-outline' : dialog?.icon || 'information-circle-outline'}
                size={22}
                color={danger ? COLORS.danger : COLORS.accent}
              />
            </View>

            <Txt variant="subheading" style={{ marginTop: SPACE.sm }}>
              {dialog?.title || ''}
            </Txt>
            {dialog?.body ? (
              <Txt variant="body" color={COLORS.muted} style={{ marginTop: SPACE.xs, lineHeight: 22 }}>
                {dialog.body}
              </Txt>
            ) : null}

            <View style={styles.actions}>
              <Pressable
                onPress={confirm}
                accessibilityRole="button"
                accessibilityLabel={dialog?.confirmLabel}
                testID="flash-dialog-confirm"
                style={({ pressed }) => [
                  styles.primary,
                  danger && { backgroundColor: COLORS.danger },
                  pressed && { opacity: 0.9 },
                ]}
              >
                <Txt variant="bodyStrong" color={COLORS.onPrimary}>
                  {dialog?.confirmLabel}
                </Txt>
              </Pressable>
              {twoButtons ? (
                <Pressable
                  onPress={cancel}
                  accessibilityRole="button"
                  accessibilityLabel={dialog.cancelLabel}
                  testID="flash-dialog-cancel"
                  style={({ pressed }) => [styles.ghost, pressed && { opacity: 0.7 }]}
                >
                  <Txt variant="bodyStrong" color={COLORS.ink}>
                    {dialog.cancelLabel}
                  </Txt>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>
      </Modal>
    </DialogContext.Provider>
  );
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACE.lg,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.line,
    padding: SPACE.lg,
    alignItems: 'flex-end',
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.accentSoft,
  },
  actions: { width: '100%', marginTop: SPACE.lg, gap: SPACE.xs },
  primary: {
    height: 46,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghost: { height: 42, alignItems: 'center', justifyContent: 'center' },
});

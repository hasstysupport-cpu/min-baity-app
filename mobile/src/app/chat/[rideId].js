// The thread on one ride: the customer and the driver, for as long as that ride
// exists. Both sides open the same screen with a different `role`, so the same
// code writes and reads the same rows.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Icon from '../../components/Icon';
import { ErrorNote, Txt } from '../../components/ui';
import { answerRideOffer, getRideMessages, sendRideMessage, sendRideOffer } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { COLORS, FONTS, RADIUS, SPACE } from '../../lib/constants';
import { realtimeChannel } from '../../lib/supabase';

// A driver on a tuk-tuk types with one thumb in traffic, and a rider waiting on
// the street does not write a paragraph either. These are the four things this
// conversation is almost always about, sent with one tap.
const QUICK = {
  driver: ['أنا عند البوابة', 'استناني ٥ دقايق', 'مش لاقي المكان', 'جاي حالاً'],
  customer: ['أنا مستنيك', 'استنى ٥ دقايق', 'أنا عند البوابة', 'فينك؟'],
};

export default function RideChat() {
  const { rideId, role = 'customer', title = '', peer = '' } = useLocalSearchParams();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [offerDraft, setOfferDraft] = useState('');
  // Android here runs edge to edge, which ignores the window's resize-for-
  // keyboard setting, so the keyboard height is measured and the composer is
  // lifted by it. Without this the send button sits under the keyboard and the
  // message never leaves the field.
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const scroller = useRef(null);

  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', (event) => {
      setKeyboardHeight(event?.endCoordinates?.height || 0);
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  const load = useCallback(async () => {
    if (!rideId) return;
    try {
      const rows = await getRideMessages(rideId);
      // One thread per driver while the rider is still choosing: the rider's
      // own messages plus the ones from the driver he opened the thread with.
      // Once a ride is accepted there is only one other side, so nothing is
      // hidden in practice.
      const mine = (rows || []).filter(
        (row) => row.sender_role === role || !peer || row.sender_id === peer,
      );
      setMessages(mine);
    } catch (caught) {
      setError(caught.message);
    } finally {
      setLoading(false);
    }
  }, [rideId, role, peer]);

  useEffect(() => {
    load();
    if (!rideId) return undefined;
    // The other side's message has to arrive without a refresh, so the screen
    // listens to the row being inserted rather than polling.
    const channel = realtimeChannel(`ride-chat-${rideId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'ride_messages', filter: `ride_id=eq.${rideId}` },
        () => load(),
      )
      .subscribe();
    return () => {
      // Leaving the chat used to kill the app: this cleanup called unsubscribe()
      // on whatever realtimeChannel() returned, and a transport that does not
      // carry that method threw a TypeError inside the unmount effect, which
      // React Native escalates to a fatal exception. Every other screen leaves
      // its channel through supabase.removeChannel(); this one asks only when
      // the method is there.
      channel?.unsubscribe?.();
    };
  }, [load, rideId]);

  const answerOffer = async (messageId, accept) => {
    setAnswering(true);
    setError('');
    try {
      await answerRideOffer({ messageId, accept });
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setAnswering(false);
    }
  };

  const sendOffer = async () => {
    setSending(true);
    setError('');
    try {
      await sendRideOffer({ rideId, role, price: offerDraft });
      setOfferDraft('');
      await load();
    } catch (caught) {
      setError(caught.message);
    } finally {
      setSending(false);
    }
  };

  const sendText = async (text) => {
    const body = String(text || '').trim();
    if (!body || sending) return;
    setSending(true);
    setError('');
    try {
      await sendRideMessage({ rideId, role, body });
      setDraft('');
      await load();
      setTimeout(() => scroller.current?.scrollToEnd?.({ animated: true }), 120);
    } catch (caught) {
      setError(caught.message);
    } finally {
      setSending(false);
    }
  };

  const send = () => sendText(draft);

  // The composer is pinned to the bottom, so on Android it sat under the
  // keyboard: the message could be typed but the send button could not be
  // touched. The app now resizes its window for the keyboard (see app.json),
  // and this view pads on iOS where that is not a thing.
  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityLabel="رجوع">
          <Icon name="chevron-forward" size={22} color={COLORS.ink} />
        </Pressable>
        <View style={{ flex: 1, alignItems: 'flex-end', marginRight: SPACE.sm }}>
          <Txt variant="subheading">{title || 'محادثة المشوار'}</Txt>
          <Txt variant="micro" color={COLORS.muted}>
            {role === 'driver' ? 'إنت بتكلم العميل' : 'إنت بتكلم السواق'}
          </Txt>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.accent} />
        </View>
      ) : (
        <ScrollView
          ref={scroller}
          contentContainerStyle={{ padding: SPACE.lg, gap: SPACE.sm }}
          onContentSizeChange={() => scroller.current?.scrollToEnd?.({ animated: false })}
        >
          {messages.length === 0 ? (
            <Txt variant="caption" color={COLORS.muted} align="center">
              لسه مفيش رسايل. اكتب أي حاجة محتاج تقولها.
            </Txt>
          ) : (
            messages.map((message) => {
              const mine = message.sender_id === user?.id;
              // A price is a card, not a line: the rider has to be able to say
              // yes to it, and the answer has to show on the card afterwards.
              if (message.offer_price) {
                const open = message.offer_state === 'open';
                const settled = message.offer_state === 'accepted';
                return (
                  <View key={message.id} style={[styles.offerCard, settled && styles.offerCardOn]} testID="chat-offer">
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
                      <Txt variant="title" color={COLORS.accent}>+{message.offer_price} ج.م</Txt>
                      <Txt variant="caption" color={COLORS.muted}>زيادة على المشوار</Txt>
                    </View>
                    {message.offer_state ? (
                      <Txt variant="caption" color={settled ? COLORS.ok : COLORS.muted} style={{ marginTop: 4 }}>
                        {settled ? 'وافقت على السعر' : message.offer_state === 'declined' ? 'رفضت السعر' : 'مستنيين ردك'}
                      </Txt>
                    ) : null}
                    {!mine && open ? (
                      <View style={{ flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.sm }}>
                        <Pressable
                          onPress={() => answerOffer(message.id, true)}
                          disabled={answering}
                          style={({ pressed }) => [styles.offerYes, (answering || pressed) && { opacity: 0.85 }]}
                          accessibilityRole="button"
                          testID="offer-accept"
                        >
                          <Txt variant="button" color={COLORS.onPrimary}>موافق</Txt>
                        </Pressable>
                        <Pressable
                          onPress={() => answerOffer(message.id, false)}
                          disabled={answering}
                          style={({ pressed }) => [styles.offerNo, (answering || pressed) && { opacity: 0.85 }]}
                          accessibilityRole="button"
                          testID="offer-decline"
                        >
                          <Txt variant="button" color={COLORS.ink}>لأ</Txt>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                );
              }
              return (
                <View
                  key={message.id}
                  style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}
                >
                  <Txt variant="body" color={mine ? COLORS.onAccent : COLORS.ink}>
                    {message.body}
                  </Txt>
                </View>
              );
            })
          )}
          <ErrorNote message={error} />
        </ScrollView>
      )}

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.quickScroll}
        contentContainerStyle={styles.quickRow}
        keyboardShouldPersistTaps="handled"
      >
        {(QUICK[role] || QUICK.customer).map((text) => (
          <Pressable
            key={text}
            onPress={() => sendText(text)}
            disabled={sending}
            style={({ pressed }) => [styles.quickChip, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel={`ابعت: ${text}`}
          >
            <Txt variant="caption" color={COLORS.ink}>
              {text}
            </Txt>
          </Pressable>
        ))}
      </ScrollView>

      {role === 'driver' ? (
        <View style={styles.offerRow}>
          <TextInput
            value={offerDraft}
            onChangeText={setOfferDraft}
            keyboardType="numeric"
            placeholder="سعر الزيادة"
            placeholderTextColor={COLORS.faint}
            style={styles.offerInput}
            textAlign="center"
            testID="offer-price"
          />
          <Txt variant="caption" color={COLORS.muted}>ج.م</Txt>
          <Pressable
            onPress={sendOffer}
            disabled={sending}
            style={({ pressed }) => [styles.offerSend, (sending || pressed) && { opacity: 0.85 }]}
            accessibilityRole="button"
            testID="offer-send"
          >
            <Txt variant="caption" color={COLORS.onPrimary}>ابعت السعر</Txt>
          </Pressable>
        </View>
      ) : null}

      <View
        style={[
          styles.composer,
          { paddingBottom: Math.max(insets.bottom, SPACE.md) + keyboardHeight },
        ]}
      >
        <Pressable
          onPress={send}
          disabled={sending || !draft.trim()}
          style={({ pressed }) => [
            styles.sendBtn,
            (sending || !draft.trim()) && { opacity: 0.5 },
            pressed && { opacity: 0.85 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="ابعت"
        >
          <Icon name="send" size={18} color={COLORS.onAccent} />
        </Pressable>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="اكتب رسالتك"
          placeholderTextColor={COLORS.faint}
          style={styles.input}
          textAlign="right"
          multiline
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  offerCard: {
    alignSelf: 'flex-start',
    minWidth: 220,
    padding: SPACE.md,
    borderRadius: RADIUS.lg,
    borderWidth: 1.5,
    borderColor: COLORS.accent,
    backgroundColor: COLORS.card,
  },
  offerCardOn: { borderColor: COLORS.ok },
  offerYes: {
    flex: 1,
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.md,
    paddingVertical: 10,
    alignItems: 'center',
  },
  offerNo: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: RADIUS.md,
    paddingVertical: 10,
    alignItems: 'center',
  },
  offerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.xs,
  },
  offerInput: {
    flex: 1,
    height: 42,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
    color: COLORS.ink,
  },
  offerSend: {
    backgroundColor: COLORS.accent,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACE.md,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACE.lg,
    paddingBottom: SPACE.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  bubble: { maxWidth: '82%', paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm, borderRadius: RADIUS.md },
  bubbleMine: { alignSelf: 'flex-start', backgroundColor: COLORS.orange },
  bubbleTheirs: { alignSelf: 'flex-end', backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.line },
  // A horizontal scroll inside a flex column stretched the chips to a quarter of
  // the screen: the row has to be told it is one row tall.
  quickScroll: { flexGrow: 0, flexShrink: 0, maxHeight: 54 },
  quickRow: {
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.sm,
    gap: SPACE.sm,
    flexDirection: 'row',
    alignItems: 'center',
  },
  quickChip: {
    paddingHorizontal: SPACE.md,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.line,
    backgroundColor: COLORS.surface,
  },
  input: {
    flex: 1,
    maxHeight: 110,
    minHeight: 44,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSunken,
    color: COLORS.ink,
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.sm,
    fontFamily: FONTS.regular,
    fontSize: 14,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.orange,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

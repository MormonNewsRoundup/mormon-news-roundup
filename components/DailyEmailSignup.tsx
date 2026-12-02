import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useTheme } from '@/components/useTheme';
import { serifFamily } from '@/constants/theme';
import {
  dismissDailyEmailPrompt,
  isDailyEmailSubscribed,
  signUpForDailyEmail,
  subscribeDailyEmailChanges,
} from '@/lib/dailyEmail';

type Props = {
  /** "card" is the light prompt on Latest, with a close button. "settings" is the Settings row. */
  variant: 'card' | 'settings';
  /** Card only. Called after the card is closed or the signup finishes. */
  onDone?: () => void;
};

export function DailyEmailSignup({ variant, onDone }: Props) {
  const theme = useTheme();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [alreadySubscribed, setAlreadySubscribed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      void isDailyEmailSubscribed().then((value) => {
        if (!cancelled) setAlreadySubscribed(value);
      });
    };
    refresh();
    const unsubscribe = subscribeDailyEmailChanges(refresh);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const card = variant === 'card';
  const background = card ? theme.header : theme.card;
  const titleColor = card ? theme.gold : theme.text;
  const bodyColor = card ? theme.headerText : theme.muted;

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await signUpForDailyEmail(email);
    setBusy(false);
    if (result.ok) {
      setDone(true);
      setEmail('');
    } else {
      setError(result.message);
    }
  }

  const confirmed = done || alreadySubscribed;

  return (
    <View
      style={[
        styles.box,
        card && styles.cardBox,
        { backgroundColor: background, borderColor: card ? theme.gold : theme.border },
      ]}>
      <View style={styles.titleRow}>
        <Text style={[styles.title, { color: titleColor }]}>Get the daily email</Text>
        {card ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close the daily email offer"
            hitSlop={12}
            onPress={() => {
              void dismissDailyEmailPrompt().then(() => onDone?.());
            }}
            style={styles.close}>
            <Text style={[styles.closeText, { color: theme.gold }]}>✕</Text>
          </Pressable>
        ) : null}
      </View>
      {confirmed ? (
        <Text style={[styles.body, { color: bodyColor }]}>
          {done
            ? 'Almost done. Check your inbox and tap the link in the confirmation email to start getting the top Mormon news each morning.'
            : 'You’re signed up for the top Mormon news each morning. Every email has an unsubscribe link.'}
        </Text>
      ) : (
        <>
          <Text style={[styles.body, { color: bodyColor }]}>
            The top Mormon news stories in your inbox once a day, every morning. Free, and you can
            unsubscribe anytime.
          </Text>
          <View style={styles.formRow}>
            <TextInput
              accessibilityLabel="Email address"
              value={email}
              onChangeText={(value) => {
                setEmail(value);
                if (error) setError(null);
              }}
              placeholder="you@example.com"
              placeholderTextColor={card ? '#9C95B5' : theme.muted}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              keyboardType="email-address"
              textContentType="emailAddress"
              returnKeyType="send"
              editable={!busy}
              onSubmitEditing={() => void submit()}
              style={[
                styles.input,
                {
                  color: card ? '#1D1838' : theme.text,
                  backgroundColor: card ? '#FFFCF7' : theme.background,
                  borderColor: card ? theme.gold : theme.border,
                },
              ]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sign up for the daily email"
              disabled={busy}
              onPress={() => void submit()}
              style={({ pressed }) => [
                styles.button,
                { backgroundColor: card ? theme.gold : theme.header },
                (pressed || busy) && styles.pressed,
              ]}>
              {busy ? (
                <ActivityIndicator color={card ? '#1D1838' : theme.gold} />
              ) : (
                <Text style={[styles.buttonText, { color: card ? '#1D1838' : theme.gold }]}>Sign up</Text>
              )}
            </Pressable>
          </View>
          {error ? <Text style={[styles.error, { color: card ? theme.gold : theme.link }]}>{error}</Text> : null}
        </>
      )}
      {card && done ? (
        <Pressable accessibilityRole="button" onPress={() => onDone?.()} style={styles.doneLink}>
          <Text style={[styles.doneText, { color: theme.gold }]}>Close</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 14,
    gap: 8,
  },
  cardBox: { marginHorizontal: 16, marginBottom: 16, borderWidth: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontFamily: serifFamily, fontSize: 19, fontWeight: '700' },
  close: { minWidth: 32, minHeight: 32, alignItems: 'center', justifyContent: 'center' },
  closeText: { fontSize: 18, fontWeight: '800' },
  body: { fontSize: 14, lineHeight: 20 },
  formRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 16,
  },
  button: {
    minHeight: 44,
    minWidth: 88,
    borderRadius: 10,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontSize: 15, fontWeight: '800' },
  pressed: { opacity: 0.7 },
  error: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
  doneLink: { alignSelf: 'flex-end', minHeight: 32, justifyContent: 'center' },
  doneText: { fontSize: 14, fontWeight: '800' },
});

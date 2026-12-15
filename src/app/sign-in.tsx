import { useStyles, type AppTheme } from '@/shared/theme/context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Link, router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View, type TextInputInstance } from 'react-native';
import { AppText } from '@/shared/ui/AppText';

import { AuthShell } from '@/shared/ui/AuthShell';
import { Button } from '@/shared/ui/Button';
import { FormError } from '@/shared/ui/FormError';
import { TextField } from '@/shared/ui/TextField';
import { useSession } from '@/platform/auth/context';
import { spacing } from '@/shared/theme/theme';


export default function SignInScreen() {
  const styles = useStyles(makeStyles);
  const { signIn } = useSession();
  const passwordRef = useRef<TextInputInstance | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit() {
    if (isSubmitting) {
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      await signIn(email, password);
      router.replace('/');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not sign in. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to your private Orbit account. Everything stays on this device."
    >
      <TextField
        label="Email"
        placeholder="you@example.com"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        editable={!isSubmitting}
      />

      <TextField
        inputRef={passwordRef}
        label="Password"
        placeholder="Your password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={handleSubmit}
        editable={!isSubmitting}
      />

      <FormError message={error} />

      <Button label="Sign in" onPress={handleSubmit} loading={isSubmitting} />

      <View style={styles.footerRule} />

      <View style={styles.footer}>
        <AppText style={styles.footerText}>New here?</AppText>
        <Link href="/sign-up" style={styles.footerLink}>
          Create an account
        </Link>
      </View>

      <View style={styles.noteRow}>
        <Ionicons name="lock-closed-outline" size={13} color={styles.noteIcon.color} />
        <AppText style={styles.note}>
          Local-first · account and sessions stay in SQLite on this phone
        </AppText>
      </View>
    </AuthShell>
  );
}

const makeStyles = ({ colors }: AppTheme) =>
  StyleSheet.create({
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  footerRule: {
    backgroundColor: colors.border,
    height: StyleSheet.hairlineWidth,
    marginTop: spacing.xs,
  },
  footerText: {
    color: colors.textMuted,
    fontSize: 15,
  },
  footerLink: {
    color: colors.accent,
    fontSize: 15,
    fontWeight: '600',
  },
  noteRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.xs + 1,
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  noteIcon: {
    color: colors.textFaint,
  },
  note: {
    color: colors.textFaint,
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 18,
  },
  });

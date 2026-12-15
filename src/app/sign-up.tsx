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
import { MIN_PASSWORD_LENGTH } from '@/platform/auth/auth';
import { spacing } from '@/shared/theme/theme';


export default function SignUpScreen() {
  const styles = useStyles(makeStyles);
  const { signUp } = useSession();
  const emailRef = useRef<TextInputInstance | null>(null);
  const passwordRef = useRef<TextInputInstance | null>(null);
  const confirmRef = useRef<TextInputInstance | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit() {
    if (isSubmitting) {
      return;
    }

    setError(null);

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);

    try {
      await signUp({ name, email, password });
      router.replace('/');
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : 'Could not create your account. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="No cloud, no tracking. Your account is created and encrypted on this phone."
    >
      <TextField
        label="Name"
        placeholder="Your name"
        value={name}
        onChangeText={setName}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        returnKeyType="next"
        onSubmitEditing={() => emailRef.current?.focus()}
        editable={!isSubmitting}
      />

      <TextField
        inputRef={emailRef}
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
        placeholder="Create a password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="next"
        hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        onSubmitEditing={() => confirmRef.current?.focus()}
        editable={!isSubmitting}
      />

      <TextField
        inputRef={confirmRef}
        label="Confirm password"
        placeholder="Repeat your password"
        value={confirmPassword}
        onChangeText={setConfirmPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={handleSubmit}
        editable={!isSubmitting}
      />

      <FormError message={error} />

      <Button label="Create account" onPress={handleSubmit} loading={isSubmitting} />

      <View style={styles.footerRule} />

      <View style={styles.footer}>
        <AppText style={styles.footerText}>Already have an account?</AppText>
        <Link href="/sign-in" style={styles.footerLink}>
          Sign in
        </Link>
      </View>

      <View style={styles.noteRow}>
        <Ionicons name="lock-closed-outline" size={13} color={styles.noteIcon.color} />
        <AppText style={styles.note}>
          Local-first · your account and encryption key stay on this phone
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

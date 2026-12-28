import React, { useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { FormErrorBanner } from '../../components/FormErrorBanner';
import { useAppTheme } from '../../hooks/useAppTheme';
import { pageContentLayout, spacing } from '../../theme/tokens';
import { isFirebaseConfigured } from '../../services/firebaseClient';
import { signInWithEmail, signInWithGoogle } from '../../services/syncService';
import { formatAuthError } from '../../utils/authErrors';
import { validateEmail, validatePassword } from '../../utils/validation';

export default function SignInScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors: themeColors } = useAppTheme();
  const firebaseReady = isFirebaseConfigured();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busyMode, setBusyMode] = useState<'email' | 'google' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  function finishAuth() {
    router.replace('/(tabs)');
  }

  async function handleEmailSignIn() {
    setFormError(null);
    const emailErr = validateEmail(email);
    if (emailErr) {
      setFormError(emailErr);
      Alert.alert('Valid email required', emailErr);
      return;
    }
    const passErr = validatePassword(password, 6);
    if (passErr) {
      setFormError(passErr);
      Alert.alert('Password required', passErr);
      return;
    }

    setBusyMode('email');
    try {
      await signInWithEmail(email.trim(), password);
      finishAuth();
    } catch (err) {
      const msg = formatAuthError(err, 'Unable to sign in.');
      setFormError(msg);
      Alert.alert('Sign In Failed', msg);
    } finally {
      setBusyMode(null);
    }
  }

  async function handleGoogleSignIn() {
    setFormError(null);
    setBusyMode('google');
    try {
      await signInWithGoogle();
      finishAuth();
    } catch (err) {
      const msg = formatAuthError(err, 'Unable to sign in with Google.');
      if (!msg.toLowerCase().includes('cancelled')) {
        setFormError(msg);
        Alert.alert('Google Sign-In Failed', msg);
      }
    } finally {
      setBusyMode(null);
    }
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: themeColors.bg }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingTop: Math.max(24, insets.top + 16),
            paddingBottom: Math.max(32, insets.bottom + 16),
          },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View
          style={[
            styles.heroCard,
            {
              backgroundColor: themeColors.heroBg,
              borderColor: themeColors.border,
              borderWidth: 1,
              paddingTop: 0,
              overflow: 'hidden',
            },
          ]}
        >
          <View
            style={{
              height: 4,
              backgroundColor: themeColors.accent,
              marginHorizontal: -20,
              marginBottom: 18,
            }}
          />
          <View style={styles.brandRow}>
            <View style={styles.logoBadge}>
              <Image
                source={require('../../../assets/images/spendcare-logo.png')}
                style={styles.logoImg}
                resizeMode="contain"
              />
            </View>
            <View style={styles.brandTextCol}>
              <Text style={[styles.heroEyebrow, { color: themeColors.accentStrong }]}>
                SPENDCARE
              </Text>
              <Text style={[styles.heroTitle, { color: themeColors.text }]}>Welcome Back</Text>
            </View>
          </View>
          <Text style={[styles.heroSub, { color: themeColors.textSecondary }]}>
            Sign in to access your expenses, recurring bills, splits, and cloud sync. An account is required to continue.
          </Text>
        </View>

        {!firebaseReady ? (
          <View style={styles.warnCard}>
            <Text style={styles.warnText}>
              Firebase SDK keys are not configured yet. Add EXPO_PUBLIC_FIREBASE_* values in
              .env to enable cloud sign-in.
            </Text>
          </View>
        ) : null}

        <View
          style={[
            styles.card,
            { backgroundColor: themeColors.surface, borderColor: themeColors.border },
          ]}
        >
          <FormErrorBanner message={formError} />
          <Text style={[styles.label, { color: themeColors.textSecondary }]}>Email</Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: themeColors.surfaceMuted,
                borderColor: themeColors.borderStrong,
                color: themeColors.text,
              },
            ]}
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={themeColors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            editable={busyMode === null}
          />

          <Text style={[styles.label, { color: themeColors.textSecondary }]}>Password</Text>
          <View
            style={[
              styles.passwordWrap,
              {
                backgroundColor: themeColors.surfaceMuted,
                borderColor: themeColors.borderStrong,
              },
            ]}
          >
            <TextInput
              style={[styles.passwordInput, { color: themeColors.text }]}
              value={password}
              onChangeText={setPassword}
              placeholder="Enter password"
              placeholderTextColor={themeColors.textMuted}
              secureTextEntry={!showPassword}
              textContentType="password"
              editable={busyMode === null}
            />
            <Pressable
              style={styles.togglePassBtn}
              onPress={() => setShowPassword((prev) => !prev)}
            >
              <Text style={[styles.togglePassText, { color: themeColors.accentStrong }]}>
                {showPassword ? 'Hide' : 'Show'}
              </Text>
            </Pressable>
          </View>

          <Pressable
            style={[
              styles.primaryBtn,
              { backgroundColor: themeColors.accent },
              (busyMode !== null || !firebaseReady) && styles.btnDisabled,
            ]}
            disabled={busyMode !== null || !firebaseReady}
            onPress={handleEmailSignIn}
          >
            <Text style={[styles.primaryBtnText, { color: themeColors.textOnDark }]}>
              {busyMode === 'email' ? 'Signing In...' : 'Sign In'}
            </Text>
          </Pressable>

          <View style={styles.dividerRow}>
            <View style={[styles.dividerLine, { backgroundColor: themeColors.border }]} />
            <Text style={[styles.dividerText, { color: themeColors.textMuted }]}>or</Text>
            <View style={[styles.dividerLine, { backgroundColor: themeColors.border }]} />
          </View>

          <Pressable
            style={[
              styles.googleBtn,
              {
                backgroundColor: themeColors.surfaceMuted,
                borderColor: themeColors.borderStrong,
              },
              (busyMode !== null || !firebaseReady) && styles.btnDisabled,
            ]}
            disabled={busyMode !== null || !firebaseReady}
            onPress={handleGoogleSignIn}
          >
            <Text style={styles.googleBadge}>G</Text>
            <Text style={[styles.googleBtnText, { color: themeColors.text }]}>
              {busyMode === 'google' ? 'Connecting Google...' : 'Continue with Google'}
            </Text>
          </Pressable>

          <Pressable
            style={[
              styles.googleBtn,
              {
                marginTop: 10,
                backgroundColor: themeColors.surfaceMuted,
                borderColor: themeColors.borderStrong,
              },
              (busyMode !== null || !firebaseReady) && styles.btnDisabled,
            ]}
            disabled={busyMode !== null || !firebaseReady}
            onPress={() => router.replace('/auth/phone-login')}
          >
            <Ionicons name="call-outline" size={18} color={themeColors.accentStrong} />
            <Text style={[styles.googleBtnText, { color: themeColors.text }]}>
              Continue with Phone (OTP)
            </Text>
          </Pressable>
        </View>

        <Pressable
          style={styles.footerLinkBtn}
          disabled={busyMode !== null}
          onPress={() => router.replace('/auth/sign-up')}
        >
          <Text style={[styles.footerLinkText, { color: themeColors.accentStrong }]}>
            Don&apos;t have an account? Create Account
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  scrollContent: { padding: spacing.lg, ...pageContentLayout },
  heroCard: {
    backgroundColor: '#0F172A',
    borderRadius: 18,
    padding: 20,
    marginBottom: 16,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  logoBadge: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImg: {
    width: 56,
    height: 56,
  },
  brandTextCol: {
    flex: 1,
  },
  heroEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: '#5EEAD4',
    letterSpacing: 0.8,
    marginBottom: 2,
  },
  heroTitle: { fontSize: 24, fontWeight: '800', color: '#FFFFFF' },
  heroSub: { fontSize: 13, color: '#CBD5E1', marginTop: 6, lineHeight: 19 },
  warnCard: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FDE68A',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  warnText: { fontSize: 12, color: '#92400E', lineHeight: 17 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  label: { fontSize: 12, fontWeight: '700', color: '#334155', marginBottom: 6 },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 15,
    color: '#0F172A',
    marginBottom: 14,
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 10,
    marginBottom: 18,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 15,
    color: '#0F172A',
  },
  togglePassBtn: { paddingHorizontal: 14, paddingVertical: 10 },
  togglePassText: { fontSize: 12, fontWeight: '700', color: '#0D9488' },
  primaryBtn: {
    backgroundColor: '#0F172A',
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  btnDisabled: { opacity: 0.55 },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 16,
    gap: 10,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: '#E2E8F0' },
  dividerText: { fontSize: 12, fontWeight: '600', color: '#94A3B8' },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingVertical: 13,
  },
  googleBadge: { fontSize: 16, fontWeight: '800', color: '#EA4335' },
  googleBtnText: { fontSize: 15, fontWeight: '700', color: '#0F172A' },
  footerLinkBtn: { paddingVertical: 18, alignItems: 'center' },
  footerLinkText: { fontSize: 14, fontWeight: '700', color: '#0D9488' },
});

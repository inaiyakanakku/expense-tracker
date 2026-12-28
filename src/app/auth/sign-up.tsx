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
import { FormErrorBanner } from '../../components/FormErrorBanner';
import { CurrencyCode, SUPPORTED_CURRENCIES } from '../../constants/currencies';
import { useAppTheme } from '../../hooks/useAppTheme';
import { pageContentLayout, spacing } from '../../theme/tokens';
import { isFirebaseConfigured } from '../../services/firebaseClient';
import { signInWithGoogle, signUpWithProfile } from '../../services/syncService';
import { formatAuthError } from '../../utils/authErrors';
import { getActiveCurrencyCode } from '../../utils/money';
import {
  validateBoundedText,
  validateEmail,
  validateMobile,
  validatePassword,
} from '../../utils/validation';

export default function SignUpScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors: themeColors } = useAppTheme();
  const firebaseReady = isFirebaseConfigured();

  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [currency, setCurrency] = useState<CurrencyCode>(() => getActiveCurrencyCode());
  const [busyMode, setBusyMode] = useState<'email' | 'google' | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  function finishAuth() {
    router.replace('/(tabs)');
  }

  async function handleSignUp() {
    setFormError(null);
    const nameErr = validateBoundedText(name, 'Full name', { required: true, min: 2, max: 120 });
    if (nameErr) {
      setFormError(nameErr);
      Alert.alert('Name required', nameErr);
      return;
    }
    const mobileErr = validateMobile(mobile, true);
    if (mobileErr) {
      setFormError(mobileErr);
      Alert.alert('Mobile required', mobileErr);
      return;
    }
    const emailErr = validateEmail(email);
    if (emailErr) {
      setFormError(emailErr);
      Alert.alert('Valid email required', emailErr);
      return;
    }
    const passErr = validatePassword(password, 6);
    if (passErr) {
      setFormError(passErr);
      Alert.alert('Weak password', passErr);
      return;
    }

    setBusyMode('email');
    try {
      await signUpWithProfile({
        name: name.trim(),
        mobile: mobile.trim(),
        email: email.trim(),
        password,
        currency,
      });
      finishAuth();
    } catch (err) {
      const msg = formatAuthError(err, 'Unable to create account.');
      setFormError(msg);
      Alert.alert('Sign Up Failed', msg);
    } finally {
      setBusyMode(null);
    }
  }

  async function handleGoogleSignUp() {
    setFormError(null);
    const mobileErr = validateMobile(mobile, false);
    if (mobileErr) {
      setFormError(mobileErr);
      Alert.alert('Invalid mobile', mobileErr);
      return;
    }
    setBusyMode('google');
    try {
      await signInWithGoogle({
        currency,
        mobile: mobile.trim() || undefined,
      });
      finishAuth();
    } catch (err) {
      const msg = formatAuthError(err, 'Unable to sign up with Google.');
      if (!msg.toLowerCase().includes('cancelled')) {
        setFormError(msg);
        Alert.alert('Google Sign-Up Failed', msg);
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
              <Text style={[styles.heroTitle, { color: themeColors.text }]}>Get Started</Text>
            </View>
          </View>
          <Text style={[styles.heroSub, { color: themeColors.textSecondary }]}>
            Create your account to start tracking expenses, splits, EMIs, and syncing across devices.
          </Text>
        </View>

        {!firebaseReady ? (
          <View style={styles.warnCard}>
            <Text style={styles.warnText}>
              Firebase SDK keys are not configured yet. Add EXPO_PUBLIC_FIREBASE_* values in
              .env to enable account registration.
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
          <Text style={[styles.label, { color: themeColors.textSecondary }]}>Full Name</Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: themeColors.surfaceMuted,
                borderColor: themeColors.borderStrong,
                color: themeColors.text,
              },
            ]}
            value={name}
            onChangeText={setName}
            placeholder="e.g., Aarav Sharma"
            placeholderTextColor={themeColors.textMuted}
            autoCapitalize="words"
            textContentType="name"
            editable={busyMode === null}
          />

          <Text style={[styles.label, { color: themeColors.textSecondary }]}>Mobile Number</Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: themeColors.surfaceMuted,
                borderColor: themeColors.borderStrong,
                color: themeColors.text,
              },
            ]}
            value={mobile}
            onChangeText={setMobile}
            placeholder="e.g., +91 98765 43210"
            placeholderTextColor={themeColors.textMuted}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            editable={busyMode === null}
          />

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
              placeholder="Minimum 6 characters"
              placeholderTextColor={themeColors.textMuted}
              secureTextEntry={!showPassword}
              textContentType="newPassword"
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

          <Text style={[styles.label, { color: themeColors.textSecondary }]}>
            Preferred Currency
          </Text>
          <View style={styles.currencyWrap}>
            {SUPPORTED_CURRENCIES.map((item) => {
              const selected = currency === item.code;
              return (
                <Pressable
                  key={item.code}
                  style={[
                    styles.currencyChip,
                    {
                      backgroundColor: selected
                        ? themeColors.accent
                        : themeColors.surfaceMuted,
                      borderColor: selected
                        ? themeColors.accent
                        : themeColors.borderStrong,
                    },
                  ]}
                  disabled={busyMode !== null}
                  onPress={() => setCurrency(item.code)}
                >
                  <Text
                    style={[
                      styles.currencyChipText,
                      {
                        color: selected ? themeColors.textOnDark : themeColors.text,
                        fontWeight: selected ? '700' : '600',
                      },
                    ]}
                  >
                    {item.code} ({item.symbol.trim()})
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            style={[
              styles.primaryBtn,
              { backgroundColor: themeColors.accent },
              (busyMode !== null || !firebaseReady) && styles.btnDisabled,
            ]}
            disabled={busyMode !== null || !firebaseReady}
            onPress={handleSignUp}
          >
            <Text style={[styles.primaryBtnText, { color: themeColors.textOnDark }]}>
              {busyMode === 'email' ? 'Creating Account...' : 'Create Account'}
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
            onPress={handleGoogleSignUp}
          >
            <Text style={styles.googleBadge}>G</Text>
            <Text style={[styles.googleBtnText, { color: themeColors.text }]}>
              {busyMode === 'google' ? 'Connecting Google...' : 'Sign Up with Google'}
            </Text>
          </Pressable>
        </View>

        <Pressable
          style={styles.footerLinkBtn}
          disabled={busyMode !== null}
          onPress={() => router.replace('/auth/sign-in')}
        >
          <Text style={[styles.footerLinkText, { color: themeColors.accentStrong }]}>
            Already have an account? Sign In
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
    paddingVertical: 11,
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
    marginBottom: 14,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: '#0F172A',
  },
  togglePassBtn: { paddingHorizontal: 14, paddingVertical: 10 },
  togglePassText: { fontSize: 12, fontWeight: '700', color: '#0D9488' },
  currencyWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 18,
  },
  currencyChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  currencyChipActive: {
    backgroundColor: '#0F172A',
    borderColor: '#0F172A',
  },
  currencyChipText: { fontSize: 12, fontWeight: '600', color: '#334155' },
  currencyChipTextActive: { color: '#FFFFFF', fontWeight: '700' },
  primaryBtn: {
    backgroundColor: '#0D9488',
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

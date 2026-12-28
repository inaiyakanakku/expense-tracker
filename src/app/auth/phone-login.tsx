import React, { useEffect, useState } from 'react';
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
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FormErrorBanner } from '../../components/FormErrorBanner';
import { useAppTheme } from '../../hooks/useAppTheme';
import { isFirebaseConfigured } from '../../services/firebaseClient';
import {
  clearPendingPhoneOtp,
  normalizePhoneToE164,
  requestPhoneOtp,
  verifyPhoneOtp,
} from '../../services/phoneAuth';
import { pageContentLayout, spacing } from '../../theme/tokens';
import { formatAuthError } from '../../utils/authErrors';

const RESEND_SECONDS = 30;
const RECAPTCHA_ID = 'spendcare-recaptcha';

export default function PhoneLoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors: themeColors } = useAppTheme();
  const firebaseReady = isFirebaseConfigured();

  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [normalizedPhone, setNormalizedPhone] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [resendLeft, setResendLeft] = useState(0);

  useEffect(() => {
    return () => {
      clearPendingPhoneOtp();
    };
  }, []);

  useEffect(() => {
    if (resendLeft <= 0) return;
    const t = setTimeout(() => setResendLeft((v) => Math.max(0, v - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendLeft]);

  async function handleSendOtp() {
    setFormError(null);
    setInfoMsg(null);
    const e164 = normalizePhoneToE164(phoneInput);
    if (!e164) {
      const msg = 'Enter a valid mobile number (e.g., +91 98765 43210 or 10-digit number).';
      setFormError(msg);
      return;
    }

    setBusy(true);
    try {
      const res = await requestPhoneOtp(e164, RECAPTCHA_ID);
      setNormalizedPhone(res.phoneE164);
      setInfoMsg(res.message);
      if (res.mode === 'firebase_web') {
        setStep('otp');
        setResendLeft(RESEND_SECONDS);
      }
    } catch (err) {
      const msg = formatAuthError(err, 'Unable to verify phone number.');
      setFormError(msg);
      Alert.alert('OTP Error', msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp() {
    setFormError(null);
    const digits = otpInput.replace(/\D/g, '');
    if (digits.length !== 6) {
      setFormError('Enter the 6-digit OTP code.');
      return;
    }
    setBusy(true);
    try {
      await verifyPhoneOtp(digits);
      router.replace('/(tabs)');
    } catch (err) {
      const msg = formatAuthError(err, 'Invalid OTP code. Please try again.');
      setFormError(msg);
      Alert.alert('Verification Failed', msg);
    } finally {
      setBusy(false);
    }
  }

  function handleChangePhone() {
    clearPendingPhoneOtp();
    setStep('phone');
    setOtpInput('');
    setFormError(null);
    setInfoMsg(null);
    setResendLeft(0);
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
              <Text style={[styles.heroTitle, { color: themeColors.text }]}>
                {step === 'phone' ? 'Phone Sign In' : 'Verify OTP'}
              </Text>
            </View>
          </View>
          <Text style={[styles.heroSub, { color: themeColors.textSecondary }]}>
            {step === 'phone'
              ? 'We check if your number is registered in our database before sending an SMS OTP.'
              : `Enter the 6-digit code sent to ${normalizedPhone}.`}
          </Text>
        </View>

        {!firebaseReady ? (
          <View style={styles.warnCard}>
            <Text style={styles.warnText}>
              Firebase SDK keys are not configured yet. Add EXPO_PUBLIC_FIREBASE_* values in
              .env to enable phone verification.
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

          {infoMsg ? (
            <View
              style={[
                styles.infoBanner,
                { backgroundColor: themeColors.accentSoft, borderColor: themeColors.accent },
              ]}
            >
              <Text style={[styles.infoText, { color: themeColors.accentStrong }]}>{infoMsg}</Text>
            </View>
          ) : null}

          {step === 'phone' ? (
            <>
              <Text style={[styles.label, { color: themeColors.textSecondary }]}>
                Registered Mobile Number
              </Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: themeColors.surfaceMuted,
                    borderColor: themeColors.borderStrong,
                    color: themeColors.text,
                  },
                ]}
                value={phoneInput}
                onChangeText={setPhoneInput}
                placeholder="e.g., +91 98765 43210"
                placeholderTextColor={themeColors.textMuted}
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                editable={!busy}
              />

              <Pressable
                style={[
                  styles.primaryBtn,
                  { backgroundColor: themeColors.accent },
                  (busy || !firebaseReady) && styles.btnDisabled,
                ]}
                disabled={busy || !firebaseReady}
                onPress={handleSendOtp}
              >
                <Text style={[styles.primaryBtnText, { color: themeColors.textOnDark }]}>
                  {busy ? 'Checking & Sending...' : 'Verify & Send OTP'}
                </Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={[styles.label, { color: themeColors.textSecondary }]}>
                6-Digit OTP Code
              </Text>
              <TextInput
                style={[
                  styles.input,
                  styles.otpInput,
                  {
                    backgroundColor: themeColors.surfaceMuted,
                    borderColor: themeColors.borderStrong,
                    color: themeColors.text,
                  },
                ]}
                value={otpInput}
                onChangeText={(t) => setOtpInput(t.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                placeholderTextColor={themeColors.textMuted}
                keyboardType="number-pad"
                maxLength={6}
                textContentType="oneTimeCode"
                editable={!busy}
              />

              <Pressable
                style={[
                  styles.primaryBtn,
                  { backgroundColor: themeColors.accent },
                  busy && styles.btnDisabled,
                ]}
                disabled={busy}
                onPress={handleVerifyOtp}
              >
                <Text style={[styles.primaryBtnText, { color: themeColors.textOnDark }]}>
                  {busy ? 'Verifying...' : 'Verify & Sign In'}
                </Text>
              </Pressable>

              <View style={styles.otpActionsRow}>
                <Pressable disabled={busy} onPress={handleChangePhone}>
                  <Text style={[styles.linkText, { color: themeColors.textSecondary }]}>
                    Change Number
                  </Text>
                </Pressable>
                <Pressable
                  disabled={busy || resendLeft > 0}
                  onPress={handleSendOtp}
                >
                  <Text
                    style={[
                      styles.linkText,
                      {
                        color:
                          resendLeft > 0 ? themeColors.textMuted : themeColors.accentStrong,
                      },
                    ]}
                  >
                    {resendLeft > 0 ? `Resend in ${resendLeft}s` : 'Resend OTP'}
                  </Text>
                </Pressable>
              </View>
            </>
          )}

          {Platform.OS === 'web' ? <View nativeID={RECAPTCHA_ID} /> : null}
        </View>

        <Pressable
          style={styles.backBtn}
          disabled={busy}
          onPress={() => router.replace('/auth/sign-in')}
        >
          <Ionicons name="arrow-back" size={16} color={themeColors.accentStrong} />
          <Text style={[styles.backBtnText, { color: themeColors.accentStrong }]}>
            Back to Email / Google Sign In
          </Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { padding: spacing.lg, ...pageContentLayout },
  heroCard: {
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
    letterSpacing: 0.8,
    marginBottom: 2,
  },
  heroTitle: { fontSize: 24, fontWeight: '800' },
  heroSub: { fontSize: 13, marginTop: 6, lineHeight: 19 },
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
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
  },
  infoBanner: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  infoText: { fontSize: 12, fontWeight: '600', lineHeight: 17 },
  label: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 15,
    marginBottom: 16,
  },
  otpInput: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 8,
    textAlign: 'center',
  },
  primaryBtn: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnText: { fontSize: 15, fontWeight: '700' },
  btnDisabled: { opacity: 0.55 },
  otpActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 14,
  },
  linkText: { fontSize: 13, fontWeight: '700' },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 18,
  },
  backBtnText: { fontSize: 14, fontWeight: '700' },
});

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Font from 'expo-font';
import * as Notifications from 'expo-notifications';
import { onAuthStateChanged } from 'firebase/auth';
import { getDb } from '../db/client';
import { seedDefaultCategories } from '../db/seed';
import { useAppTheme } from '../hooks/useAppTheme';
import { getFirebaseAuth, isFirebaseConfigured } from '../services/firebaseClient';
import { reconcileUpcomingSchedulesSweep } from '../services/reconcileSweep';
import {
  loadSavedCurrencyPreference,
  loadSavedThemePreference,
  startSyncListeners,
  syncNow,
} from '../services/syncService';
import { loadSavedThemePresetPreference } from '../services/themePreference';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export default function RootLayout() {
  const router = useRouter();
  const segments = useSegments();
  const theme = useAppTheme();
  const [isReady, setIsReady] = useState(false);
  const [authChecked, setAuthChecked] = useState(() => !isFirebaseConfigured());
  const [currentUid, setCurrentUid] = useState<string | null>(null);
  const [bootError, setBootError] = useState<string | null>(null);
  const lastHandledResponseId = useRef<string | null>(null);
  const currentUidRef = useRef<string | null>(null);

  useEffect(() => {
    currentUidRef.current = currentUid;
  }, [currentUid]);

  const routeFromNotificationResponse = useCallback(
    (response: Notifications.NotificationResponse | null) => {
      if (!response || !currentUidRef.current) return;

      const identifier = response.notification.request.identifier;
      if (lastHandledResponseId.current === identifier) return;
      lastHandledResponseId.current = identifier;

      const data = response.notification.request.content.data as
        | {
            type?: string;
            assetId?: string;
            scheduleId?: string;
          }
        | undefined;

      if (data?.assetId) {
        router.push({
          pathname: '/expense/add',
          params: {
            preselectedAssetId: data.assetId,
            ...(data.scheduleId ? { preselectedScheduleId: data.scheduleId } : {}),
          },
        });
      }
    },
    [router]
  );

  const initializeLedger = useCallback(
    async (allowMemoryFallback = false) => {
      try {
        await Promise.all([
          Font.loadAsync(Ionicons.font).catch(() => {}),
          getDb({ allowMemoryFallback }),
        ]);
        await seedDefaultCategories();
        await Promise.all([
          loadSavedCurrencyPreference(),
          loadSavedThemePreference(),
          loadSavedThemePresetPreference().catch(() => {}),
        ]);
        setIsReady(true);

        if (Platform.OS !== 'web') {
          reconcileUpcomingSchedulesSweep(90).catch(() => {});
          const initialResponse = await Notifications.getLastNotificationResponseAsync();
          if (initialResponse) {
            setTimeout(() => routeFromNotificationResponse(initialResponse), 100);
          }
        }
      } catch (err) {
        setBootError(err instanceof Error ? err.message : 'Failed to initialize local database.');
      }
    },
    [routeFromNotificationResponse]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      if (active) {
        await initializeLedger(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [initializeLedger]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      routeFromNotificationResponse(response);
    });
    return () => subscription.remove();
  }, [routeFromNotificationResponse]);

  useEffect(() => {
    if (!isReady || !isFirebaseConfigured()) return;
    let unsubscribe: (() => void) | null = null;
    try {
      unsubscribe = onAuthStateChanged(getFirebaseAuth(), (user) => {
        currentUidRef.current = user?.uid ?? null;
        setCurrentUid(user?.uid ?? null);
        setAuthChecked(true);
      });
    } catch {
      queueMicrotask(() => {
        setCurrentUid(null);
        setAuthChecked(true);
      });
    }
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [isReady]);

  useEffect(() => {
    if (!isReady || !authChecked) return;
    const inAuthGroup = segments[0] === 'auth';
    if (!currentUid && !inAuthGroup) {
      router.replace('/auth/sign-in');
    } else if (currentUid && inAuthGroup) {
      router.replace('/(tabs)');
    }
  }, [authChecked, currentUid, isReady, router, segments]);

  useEffect(() => {
    if (!isReady) return;
    const stopSyncListeners = startSyncListeners();
    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        if (Platform.OS !== 'web') {
          reconcileUpcomingSchedulesSweep(90).catch(() => {});
        }
        void syncNow('app_active');
      }
    });
    return () => {
      stopSyncListeners();
      appStateSub.remove();
    };
  }, [isReady]);

  if (bootError) {
    const isOpfsLock =
      bootError.includes('createSyncAccessHandle') ||
      bootError.includes('AccessHandlePoolVFS') ||
      bootError.includes('Access Handles');

    return (
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>
          {isOpfsLock ? 'Database Open in Another Tab' : 'Startup Error'}
        </Text>
        <Text style={styles.errorBody}>
          {isOpfsLock
            ? 'Another browser tab is currently using the local SQLite database. Close any other tab for this app and tap Retry, or continue in temporary memory mode.'
            : bootError}
        </Text>
        <View style={styles.errorActions}>
          <Pressable
            style={styles.retryBtn}
            onPress={() => {
              setBootError(null);
              void initializeLedger(false);
            }}
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </Pressable>
          {isOpfsLock && Platform.OS === 'web' ? (
            <Pressable
              style={styles.fallbackBtn}
              onPress={() => {
                setBootError(null);
                void initializeLedger(true);
              }}
            >
              <Text style={styles.fallbackBtnText}>Use Temporary Memory Mode</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    );
  }

  if (!isReady || !authChecked) {
    return (
      <View style={styles.centered}>
        <View style={styles.splashLogoWrap}>
          <Image
            source={require('../../assets/images/spendcare-logo.png')}
            style={styles.splashLogo}
            resizeMode="contain"
          />
        </View>
        <Text style={styles.splashBrand}>SpendCare</Text>
        <ActivityIndicator size="small" color="#0D9488" style={{ marginTop: 14 }} />
        <Text style={styles.loadingText}>Preparing your ledger...</Text>
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: theme.colors.surface },
        headerTintColor: theme.colors.text,
        headerTitleStyle: { fontWeight: '700' },
        contentStyle: { backgroundColor: theme.colors.bg },
        headerLeft: ({ canGoBack }) => (
          <Pressable
            accessibilityLabel="Go back"
            style={styles.headerBackBtn}
            onPress={() => {
              if (canGoBack || router.canGoBack()) {
                router.back();
              } else {
                router.replace('/(tabs)');
              }
            }}
          >
            <Ionicons name="arrow-back" size={22} color={theme.colors.text} />
          </Pressable>
        ),
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen
        name="expense/add"
        options={{
          title: 'Add Expense',
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="asset/new"
        options={{
          title: 'Add Vehicle or Appliance',
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="asset/schedule-new"
        options={{
          title: 'Add Custom Schedule',
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="asset/edit"
        options={{
          title: 'Edit Asset',
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="asset/[id]"
        options={{
          title: 'Asset History',
        }}
      />
      <Stack.Screen
        name="auth/sign-in"
        options={{
          title: 'Sign In',
          headerShown: false,
          gestureEnabled: false,
          animation: 'fade',
        }}
      />
      <Stack.Screen
        name="auth/sign-up"
        options={{
          title: 'Create Account',
          headerShown: false,
          gestureEnabled: false,
          animation: 'fade',
        }}
      />
      <Stack.Screen
        name="auth/phone-login"
        options={{
          title: 'Phone Sign In',
          headerShown: false,
          gestureEnabled: false,
          animation: 'fade',
        }}
      />
      <Stack.Screen
        name="settings"
        options={{
          title: 'Settings',
          presentation: 'modal',
        }}
      />
    </Stack>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    fontWeight: '600',
    color: '#475569',
  },
  errorTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#991B1B',
    marginBottom: 6,
  },
  errorBody: {
    fontSize: 13,
    color: '#7F1D1D',
    textAlign: 'center',
    maxWidth: 420,
    lineHeight: 19,
  },
  errorActions: {
    marginTop: 16,
    gap: 10,
    alignItems: 'center',
  },
  retryBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 10,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  fallbackBtn: {
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  fallbackBtnText: {
    color: '#0F172A',
    fontSize: 13,
    fontWeight: '600',
  },
  splashLogoWrap: {
    width: 96,
    height: 96,
    borderRadius: 24,
    backgroundColor: '#F2F7FF',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
    marginBottom: 12,
  },
  splashLogo: {
    width: 76,
    height: 76,
  },
  splashBrand: {
    fontSize: 24,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  headerBackBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginRight: 6,
  },
});

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Platform, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { getDb } from '../db/client';
import { seedDefaultCategories } from '../db/seed';
import { useAppTheme } from '../hooks/useAppTheme';
import { reconcileUpcomingSchedulesSweep } from '../services/reconcileSweep';
import {
  loadSavedCurrencyPreference,
  loadSavedThemePreference,
  startSyncListeners,
  syncNow,
} from '../services/syncService';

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
  const theme = useAppTheme();
  const [isReady, setIsReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const lastHandledResponseId = useRef<string | null>(null);

  const routeFromNotificationResponse = useCallback(
    (response: Notifications.NotificationResponse | null) => {
      if (!response) return;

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

  useEffect(() => {
    let active = true;

    (async () => {
      try {
        await getDb();
        await seedDefaultCategories();
        await Promise.all([loadSavedCurrencyPreference(), loadSavedThemePreference()]);

        if (!active) return;
        setIsReady(true);

        if (Platform.OS !== 'web') {
          reconcileUpcomingSchedulesSweep(90).catch(() => {});
          const initialResponse = await Notifications.getLastNotificationResponseAsync();
          if (active && initialResponse) {
            setTimeout(() => routeFromNotificationResponse(initialResponse), 100);
          }
        }
      } catch (err) {
        if (!active) return;
        setBootError(err instanceof Error ? err.message : 'Failed to initialize local database.');
      }
    })();

    return () => {
      active = false;
    };
  }, [routeFromNotificationResponse]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      routeFromNotificationResponse(response);
    });
    return () => subscription.remove();
  }, [routeFromNotificationResponse]);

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
    return (
      <View style={styles.centered}>
        <Text style={styles.errorTitle}>Startup Error</Text>
        <Text style={styles.errorBody}>{bootError}</Text>
      </View>
    );
  }

  if (!isReady) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#0D9488" />
        <Text style={styles.loadingText}>Preparing ledger...</Text>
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
          presentation: 'modal',
        }}
      />
      <Stack.Screen
        name="auth/sign-up"
        options={{
          title: 'Create Account',
          presentation: 'modal',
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
  },
});

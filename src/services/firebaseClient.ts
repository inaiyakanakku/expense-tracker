import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { FirebaseApp, FirebaseOptions, getApp, getApps, initializeApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import { Auth, Persistence, getAuth, initializeAuth } from 'firebase/auth';
import { Firestore, getFirestore } from 'firebase/firestore';

function readFirebaseOptions(): FirebaseOptions {
  const extra = (Constants.expoConfig?.extra as { firebase?: Partial<FirebaseOptions> } | undefined)
    ?.firebase;

  return {
    apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? extra?.apiKey ?? '',
    authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? extra?.authDomain ?? '',
    projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? extra?.projectId ?? '',
    storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? extra?.storageBucket ?? '',
    messagingSenderId:
      process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? extra?.messagingSenderId ?? '',
    appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? extra?.appId ?? '',
  };
}

export function isFirebaseConfigured(): boolean {
  const opts = readFirebaseOptions();
  return Boolean(opts.apiKey && opts.projectId && opts.appId);
}

export function getGoogleWebClientId(): string {
  const extra = (
    Constants.expoConfig?.extra as { googleWebClientId?: string } | undefined
  )?.googleWebClientId;
  return (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? extra ?? '').trim();
}

export function isGoogleSignInConfigured(): boolean {
  return Boolean(getGoogleWebClientId());
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) return cachedApp;
  if (!isFirebaseConfigured()) {
    throw new Error(
      'Firebase web SDK config is not set. Add EXPO_PUBLIC_FIREBASE_* values in .env.'
    );
  }
  const opts = readFirebaseOptions();
  cachedApp = getApps().length > 0 ? getApp() : initializeApp(opts);
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  const app = getFirebaseApp();

  if (Platform.OS === 'web') {
    cachedAuth = getAuth(app);
    return cachedAuth;
  }

  try {
    const rnModule = FirebaseAuth as unknown as {
      getReactNativePersistence?: (storage: typeof AsyncStorage) => Persistence;
    };
    if (typeof rnModule.getReactNativePersistence === 'function') {
      cachedAuth = initializeAuth(app, {
        persistence: rnModule.getReactNativePersistence(AsyncStorage),
      });
    } else {
      cachedAuth = getAuth(app);
    }
  } catch {
    cachedAuth = getAuth(app);
  }

  return cachedAuth;
}

export function getFirestoreDb(): Firestore {
  if (cachedDb) return cachedDb;
  cachedDb = getFirestore(getFirebaseApp());
  return cachedDb;
}

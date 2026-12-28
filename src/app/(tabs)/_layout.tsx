import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../../hooks/useAppTheme';
import { radii } from '../../theme/tokens';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

function TabIcon({
  focused,
  activeName,
  inactiveName,
}: {
  focused: boolean;
  activeName: IoniconName;
  inactiveName: IoniconName;
}) {
  const { colors } = useAppTheme();
  return (
    <View
      style={[
        styles.iconWrap,
        focused && { backgroundColor: colors.accentSoft },
      ]}
    >
      <Ionicons
        name={focused ? activeName : inactiveName}
        size={21}
        color={focused ? colors.accentStrong : colors.textMuted}
      />
    </View>
  );
}

function BrandHeaderTitle({ title }: { title: string }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.brandHeader}>
      <View style={styles.logoBadge}>
        <Image
          source={require('../../../assets/images/spendcare-logo.png')}
          style={styles.logoImg}
          resizeMode="contain"
        />
      </View>
      <Text style={[styles.brandHeaderText, { color: colors.text }]}>{title}</Text>
    </View>
  );
}

export default function TabsLayout() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();

  return (
    <Tabs
      screenOptions={{
        headerStyle: {
          backgroundColor: colors.surface,
          height: 64 + insets.top,
        },
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: '800', fontSize: 20 },
        headerShadowVisible: false,
        headerRight: () => (
          <Pressable
            accessibilityLabel="Open Settings"
            style={styles.settingsBtn}
            onPress={() => router.push('/settings')}
          >
            <Ionicons name="settings-outline" size={21} color={colors.text} />
          </Pressable>
        ),
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 66 + insets.bottom,
          paddingBottom: Math.max(8, insets.bottom),
          paddingTop: 6,
        },
        tabBarItemStyle: {
          paddingVertical: 2,
        },
        tabBarIconStyle: {
          marginBottom: 2,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'SpendCare',
          headerTitle: () => <BrandHeaderTitle title="SpendCare" />,
          tabBarLabel: 'Ledger',
          tabBarIcon: ({ focused }) => (
            <TabIcon focused={focused} activeName="wallet" inactiveName="wallet-outline" />
          ),
        }}
      />
      <Tabs.Screen
        name="plan"
        options={{
          title: 'Plan',
          headerTitle: () => <BrandHeaderTitle title="Plan" />,
          tabBarLabel: 'Plan',
          tabBarIcon: ({ focused }) => (
            <TabIcon
              focused={focused}
              activeName="calendar"
              inactiveName="calendar-outline"
            />
          ),
        }}
      />
      <Tabs.Screen
        name="splits"
        options={{
          href: null,
          title: 'Splits & Dues',
          headerTitle: () => <BrandHeaderTitle title="Splits & Dues" />,
          tabBarLabel: 'Splits',
          tabBarIcon: ({ focused }) => (
            <TabIcon
              focused={focused}
              activeName="people"
              inactiveName="people-outline"
            />
          ),
        }}
      />
      <Tabs.Screen
        name="assets"
        options={{
          title: 'Assets',
          headerTitle: () => <BrandHeaderTitle title="Assets" />,
          tabBarLabel: 'Assets',
          tabBarIcon: ({ focused }) => (
            <TabIcon
              focused={focused}
              activeName="car-sport"
              inactiveName="car-sport-outline"
            />
          ),
        }}
      />
      <Tabs.Screen
        name="insights"
        options={{
          title: 'Insights',
          headerTitle: () => <BrandHeaderTitle title="Insights" />,
          tabBarLabel: 'Insights',
          tabBarIcon: ({ focused }) => (
            <TabIcon
              focused={focused}
              activeName="analytics"
              inactiveName="analytics-outline"
            />
          ),
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  logoBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImg: {
    width: 44,
    height: 44,
  },
  brandHeaderText: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  iconWrap: {
    width: 48,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
  },
  settingsBtn: {
    marginRight: 14,
    padding: 6,
  },
});

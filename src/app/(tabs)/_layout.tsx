import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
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
        size={20}
        color={focused ? colors.accentStrong : colors.textMuted}
      />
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
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: '800', fontSize: 18 },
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
          height: 62 + insets.bottom,
          paddingBottom: Math.max(8, insets.bottom),
          paddingTop: 6,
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
          title: 'Ledger',
          tabBarLabel: 'Ledger',
          tabBarIcon: ({ focused }) => (
            <TabIcon focused={focused} activeName="wallet" inactiveName="wallet-outline" />
          ),
        }}
      />
      <Tabs.Screen
        name="assets"
        options={{
          title: 'Assets',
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
  iconWrap: {
    paddingHorizontal: 14,
    paddingVertical: 3,
    borderRadius: radii.pill,
  },
  settingsBtn: {
    marginRight: 14,
    padding: 6,
  },
});

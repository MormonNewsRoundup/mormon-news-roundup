import { Tabs } from 'expo-router';

import { Icon } from '@/components/Icon';
import { useTheme } from '@/components/useTheme';
import { recordMeaningfulTap } from '@/lib/interstitial';

function tabColor(color: unknown, fallback: string): string {
  return typeof color === 'string' ? color : fallback;
}

export default function TabLayout() {
  const theme = useTheme();

  return (
    <Tabs
      screenListeners={{
        tabPress: () => {
          void recordMeaningfulTap();
        },
      }}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.tabActive,
        tabBarInactiveTintColor: theme.tabIcon,
        tabBarStyle: {
          backgroundColor: theme.tabBar,
          borderTopColor: theme.border,
        },
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: '700',
        },
        tabBarAllowFontScaling: false,
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Latest',
          tabBarLabel: 'Latest',
          tabBarIcon: ({ color }) => (
            <Icon ios="newspaper.fill" android="newspaper" color={tabColor(color, theme.tabIcon)} />
          ),
        }}
      />
      <Tabs.Screen
        name="saved"
        options={{
          title: 'Saved',
          tabBarIcon: ({ color }) => (
            <Icon ios="bookmark.fill" android="bookmark" color={tabColor(color, theme.tabIcon)} />
          ),
        }}
      />
      <Tabs.Screen
        name="search"
        options={{
          title: 'Search',
          tabBarHideOnKeyboard: true,
          tabBarIcon: ({ color }) => (
            <Icon ios="magnifyingglass" android="search" color={tabColor(color, theme.tabIcon)} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color }) => (
            <Icon ios="gearshape.fill" android="settings" color={tabColor(color, theme.tabIcon)} />
          ),
        }}
      />
      <Tabs.Screen
        name="about"
        options={{
          title: 'About',
          tabBarIcon: ({ color }) => (
            <Icon ios="info.circle.fill" android="info" color={tabColor(color, theme.tabIcon)} />
          ),
        }}
      />
    </Tabs>
  );
}

import { Tabs } from 'expo-router';

import { Txt } from '../../components/ui';
import { COLORS, FONTS } from '../../lib/constants';
import Icon from '../../components/Icon';

function TabIcon({ glyph, color }) {
  return <Icon name={glyph} size={22} color={color} />;
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.accent,
        tabBarInactiveTintColor: COLORS.faint,
        tabBarStyle: {
          backgroundColor: COLORS.card,
          borderTopColor: COLORS.line,
          height: 62,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarLabelStyle: { fontFamily: FONTS.semi, fontSize: 11 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'الرئيسية',
          tabBarIcon: ({ color }) => <TabIcon glyph="home-outline" color={color} />,
        }}
      />
      <Tabs.Screen
        name="offers"
        options={{
          title: 'العروض',
          tabBarIcon: ({ color }) => <TabIcon glyph="pricetags-outline" color={color} />,
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: 'طلباتي',
          tabBarIcon: ({ color }) => <TabIcon glyph="receipt-outline" color={color} />,
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: 'حسابي',
          tabBarIcon: ({ color }) => <TabIcon glyph="person-outline" color={color} />,
        }}
      />
    </Tabs>
  );
}

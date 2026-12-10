import { Tabs } from 'expo-router';
import { View } from 'react-native';

import Icon from '../../components/Icon';
import { Txt } from '../../components/ui';
import { useCart } from '../../lib/cart';
import { COLORS, FONTS } from '../../lib/constants';

// The four icons his design asks for, in his order: home, orders, cart, account.
function TabIcon({ glyph, color, badge }) {
  return (
    <View>
      <Icon name={glyph} size={23} color={color} />
      {badge > 0 ? (
        <View
          style={{
            position: 'absolute',
            top: -4,
            right: -8,
            minWidth: 16,
            height: 16,
            borderRadius: 8,
            backgroundColor: COLORS.orange,
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: 3,
          }}
        >
          <Txt size={9} weight="bold" color="#FFFFFF" align="center">
            {badge}
          </Txt>
        </View>
      ) : null}
    </View>
  );
}

export default function TabsLayout() {
  const { count } = useCart();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.accent,
        tabBarInactiveTintColor: COLORS.faint,
        tabBarStyle: {
          backgroundColor: COLORS.card,
          borderTopColor: COLORS.line,
          borderTopWidth: 1,
          height: 64,
          paddingBottom: 8,
          paddingTop: 7,
        },
        tabBarLabelStyle: { fontFamily: FONTS.semi, fontSize: 11 },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'الرئيسية',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon glyph={focused ? 'home' : 'home-outline'} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: 'طلباتي',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon glyph={focused ? 'receipt' : 'receipt-outline'} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="cart"
        options={{
          title: 'السلة',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon glyph={focused ? 'bag-handle' : 'bag-handle-outline'} color={color} badge={count} />
          ),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: 'حسابي',
          tabBarIcon: ({ color, focused }) => (
            <TabIcon glyph={focused ? 'person' : 'person-outline'} color={color} />
          ),
        }}
      />
      {/* The offers page keeps its route but leaves the bar, the way his design
          shows only four icons. */}
      <Tabs.Screen name="offers" options={{ href: null }} />
    </Tabs>
  );
}

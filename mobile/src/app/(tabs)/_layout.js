import { Tabs } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppDrawer from '../../components/AppDrawer';
import { DrawerProvider, useDrawer } from '../../components/DrawerProvider';
import Icon from '../../components/Icon';
import { Txt } from '../../components/ui';
import { COLORS, ICON, RADIUS, SPACE } from '../../lib/constants';

// Three tabs, rides only: the home map, the trips, and the account. Everything
// that is not one of those three lives in the drawer, which is where the orders
// app puts it too.
export default function TabsLayout() {
  return (
    <DrawerProvider>
      <CustomerTabs />
    </DrawerProvider>
  );
}

// The label is drawn by the app's own text component rather than by the tab
// bar's built-in one: the built-in one gives the label a 10px box and Rubik's
// Arabic is taller than that, so the bottom of every word was being cut off
// (الرئيسية read as الرئيسي). No numberOfLines here either, for the same reason.
function TabLabel({ title, color }) {
  return (
    <Txt variant="micro" color={color} align="center" style={{ marginTop: 3 }}>
      {title}
    </Txt>
  );
}

// The tab you are on gets a soft plate behind its icon. Colour alone was doing
// that job, and on a black bar the difference between the amber of the active
// tab and the grey of the others was easy to miss at a glance.
function TabIcon({ name, color, focused }) {
  return (
    <View style={[styles.iconPlate, focused && styles.iconPlateActive]}>
      <Icon name={name} size={ICON.lg} color={color} />
    </View>
  );
}

function CustomerTabs() {
  // The bar has to sit above the phone's gesture bar. Without the bottom inset
  // the labels end up under the navigation pill and the tabs are half
  // untappable on a phone using gesture navigation.
  const insets = useSafeAreaInsets();
  const { open, closeDrawer } = useDrawer();
  const barHeight = 64 + insets.bottom;

  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: COLORS.orange,
          tabBarInactiveTintColor: COLORS.faint,
          tabBarStyle: {
            backgroundColor: COLORS.card,
            borderTopColor: COLORS.line,
            borderTopWidth: 1,
            height: barHeight,
            paddingBottom: insets.bottom + 8,
            paddingTop: 7,
          },
          tabBarItemStyle: { paddingVertical: 0 },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'الرئيسية',
            tabBarLabel: ({ color }) => <TabLabel title="الرئيسية" color={color} />,
            tabBarIcon: ({ color, focused }) => (
              <TabIcon name={focused ? 'home' : 'home-outline'} color={color} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="orders"
          options={{
            title: 'مشاويري',
            tabBarLabel: ({ color }) => <TabLabel title="مشاويري" color={color} />,
            tabBarIcon: ({ color, focused }) => (
              <TabIcon name={focused ? 'car' : 'car-outline'} color={color} focused={focused} />
            ),
          }}
        />
        <Tabs.Screen
          name="account"
          options={{
            title: 'حسابي',
            tabBarLabel: ({ color }) => <TabLabel title="حسابي" color={color} />,
            tabBarIcon: ({ color, focused }) => (
              <TabIcon name={focused ? 'person' : 'person-outline'} color={color} focused={focused} />
            ),
          }}
        />
      </Tabs>
      <AppDrawer open={open} onClose={closeDrawer} />
    </View>
  );
}

const styles = StyleSheet.create({
  iconPlate: {
    width: 46,
    height: 28,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACE.xs / 2,
  },
  iconPlateActive: { backgroundColor: COLORS.accentSoft },
});

// Keeps the spacing constant in one place if a tab is ever added.
export const TAB_BAR_SPACE = SPACE.sm;

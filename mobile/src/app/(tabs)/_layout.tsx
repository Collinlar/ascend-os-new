import { Tabs } from "expo-router";

// Phase 0 has one tab. Home, Sell, Customers, Grow and More (PRD §19)
// arrive with the Phase 1 screens.
export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: "#005F57",
        tabBarInactiveTintColor: "#646E7C",
        tabBarStyle: { backgroundColor: "#FFFFFF", borderTopColor: "#E5E7EB" },
        tabBarLabelStyle: { fontFamily: "Inter", fontWeight: "600", fontSize: 12 },
        tabBarIconStyle: { display: "none" },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home" }} />
    </Tabs>
  );
}

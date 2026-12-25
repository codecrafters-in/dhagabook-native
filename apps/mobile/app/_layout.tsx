import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import { Drawer } from "../lib/drawer";
import { useDrawer } from "../lib/drawer-state";

export default function Layout() {
  const menu = useDrawer();
  return (
    <View style={{ flex: 1 }}>
      <StatusBar style={menu ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, animation: "fade" }} />
      <Drawer />
    </View>
  );
}

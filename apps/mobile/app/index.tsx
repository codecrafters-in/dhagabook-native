import { useEffect } from "react";
import { ActivityIndicator, View } from "react-native";
import { router } from "expo-router";
import { api } from "../lib/client";
import { t } from "../lib/ui";

export default function Start() {
  useEffect(() => { void api.restore().then((me) => router.replace(!me ? "/login" : me.teamId ? "/home" : "/setup")); }, []);
  return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: t.bg }}><ActivityIndicator color={t.primary} /></View>;
}

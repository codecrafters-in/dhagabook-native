import { Text, View } from "react-native";
import { tokens } from "@dhagabook/ui";

export default function Home() {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: tokens.color.bg }}>
      <Text style={{ color: tokens.color.text, fontSize: 20 }}>Dhagabook</Text>
    </View>
  );
}

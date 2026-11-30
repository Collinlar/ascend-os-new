// Must load before anything that calls ulid(): Hermes has no
// crypto.getRandomValues of its own.
import "react-native-get-random-values";
import "../global.css";

import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

export default function RootLayout() {
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }} />
    </>
  );
}

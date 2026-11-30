import { useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

// Imported in place from the web app's lib/. If these two lines render, the
// phone is running the same money and id code as the web till.
import { formatGHS } from "@/lib/money";
import { newClientRef } from "@/lib/ids";

export default function HomeScreen() {
  const [ref, setRef] = useState(() => newClientRef("sale"));

  return (
    <SafeAreaView className="flex-1 bg-ground" edges={["top"]}>
      <ScrollView contentContainerClassName="px-5 pb-10 pt-8">
        <Text className="font-sans text-[11px] font-semibold uppercase tracking-[2px] text-ink-muted">
          Phase 0 check
        </Text>
        <Text className="mt-2 font-display text-[34px] font-extrabold leading-[40px] text-ink-heading">
          Your phone is now your till
        </Text>
        <Text className="mt-3 font-sans text-base leading-[26px] text-ink-secondary">
          These figures come from the same code the web till runs.
        </Text>

        <View className="mt-8 rounded-card bg-card p-5">
          <Text className="font-sans text-sm font-medium text-ink-muted">
            Today&apos;s sales, from lib/money
          </Text>
          <Text className="mt-1 font-display text-[40px] font-bold text-brand">
            {formatGHS(1250.5)}
          </Text>
        </View>

        <View className="mt-4 rounded-card bg-teal-tint p-5">
          <Text className="font-sans text-sm font-medium text-teal-deep">
            A sale reference, from lib/ids
          </Text>
          <Text selectable className="mt-2 font-mono text-[15px] text-ink-body">
            {ref}
          </Text>
          <Pressable
            onPress={() => setRef(newClientRef("sale"))}
            className="mt-4 min-h-[44px] items-center justify-center self-start rounded-full bg-action px-5 active:bg-action-hover"
          >
            <Text className="font-sans text-base font-semibold text-white">
              Make a new reference
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

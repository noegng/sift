import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { RefusalAlert } from '@/components/refusal-alert'
import { colors } from '@/constants/app-styles'

export default function RootLayout() {
  return (
    <AppProviders>
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: colors.bg },
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="token/[mint]" options={{ title: 'Token' }} />
      </Stack>
      {/* Alerte globale : un refus du programme arrive dans le journal → bannière + vibration. */}
      <RefusalAlert />
      <StatusBar style="light" />
    </AppProviders>
  )
}

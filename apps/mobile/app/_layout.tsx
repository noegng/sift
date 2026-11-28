import { Archivo_300Light, Archivo_400Regular, Archivo_500Medium } from '@expo-google-fonts/archivo'
import { InstrumentSerif_400Regular } from '@expo-google-fonts/instrument-serif'
import { useFonts } from 'expo-font'
import { DarkTheme, Stack, ThemeProvider } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'
import { RefusalAlert } from '@/components/refusal-alert'
import { Atmosphere, Grain } from '@/components/atmosphere'
import { colors } from '@/constants/app-styles'

// Thème de navigation sombre à fond transparent : le fond (points, grain) est dessiné par Atmosphere.
const navTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: 'transparent',
    card: colors.bg,
    text: colors.text,
    border: colors.border,
    primary: colors.text,
  },
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Archivo_300Light,
    Archivo_400Regular,
    Archivo_500Medium,
    InstrumentSerif_400Regular,
  })
  if (!fontsLoaded) return null
  return (
    <ThemeProvider value={navTheme}>
      <AppProviders>
        <Atmosphere />
        <Stack
          screenOptions={{
            contentStyle: { backgroundColor: 'transparent' },
            headerStyle: { backgroundColor: colors.bg },
            headerTitleStyle: { fontFamily: 'Archivo_400Regular' },
            headerTintColor: colors.text,
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="token/[mint]" options={{ title: 'Token' }} />
        </Stack>
        {/* Alerte globale : un refus du programme arrive dans le journal → bannière + vibration. */}
        <Grain />
        <RefusalAlert />
        <StatusBar style="light" />
      </AppProviders>
    </ThemeProvider>
  )
}

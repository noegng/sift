// Bannière affichée au-dessus de tous les écrans quand le journal reçoit un refus (« refused »).
// Fond opaque, bouton de fermeture immédiat et lien direct vers la transaction échouée.
import * as WebBrowser from 'expo-web-browser'
import { useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import Animated, { SlideInUp } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { explorerTx } from '@/constants/app-config'
import { colors } from '@/constants/app-styles'
import { useJournal } from '@/providers/journal-provider'
import { short } from '@/lib/format'

export function RefusalAlert() {
  const { alert, dismissAlert } = useJournal()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  if (!alert) return null
  const sig = alert.signature
  return (
    <Animated.View
      entering={SlideInUp.duration(220)}
      style={{ left: 10, position: 'absolute', right: 10, top: insets.top + 8, zIndex: 100 }}
      pointerEvents="box-none"
    >
      <View
        style={{
          backgroundColor: '#1A0C0D',
          borderColor: colors.red,
          borderRadius: 18,
          borderWidth: 1,
          elevation: 12,
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: 0.35,
          shadowRadius: 12,
          gap: 8,
          padding: 14,
        }}
      >
        <View style={{ alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' }}>
          <View style={{ alignItems: 'center', flexDirection: 'row', gap: 7 }}>
            <View style={{ backgroundColor: colors.red, borderRadius: 4, height: 7, width: 7 }} />
            <Text
              style={{
                color: colors.red,
                fontFamily: 'monospace',
                fontSize: 10.5,
                letterSpacing: 1.2,
              }}
            >
              {alert.signature ? 'BLOCKED ON-CHAIN' : 'BLOCKED'}
            </Text>
          </View>
          <Pressable onPress={dismissAlert} hitSlop={12} accessibilityLabel="Dismiss the alert">
            <Text style={{ color: colors.muted, fontSize: 16, fontFamily: 'Archivo_500Medium' }}>✕</Text>
          </Pressable>
        </View>
        <Text
          style={{ color: colors.text, fontSize: 15, fontFamily: 'Archivo_500Medium', lineHeight: 21 }}
          numberOfLines={5}
        >
          {alert.message || `Your agent tried to buy ${short(alert.mint)}. The program refused.`}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 2 }}>
          <Pressable
            onPress={() => {
              dismissAlert()
              router.navigate('/journal')
            }}
            style={{ backgroundColor: colors.red, borderRadius: 999, flex: 1, paddingVertical: 11 }}
          >
            <Text style={{ color: '#fff', fontSize: 12.5, fontFamily: 'Archivo_500Medium', textAlign: 'center' }}>
              Open the journal
            </Text>
          </Pressable>
          {sig ? (
            <Pressable
              onPress={() => {
                dismissAlert()
                void WebBrowser.openBrowserAsync(explorerTx(sig))
              }}
              style={{ backgroundColor: colors.pillDark, borderRadius: 999, flex: 1, paddingVertical: 11 }}
            >
              <Text
                style={{ color: colors.text, fontSize: 12.5, fontFamily: 'Archivo_500Medium', textAlign: 'center' }}
              >
                Failed tx ↗
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Animated.View>
  )
}

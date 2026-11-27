// Bannière affichée au-dessus de tous les écrans quand le journal reçoit un refus (« refused »).
import { useRouter } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors } from '@/constants/app-styles'
import { useJournal } from '@/providers/journal-provider'
import { short } from '@/lib/format'

export function RefusalAlert() {
  const { alert, dismissAlert } = useJournal()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  if (!alert) return null
  return (
    <View style={{ left: 8, position: 'absolute', right: 8, top: insets.top + 8 }}>
      <Pressable
        onPress={() => {
          dismissAlert()
          router.navigate('/journal')
        }}
        style={{
          backgroundColor: '#3B0D0D',
          borderColor: colors.red,
          borderRadius: 14,
          borderWidth: 2,
          elevation: 8,
          gap: 4,
          padding: 14,
        }}
      >
        <Text style={{ color: colors.red, fontSize: 13, fontWeight: '800', letterSpacing: 1 }}>
          {alert.signature ? 'BLOCKED ON-CHAIN' : 'BLOCKED'}
        </Text>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>
          {alert.message || `Your agent tried to buy ${short(alert.mint)}. The program refused.`}
        </Text>
        {alert.reasons.length ? (
          <Text style={{ color: colors.muted, fontSize: 12 }}>Reasons: {alert.reasons.join(', ')}</Text>
        ) : null}
        <Text style={{ color: colors.muted, fontSize: 11 }}>Tap to open the journal</Text>
      </Pressable>
    </View>
  )
}

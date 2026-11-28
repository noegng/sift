// Notification globale de refus : blueprint Sooth (règle rouge à gauche, kicker mono numéroté, station du programme,
// jauge qui se vide sur les 8 s avant disparition). Elle apparaît au-dessus de tous les écrans quand le journal
// reçoit un refus signé sur devnet.
import * as WebBrowser from 'expo-web-browser'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { explorerTx } from '@/constants/app-config'
import { colors } from '@/constants/app-styles'
import { STATIONS, stationForError } from '@/lib/stations'
import { ago, short } from '@/lib/format'
import { useJournal } from '@/providers/journal-provider'
import type { JournalEvent } from '@/lib/api'

const AUTO_DISMISS_MS = 8000

export function RefusalAlert() {
  const { alert, dismissAlert } = useJournal()
  const insets = useSafeAreaInsets()
  const enter = useSharedValue(0)

  // Entrée explicite (layout animations `entering` ne s'appliquent pas au web : la bannière restait invisible).
  useEffect(() => {
    if (!alert) return
    enter.set(0)
    enter.set(withTiming(1, { duration: 220, easing: Easing.out(Easing.cubic) }))
  }, [alert, enter])
  const anim = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [{ translateY: (1 - enter.value) * -12 }],
  }))

  if (!alert) return null
  return (
    <Animated.View
      style={[{ left: 10, position: 'absolute', right: 10, top: insets.top + 8, zIndex: 100 }, anim]}
      pointerEvents="box-none"
    >
      <RefusalCard key={alert.signature ?? `${alert.t}-${alert.mint ?? ''}`} alert={alert} onDismiss={dismissAlert} />
    </Animated.View>
  )
}

function RefusalCard({ alert, onDismiss }: { alert: JournalEvent; onDismiss: () => void }) {
  const router = useRouter()
  const [width, setWidth] = useState(0)
  const drain = useSharedValue(1)

  // Jauge de vie : elle se vide pendant les 8 s avant la disparition automatique.
  useEffect(() => {
    if (!width) return
    drain.set(1)
    drain.set(withTiming(0, { duration: AUTO_DISMISS_MS, easing: Easing.linear }))
  }, [drain, width])
  const bar = useAnimatedStyle(() => ({ width: Math.max(0, drain.value * width) }))

  const code = /\((\w+)\)/.exec(alert.message ?? '')?.[1]
  const stopAt = stationForError(code)
  const station = stopAt !== null ? STATIONS[stopAt] : null
  const sig = alert.signature

  return (
    <View
      accessibilityLiveRegion="assertive"
      accessibilityRole="alert"
      style={{
        backgroundColor: '#111214',
        borderColor: '#2C2D33',
        borderRadius: 14,
        borderWidth: 1,
        elevation: 10,
        flexDirection: 'row',
        overflow: 'hidden',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.45,
        shadowRadius: 18,
      }}
    >
      <View style={{ backgroundColor: colors.red, width: 2 }} />
      <View style={{ flex: 1 }}>
        <View style={{ gap: 8, paddingHorizontal: 14, paddingTop: 12 }}>
          <View style={{ alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' }}>
            <View style={{ alignItems: 'center', flexDirection: 'row', gap: 8 }}>
              <View
                style={{
                  alignItems: 'center',
                  borderColor: colors.red,
                  borderRadius: 7,
                  borderWidth: 1,
                  height: 24,
                  justifyContent: 'center',
                  width: 24,
                }}
              >
                <Text style={{ color: colors.red, fontSize: 11, fontWeight: '800' }}>✕</Text>
              </View>
              <View style={{ gap: 1 }}>
                <Text
                  style={{
                    color: colors.red,
                    fontFamily: 'monospace',
                    fontSize: 10,
                    fontWeight: '700',
                    letterSpacing: 1.1,
                  }}
                >
                  00 · {sig ? 'BLOCKED ON-CHAIN' : 'BLOCKED'} · {ago(alert.t).toUpperCase()}
                </Text>
                <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 10 }}>
                  {alert.mint ? short(alert.mint, 6) : 'the guard'}
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityLabel="Dismiss the alert"
              hitSlop={10}
              onPress={onDismiss}
              style={{
                alignItems: 'center',
                borderColor: '#34353B',
                borderRadius: 7,
                borderWidth: 1,
                height: 24,
                justifyContent: 'center',
                width: 24,
              }}
            >
              <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 11 }}>✕</Text>
            </Pressable>
          </View>

          <Text
            numberOfLines={4}
            style={{ color: colors.text, fontFamily: 'Archivo_400Regular', fontSize: 14, lineHeight: 20 }}
          >
            {alert.message || `Your agent tried to buy ${short(alert.mint)}. The program refused.`}
          </Text>

          {station ? (
            <View style={{ alignItems: 'center', flexDirection: 'row', gap: 6 }}>
              <View style={{ backgroundColor: colors.red, borderRadius: 3, height: 5, width: 5 }} />
              <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 10, letterSpacing: 0.6 }}>
                STOPPED AT 0{(stopAt ?? 0) + 1} · {station.label.toUpperCase()}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={{ borderTopColor: '#26272B', borderTopWidth: 1, marginTop: 10 }} />

        <View style={{ flexDirection: 'row', gap: 8, padding: 12 }}>
          <Pressable
            onPress={() => {
              onDismiss()
              router.navigate('/journal')
            }}
            style={({ pressed }) => ({
              alignItems: 'center',
              backgroundColor: pressed ? '#E4E2DC' : colors.white,
              borderRadius: 999,
              flex: 1,
              paddingVertical: 10,
            })}
          >
            <Text style={{ color: '#0D0D0D', fontFamily: 'Archivo_500Medium', fontSize: 12.5 }}>
              Open the journal →
            </Text>
          </Pressable>
          {sig ? (
            <Pressable
              onPress={() => {
                onDismiss()
                void WebBrowser.openBrowserAsync(explorerTx(sig))
              }}
              style={({ pressed }) => ({
                alignItems: 'center',
                borderColor: pressed ? '#4A4B52' : '#34353B',
                borderRadius: 999,
                borderWidth: 1,
                flex: 1,
                paddingVertical: 10,
              })}
            >
              <Text style={{ color: colors.text, fontFamily: 'monospace', fontSize: 11.5 }}>Failed tx ↗</Text>
            </Pressable>
          ) : (
            <View
              style={{
                alignItems: 'center',
                borderColor: '#2A2B30',
                borderRadius: 999,
                borderStyle: 'dashed',
                borderWidth: 1,
                flex: 1,
                paddingVertical: 10,
              }}
            >
              <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 10.5 }}>NOT SENT</Text>
            </View>
          )}
        </View>

        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ backgroundColor: '#1B1C20', height: 2, overflow: 'hidden' }}
        >
          <Animated.View style={[{ backgroundColor: colors.red, height: 2 }, bar]} />
        </View>
      </View>
    </View>
  )
}

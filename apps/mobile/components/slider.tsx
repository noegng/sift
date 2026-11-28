// Curseur maison (aucune dépendance native) : piste fine, remplissage, poignée. Tap ou glissement.
// PanResponder fonctionne sur iOS, Android et le web, sans GestureHandlerRootView.
import { useMemo, useRef, useState } from 'react'
import { PanResponder, Text, View } from 'react-native'
import { colors } from '@/constants/app-styles'

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format = (v: number) => String(v),
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  format?: (v: number) => string
}) {
  const [width, setWidth] = useState(0)
  const widthRef = useRef(0)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const bounds = useRef({ min, max, step })
  bounds.current = { min, max, step }

  function apply(x: number) {
    const w = widthRef.current
    if (!w) return
    const { min: lo, max: hi, step: st } = bounds.current
    const ratio = Math.max(0, Math.min(1, x / w))
    const snapped = Math.round((lo + ratio * (hi - lo)) / st) * st
    onChangeRef.current(Math.max(lo, Math.min(hi, Number(snapped.toFixed(2)))))
  }

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => apply(e.nativeEvent.locationX),
        onPanResponderMove: (e) => apply(e.nativeEvent.locationX),
      }),
    [],
  )

  const pct = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0
  const thumb = 16

  return (
    <View style={{ gap: 5 }}>
      <View style={{ alignItems: 'baseline', flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 10, letterSpacing: 1.1 }}>{label}</Text>
        <Text style={{ color: colors.white, fontFamily: 'Archivo_500Medium', fontSize: 14 }}>{format(value)}</Text>
      </View>
      <View
        {...responder.panHandlers}
        accessibilityLabel={`${label}: ${format(value)}`}
        accessibilityRole="adjustable"
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width
          widthRef.current = w
          setWidth(w)
        }}
        style={{ height: 26, justifyContent: 'center' }}
      >
        <View style={{ backgroundColor: '#2A2B30', borderRadius: 2, height: 3 }}>
          <View
            style={{
              backgroundColor: colors.white,
              borderRadius: 2,
              height: 3,
              width: `${pct * 100}%`,
            }}
          />
        </View>
        <View
          style={{
            backgroundColor: colors.white,
            borderColor: '#0D0D0D',
            borderRadius: thumb / 2,
            borderWidth: 3,
            height: thumb,
            left: Math.max(0, Math.min(Math.max(0, width - thumb), pct * width - thumb / 2)),
            position: 'absolute',
            top: 5,
            width: thumb,
          }}
        />
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 9.5 }}>{format(min)}</Text>
        <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 9.5 }}>{format(max)}</Text>
      </View>
    </View>
  )
}

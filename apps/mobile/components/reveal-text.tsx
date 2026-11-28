// Effet « Sooth » : le texte arrive mot à mot, chaque mot glissant depuis sous un masque (translateY 110 % → 0,
// cubic-bezier(.23,1,.32,1), ~0,7 s) avec un léger décalage. Rejoué à chaque fois que l'onglet reprend le focus.
import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { StyleProp, StyleSheet, TextStyle, View } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated'

const EASE_SOOTH = Easing.bezier(0.23, 1, 0.32, 1)

function Word({
  text,
  index,
  style,
  lineHeight,
  delay,
  stagger,
  duration,
}: {
  text: string
  index: number
  style?: StyleProp<TextStyle>
  lineHeight: number
  delay: number
  stagger: number
  duration: number
}) {
  const p = useSharedValue(0)
  useEffect(() => {
    p.set(withDelay(delay + index * stagger, withTiming(1, { duration, easing: EASE_SOOTH })))
    // Une seule fois : le parent remonte le mot (clé changée) à chaque prise de focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const anim = useAnimatedStyle(() => ({
    opacity: 0.001 + p.value * 0.999,
    transform: [{ translateY: (1 - p.value) * lineHeight }],
  }))
  return <Animated.Text style={[style, anim]}>{text}</Animated.Text>
}

export function RevealText({
  children,
  style,
  center,
  delay = 0,
  stagger = 30,
  duration = 700,
}: {
  children: string
  style?: StyleProp<TextStyle>
  center?: boolean
  delay?: number
  stagger?: number
  duration?: number
}) {
  const [run, setRun] = useState(0)
  // Rejoue l'entrée à chaque prise de focus de l'onglet (et au premier montage).
  useFocusEffect(
    useCallback(() => {
      setRun((r) => r + 1)
    }, []),
  )

  const flat = StyleSheet.flatten(style) ?? {}
  const fontSize = typeof flat.fontSize === 'number' ? flat.fontSize : 14
  const lineHeight =
    typeof flat.lineHeight === 'number' ? flat.lineHeight : Math.round(fontSize * (flat.letterSpacing ? 1.12 : 1.28))
  const maskHeight = lineHeight + Math.ceil(fontSize * 0.14)
  const words = String(children).split(/\s+/).filter(Boolean)
  const space = Math.max(3, Math.round(fontSize * 0.26))

  return (
    <View
      style={[
        { alignItems: 'flex-start', flexDirection: 'row', flexWrap: 'wrap' },
        center ? { justifyContent: 'center' } : null,
      ]}
    >
      {words.map((w, i) => (
        <View key={`${run}-${i}`} style={{ height: maskHeight, marginRight: space, overflow: 'hidden' }}>
          <Word
            text={w}
            index={i}
            style={style}
            lineHeight={maskHeight}
            delay={delay}
            stagger={stagger}
            duration={duration}
          />
        </View>
      ))}
    </View>
  )
}

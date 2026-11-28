// Checkpoint animé : les 6 stations du programme s'allument une à une (≈180 ms d'écart),
// s'arrêtent sur la station du refus (secousse + retour haptique « erreur »).
// Remplace la rangée de cases fixe (`CheckpointMini`) dans « Try the agent » et le journal.
import * as Haptics from 'expo-haptics'
import { useEffect } from 'react'
import { Text, View, useWindowDimensions } from 'react-native'
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { colors } from '@/constants/app-styles'
import { STATIONS, stationStates, type StationOutcome } from '@/lib/stations'

/** Écart entre deux stations, en millisecondes. */
const TICK_MS = 180
/** Durée de l'allumage d'une station. */
const LIGHT_MS = 160

const GLYPH: Record<StationOutcome, string> = { pass: '✓', stop: '✕', wait: '…', skip: '' }

export type CheckpointKind = 'buy' | 'sell' | 'approval' | 'refused'

function toneOf(state: StationOutcome): string {
  return state === 'pass'
    ? colors.green
    : state === 'stop'
      ? colors.red
      : state === 'wait'
        ? colors.amber
        : colors.muted
}

export function Checkpoint({
  kind,
  stopAt = 0,
  running = true,
  runKey,
}: {
  kind: CheckpointKind
  stopAt?: number
  /** false = afficher l'état final tout de suite (historique, ligne ancienne du journal). */
  running?: boolean
  /** Clé de l'événement/étape : une nouvelle valeur relance l'animation. */
  runKey?: string
}) {
  const states = stationStates(kind, stopAt)
  const { width } = useWindowDimensions()
  // 6 stations sur une ligne ; 2 lignes de 3 sur un écran étroit.
  const cols = width > 0 && width < 360 ? 3 : 6
  const cellWidth = `${100 / cols}%` as `${number}%`
  const key = runKey ?? `${kind}|${stopAt}`

  // Le haptique n'est envoyé qu'une fois, quand la station du refus s'allume.
  const stopIndex = states.indexOf('stop')
  useEffect(() => {
    if (!running || stopIndex < 0) return
    const timer = setTimeout(
      () => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {})
      },
      stopIndex * TICK_MS + LIGHT_MS + 40,
    )
    return () => clearTimeout(timer)
  }, [key, stopIndex, running])

  return (
    <View
      accessibilityLabel={`Checkpoint: ${STATIONS.map((s, i) => `${i + 1} ${s.short} ${states[i]}`).join(', ')}`}
      style={{ flexDirection: 'row', flexWrap: 'wrap' }}
    >
      {STATIONS.map((station, i) => (
        <Station
          key={station.key}
          index={i}
          label={station.short}
          state={states[i]}
          running={running}
          runKey={key}
          width={cellWidth}
        />
      ))}
    </View>
  )
}

function Station({
  index,
  label,
  state,
  running,
  runKey,
  width,
}: {
  index: number
  label: string
  state: StationOutcome
  running: boolean
  runKey: string
  width: `${number}%`
}) {
  const lit = useSharedValue(0)
  const shake = useSharedValue(0)

  useEffect(() => {
    // Une ligne ancienne (ou l'historique du journal) s'affiche d'un coup, sans animation.
    if (!running) {
      lit.set(1)
      shake.set(0)
      return
    }
    if (state === 'skip') {
      lit.set(1)
      return
    }
    const delay = index * TICK_MS
    lit.set(0)
    lit.set(withDelay(delay, withTiming(1, { duration: LIGHT_MS, easing: Easing.out(Easing.quad) })))
    if (state === 'stop') {
      // La station du refus tremble quand elle s'allume (le haptique est déclenché par le parent).
      shake.set(
        withDelay(
          delay + LIGHT_MS,
          withSequence(
            withTiming(-3, { duration: 45 }),
            withTiming(3, { duration: 45 }),
            withTiming(-2, { duration: 45 }),
            withTiming(0, { duration: 45 }),
          ),
        ),
      )
    }
  }, [runKey, index, running, state, lit, shake])

  const dotStyle = useAnimatedStyle(() => ({
    opacity: interpolate(lit.value, [0, 1], [0.18, 1]),
    transform: [{ translateX: shake.value }, { scale: interpolate(lit.value, [0, 1], [0.88, 1]) }],
  }))

  const color = toneOf(state)
  const skipped = state === 'skip'

  return (
    <View style={{ paddingHorizontal: 2, paddingVertical: 2, width }}>
      <Animated.View
        style={[
          {
            alignItems: 'center',
            backgroundColor: skipped ? 'transparent' : `${color}22`,
            borderColor: skipped ? colors.border : color,
            borderRadius: 7,
            borderWidth: 1,
            height: 26,
            justifyContent: 'center',
          },
          dotStyle,
        ]}
      >
        <Text
          style={{
            color: skipped ? colors.muted : color,
            fontFamily: 'Archivo_500Medium',
            fontSize: 10,
            opacity: skipped ? 0.55 : 1,
          }}
        >
          {skipped ? `0${index + 1}` : GLYPH[state]}
        </Text>
      </Animated.View>
      <Text
        numberOfLines={1}
        style={{
          color: skipped ? colors.muted : colors.text,
          fontFamily: 'monospace',
          fontSize: 8.5,
          letterSpacing: 0.2,
          marginTop: 3,
          opacity: skipped ? 0.45 : 0.8,
          textAlign: 'center',
        }}
      >
        {label}
      </Text>
    </View>
  )
}

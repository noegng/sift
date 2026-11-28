// Composants d'interface partagés par les écrans de Sift (Design System "Stocks.ai × Sooth Blueprint").
import * as WebBrowser from 'expo-web-browser'
import { PropsWithChildren, ReactNode, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleProp, Text, TextInput, TextInputProps, View, ViewStyle } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { appStyles, colors, verdictColor, verdictLabel } from '@/constants/app-styles'
import { formatError } from '@/utils/format-error'
import { RevealText } from '@/components/reveal-text'

const AnimatedPressable = Animated.createAnimatedComponent(Pressable)

/** Enfoncement léger d'un appui (0.98), sans changer les noms ni les props existantes. */
function usePressScale() {
  const scale = useSharedValue(1)
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }))
  const onPressIn = () => {
    scale.set(withTiming(0.98, { duration: 110 }))
  }
  const onPressOut = () => {
    scale.set(withTiming(1, { duration: 160 }))
  }
  return { style, onPressIn, onPressOut }
}

export function Kicker({ children }: PropsWithChildren) {
  return <Text style={appStyles.kicker}>{children}</Text>
}

/**
 * Montant formaté à la façon du Figma Stocks.ai (Frame 1:85 / 1:19935) :
 * la partie entière en blanc franc et les décimales (.00) en gris #929292.
 */
export function SplitAmount({
  amount,
  prefix = '$',
  suffix,
  size = 44,
  center,
}: {
  amount: number
  prefix?: string
  suffix?: string
  size?: number
  center?: boolean
}) {
  const safe = Number.isFinite(amount) ? amount : 0
  const [shown, setShown] = useState(safe)
  const shownRef = useRef(safe)
  // Le chiffre clé défile (500 ms) quand la valeur change : budget restant, volume, ratio.
  useEffect(() => {
    const from = shownRef.current
    if (from === safe) return
    const start = Date.now()
    const id = setInterval(() => {
      const p = Math.min(1, (Date.now() - start) / 500)
      const eased = 1 - (1 - p) ** 3
      const next = from + (safe - from) * eased
      shownRef.current = next
      setShown(next)
      if (p >= 1) clearInterval(id)
    }, 33)
    return () => clearInterval(id)
  }, [safe])
  const [whole, dec = '00'] = shown.toFixed(2).split('.')
  const wholeFmt = Number(whole).toLocaleString('en-US')
  return (
    <Text
      style={{
        color: colors.white,
        fontSize: size,
        fontFamily: 'Archivo_500Medium',
        letterSpacing: -1.2,
        textAlign: center ? 'center' : 'left',
      }}
    >
      {prefix}
      {wholeFmt}
      <Text style={{ color: colors.muted, fontFamily: 'Archivo_400Regular' }}>.{dec}</Text>
      {suffix ? (
        <Text style={{ color: colors.muted, fontSize: Math.round(size * 0.36), fontFamily: 'Archivo_400Regular' }}>
          {' '}
          {suffix}
        </Text>
      ) : null}
    </Text>
  )
}

export function VerdictBadge({ verdict, compact }: { verdict: number | null | undefined; compact?: boolean }) {
  const c = verdictColor(verdict)
  return (
    <View
      style={{
        backgroundColor: c + '22',
        borderColor: c + '66',
        borderRadius: 999,
        borderWidth: 1,
        paddingHorizontal: compact ? 8 : 11,
        paddingVertical: compact ? 2 : 4,
      }}
    >
      <Text style={{ color: c, fontSize: compact ? 10 : 11.5, fontFamily: 'Archivo_500Medium' }}>
        {verdictLabel(verdict)}
      </Text>
    </View>
  )
}

export function Card({
  children,
  style,
  onPress,
}: PropsWithChildren<{ style?: StyleProp<ViewStyle>; onPress?: () => void }>) {
  const press = usePressScale()
  // Sans `onPress`, la carte reste une simple View : sinon son Pressable capterait les appuis
  // destinés aux boutons qu'elle contient, et aux Pressable qui l'enveloppent.
  if (!onPress) return <View style={[appStyles.card, style]}>{children}</View>
  return (
    <AnimatedPressable
      accessibilityRole="button"
      onPress={onPress}
      onPressIn={press.onPressIn}
      onPressOut={press.onPressOut}
      style={[appStyles.card, style, press.style]}
    >
      {children}
    </AnimatedPressable>
  )
}

/** Jauge horizontale : volume humain vs affiché, budget consommé, compte à rebours d'approbation. */
export function ProgressBar({
  value01,
  color,
  height = 8,
  trackColor = colors.cardAlt,
}: {
  value01: number
  color: string
  height?: number
  trackColor?: string
}) {
  const w = Math.max(0, Math.min(1, Number.isFinite(value01) ? value01 : 0))
  return (
    <View style={{ backgroundColor: trackColor, borderRadius: height / 2, height, overflow: 'hidden' }}>
      <View style={{ backgroundColor: color, height, width: `${w * 100}%` }} />
    </View>
  )
}

/**
 * Les 6 stations du programme, en miniature, pour une décision du journal ou une étape de démo.
 * Ordre exact de `buy` : agent, mint on-chain, attestation, verdict, limites, Manifest.
 */
export function CheckpointMini({
  kind,
  stopAt = 0,
}: {
  kind: 'buy' | 'sell' | 'approval' | 'refused'
  stopAt?: number
}) {
  const states =
    kind === 'buy'
      ? ['pass', 'pass', 'pass', 'pass', 'pass', 'pass']
      : kind === 'sell'
        ? ['pass', 'pass', 'skip', 'skip', 'pass', 'pass']
        : kind === 'approval'
          ? ['pass', 'pass', 'pass', 'wait', 'skip', 'skip']
          : Array.from({ length: 6 }, (_, i) => (i < stopAt ? 'pass' : i === stopAt ? 'stop' : 'skip'))
  const color = (s: string) =>
    s === 'pass' ? colors.green : s === 'stop' ? colors.red : s === 'wait' ? colors.amber : colors.border
  return (
    <View
      accessibilityLabel={`Checkpoint: ${states.map((s, i) => `${i + 1} ${s}`).join(', ')}`}
      style={{ flexDirection: 'row', gap: 4 }}
    >
      {states.map((s, i) => (
        <View
          key={i}
          style={{
            alignItems: 'center',
            backgroundColor: s === 'skip' ? 'transparent' : `${color(s)}22`,
            borderColor: color(s),
            borderRadius: 6,
            borderWidth: 1,
            flex: 1,
            height: 20,
            justifyContent: 'center',
          }}
        >
          <Text
            style={{ color: s === 'skip' ? colors.muted : color(s), fontSize: 9.5, fontFamily: 'Archivo_500Medium' }}
          >
            {s === 'pass' ? '✓' : s === 'stop' ? '✕' : s === 'wait' ? '…' : `0${i + 1}`}
          </Text>
        </View>
      ))}
    </View>
  )
}

export function SectionTitle({ children, right, kicker }: PropsWithChildren<{ right?: ReactNode; kicker?: string }>) {
  return (
    <View style={{ gap: 2, marginTop: 4 }}>
      {kicker ? <Text style={appStyles.kicker}>{kicker}</Text> : null}
      <View style={appStyles.between}>
        <View style={{ flexShrink: 1 }}>
          {typeof children === 'string' ? (
            <RevealText style={appStyles.subtitle}>{children}</RevealText>
          ) : (
            <Text style={appStyles.subtitle}>{children}</Text>
          )}
        </View>
        {right}
      </View>
    </View>
  )
}

export function KV({ k, v, color }: { k: string; v: ReactNode; color?: string }) {
  return (
    <View style={appStyles.between}>
      <Text style={appStyles.muted}>{k}</Text>
      {typeof v === 'string' || typeof v === 'number' ? (
        <Text
          style={[
            appStyles.text,
            { color: color ?? colors.text, flexShrink: 1, fontFamily: 'Archivo_500Medium', textAlign: 'right' },
          ]}
        >
          {v}
        </Text>
      ) : (
        v
      )}
    </View>
  )
}

/** Encart d'information (erreur, indisponibilité, garde-fou) : même langage blueprint que la notification de refus. */
export function Banner({
  tone,
  children,
  title,
}: PropsWithChildren<{ tone: 'red' | 'amber' | 'green' | 'muted'; title?: string }>) {
  const c =
    tone === 'red' ? colors.red : tone === 'amber' ? colors.amber : tone === 'green' ? colors.green : colors.muted
  const label =
    title ?? (tone === 'red' ? 'BLOCKED' : tone === 'amber' ? 'ATTENTION' : tone === 'green' ? 'OK' : 'NOTE')
  return (
    <View
      style={{
        backgroundColor: '#111214',
        borderColor: '#2C2D33',
        borderRadius: 12,
        borderWidth: 1,
        flexDirection: 'row',
        overflow: 'hidden',
      }}
    >
      <View style={{ backgroundColor: c, width: 2 }} />
      <View style={{ flex: 1, gap: 3, padding: 12 }}>
        <Text style={{ color: c, fontFamily: 'monospace', fontSize: 9.5, fontWeight: '700', letterSpacing: 1.1 }}>
          {label}
        </Text>
        <Text style={{ color: colors.text, fontFamily: 'Archivo_400Regular', fontSize: 13, lineHeight: 18 }}>
          {children}
        </Text>
      </View>
    </View>
  )
}

export function ExplorerLink({ url, label }: { url: string; label: string }) {
  return (
    <Text
      style={[appStyles.link, { fontFamily: 'monospace', fontSize: 12 }]}
      onPress={() => void WebBrowser.openBrowserAsync(url)}
    >
      {label}
    </Text>
  )
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: 999,
        borderWidth: 1,
        flexDirection: 'row',
        padding: 3,
      }}
    >
      {options.map((o) => {
        const on = o.value === value
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            style={{
              alignItems: 'center',
              backgroundColor: on ? colors.white : 'transparent',
              borderRadius: 999,
              flex: 1,
              paddingVertical: 8,
            }}
          >
            <Text style={{ color: on ? colors.darkInk : colors.muted, fontSize: 12.5, fontWeight: on ? '700' : '500' }}>
              {o.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: 5 }}>
      <Text style={appStyles.muted}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        autoCapitalize="none"
        autoCorrect={false}
        style={appStyles.input}
        {...props}
      />
      {hint ? <Text style={[appStyles.muted, { fontSize: 11 }]}>{hint}</Text> : null}
    </View>
  )
}

export type ActionResult = { ok: true; text: string; signature?: string } | { ok: false; text: string }

/**
 * Bouton Pill inspiré de Stocks.ai (Frame 1:91 & 1:20061, rounded-[32px]) :
 * lance une action asynchrone (signature MWA), se bloque pendant l'envoi et affiche le résultat.
 */
export function ActionButton({
  title,
  onPress,
  tone = 'accent',
  disabled,
  big,
  iconGlyph,
  quietSuccess,
}: {
  title: string
  onPress: () => Promise<string | void>
  tone?: 'accent' | 'red' | 'green' | 'amber' | 'muted'
  disabled?: boolean
  big?: boolean
  iconGlyph?: string
  /** Pas de badge « Confirmed on devnet » au succès : l'appelant affiche lui-même le vrai résultat (un scénario
   * peut finir par un REFUS on-chain, qui n'est pas une erreur de l'appel). Les erreurs restent affichées. */
  quietSuccess?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ActionResult | null>(null)
  const press = usePressScale()
  const bg =
    tone === 'red'
      ? colors.red
      : tone === 'green'
        ? colors.green
        : tone === 'amber'
          ? colors.amber
          : tone === 'muted'
            ? colors.pillDark
            : colors.white
  const fg = tone === 'accent' || tone === 'green' || tone === 'amber' ? colors.darkInk : colors.white

  async function run() {
    if (busy) return
    setBusy(true)
    setResult(null)
    try {
      const sig = await onPress()
      if (quietSuccess) return
      setResult(sig ? { ok: true, text: 'Confirmed on devnet', signature: sig } : { ok: true, text: 'Done' })
    } catch (e) {
      setResult({ ok: false, text: formatError(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={{ gap: 6 }}>
      <AnimatedPressable
        disabled={disabled || busy}
        onPress={() => void run()}
        onPressIn={press.onPressIn}
        onPressOut={press.onPressOut}
        style={[
          {
            alignItems: 'center',
            backgroundColor: bg,
            borderRadius: 32,
            flexDirection: 'row',
            justifyContent: 'center',
            minHeight: big ? 60 : 52,
            opacity: disabled ? 0.4 : 1,
            paddingHorizontal: 18,
            paddingVertical: big ? 16 : 13,
            gap: 10,
          },
          press.style,
        ]}
      >
        {busy ? (
          <ActivityIndicator color={fg} />
        ) : (
          <>
            {iconGlyph ? (
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: tone === 'muted' ? colors.white : 'rgba(13,13,13,0.14)',
                  borderRadius: 14,
                  height: 28,
                  justifyContent: 'center',
                  width: 28,
                }}
              >
                <Text
                  style={{
                    color: tone === 'muted' ? colors.darkInk : fg,
                    fontSize: 13,
                    fontFamily: 'Archivo_500Medium',
                  }}
                >
                  {iconGlyph}
                </Text>
              </View>
            ) : null}
            <Text
              style={{
                color: fg,
                fontSize: big ? 18 : 15,
                fontFamily: 'Archivo_500Medium',
                letterSpacing: big ? 0.5 : -0.2,
              }}
            >
              {title}
            </Text>
          </>
        )}
      </AnimatedPressable>
      {result ? (
        <View
          style={{
            backgroundColor: '#111214',
            borderColor: '#2C2D33',
            borderRadius: 10,
            borderWidth: 1,
            flexDirection: 'row',
            overflow: 'hidden',
          }}
        >
          <View style={{ backgroundColor: result.ok ? colors.green : colors.red, width: 2 }} />
          <View style={{ flex: 1, gap: 3, paddingHorizontal: 10, paddingVertical: 8 }}>
            <Text
              style={{
                color: result.ok ? colors.green : colors.red,
                fontFamily: 'monospace',
                fontSize: 9.5,
                fontWeight: '700',
                letterSpacing: 1.1,
              }}
            >
              {result.ok ? 'CONFIRMED ON DEVNET' : 'REFUSED BY THE PROGRAM'}
            </Text>
            <Text
              style={{
                color: result.ok ? colors.text : colors.red,
                fontFamily: 'Archivo_400Regular',
                fontSize: 12.5,
                lineHeight: 17,
              }}
            >
              {result.text}
            </Text>
            {result.ok && result.signature ? (
              <ExplorerLink
                url={`https://explorer.solana.com/tx/${result.signature}?cluster=devnet`}
                label="View on Explorer ↗"
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  )
}

export function Loading({ label }: { label?: string }) {
  return (
    <View style={[appStyles.row, { padding: 12 }]}>
      <ActivityIndicator color={colors.muted} />
      {label ? <Text style={appStyles.muted}>{label}</Text> : null}
    </View>
  )
}

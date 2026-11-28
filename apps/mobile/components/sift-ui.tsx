// Petits composants d'interface partagés par les écrans de Sift.
import * as WebBrowser from 'expo-web-browser'
import { PropsWithChildren, ReactNode, useState } from 'react'
import { ActivityIndicator, Pressable, StyleProp, Text, TextInput, TextInputProps, View, ViewStyle } from 'react-native'
import { appStyles, colors, verdictColor, verdictLabel } from '@/constants/app-styles'
import { formatError } from '@/utils/format-error'

export function VerdictBadge({ verdict, compact }: { verdict: number | null | undefined; compact?: boolean }) {
  const c = verdictColor(verdict)
  return (
    <View
      style={{
        backgroundColor: c + '22',
        borderColor: c,
        borderRadius: 999,
        borderWidth: 1,
        paddingHorizontal: compact ? 6 : 10,
        paddingVertical: compact ? 1 : 3,
      }}
    >
      <Text style={{ color: c, fontSize: compact ? 10 : 12, fontWeight: '700' }}>{verdictLabel(verdict)}</Text>
    </View>
  )
}

export function Card({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[appStyles.card, style]}>{children}</View>
}

export function SectionTitle({ children, right }: PropsWithChildren<{ right?: ReactNode }>) {
  return (
    <View style={appStyles.between}>
      <Text style={appStyles.subtitle}>{children}</Text>
      {right}
    </View>
  )
}

export function KV({ k, v, color }: { k: string; v: ReactNode; color?: string }) {
  return (
    <View style={appStyles.between}>
      <Text style={appStyles.muted}>{k}</Text>
      {typeof v === 'string' || typeof v === 'number' ? (
        <Text style={[appStyles.text, { color: color ?? colors.text, flexShrink: 1, textAlign: 'right' }]}>{v}</Text>
      ) : (
        v
      )}
    </View>
  )
}

export function Banner({ tone, children }: PropsWithChildren<{ tone: 'red' | 'amber' | 'green' | 'muted' }>) {
  const c =
    tone === 'red' ? colors.red : tone === 'amber' ? colors.amber : tone === 'green' ? colors.green : colors.muted
  return (
    <View style={{ backgroundColor: c + '1F', borderColor: c, borderRadius: 10, borderWidth: 1, padding: 10 }}>
      <Text style={{ color: c, fontSize: 13 }}>{children}</Text>
    </View>
  )
}

export function ExplorerLink({ url, label }: { url: string; label: string }) {
  return (
    <Text style={[appStyles.link, { fontSize: 12 }]} onPress={() => void WebBrowser.openBrowserAsync(url)}>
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
        borderRadius: 10,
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
              backgroundColor: on ? colors.cardAlt : 'transparent',
              borderRadius: 8,
              flex: 1,
              paddingVertical: 7,
            }}
          >
            <Text style={{ color: on ? colors.text : colors.muted, fontSize: 13, fontWeight: on ? '700' : '400' }}>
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
    <View style={{ gap: 4 }}>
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

/** Bouton qui lance une action asynchrone (signature MWA), se bloque pendant l'envoi et affiche le résultat. */
export function ActionButton({
  title,
  onPress,
  tone = 'accent',
  disabled,
  big,
}: {
  title: string
  onPress: () => Promise<string | void>
  tone?: 'accent' | 'red' | 'green' | 'amber' | 'muted'
  disabled?: boolean
  big?: boolean
}) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ActionResult | null>(null)
  const bg =
    tone === 'red'
      ? colors.killBg
      : tone === 'green'
        ? '#15803D'
        : tone === 'amber'
          ? '#B45309'
          : tone === 'muted'
            ? colors.cardAlt
            : colors.text

  async function run() {
    if (busy) return
    setBusy(true)
    setResult(null)
    try {
      const sig = await onPress()
      setResult(sig ? { ok: true, text: 'Confirmed on devnet', signature: sig } : { ok: true, text: 'Done' })
    } catch (e) {
      setResult({ ok: false, text: formatError(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <View style={{ gap: 6 }}>
      <Pressable
        disabled={disabled || busy}
        onPress={() => void run()}
        style={({ pressed }) => ({
          alignItems: 'center',
          backgroundColor: bg,
          borderRadius: big ? 18 : 10,
          opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
          paddingVertical: big ? 26 : 12,
        })}
      >
        {busy ? (
          <ActivityIndicator color={tone === 'accent' || tone === undefined ? colors.bg : '#fff'} />
        ) : (
          <Text style={{ color: tone === 'accent' || tone === undefined ? colors.bg : '#fff', fontSize: big ? 28 : 15, fontWeight: '800', letterSpacing: big ? 4 : 0 }}>
            {title}
          </Text>
        )}
      </Pressable>
      {result ? (
        result.ok ? (
          <View style={appStyles.row}>
            <Text style={appStyles.textSuccess}>{result.text}</Text>
            {result.signature ? (
              <ExplorerLink
                url={`https://explorer.solana.com/tx/${result.signature}?cluster=devnet`}
                label="View on Explorer"
              />
            ) : null}
          </View>
        ) : (
          <Text style={appStyles.textDanger}>{result.text}</Text>
        )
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

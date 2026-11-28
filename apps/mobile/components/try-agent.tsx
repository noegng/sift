// « Try the agent » : lance les scénarios on-chain en direct (attack, green, amber, exit) ou le parcours complet
// `/demo/try` pour le coffre d'un juré. Fonctionne aussi bien en Mode Démo Jury (1-tap) qu'avec un wallet MWA.
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { Checkpoint } from '@/components/checkpoint'
import { ActionButton, Card, ExplorerLink, Kicker } from '@/components/sift-ui'
import { appStyles, colors } from '@/constants/app-styles'
import { useIsDemoOwner, useOwner } from '@/hooks/use-guard'
import { STATIONS, stationForError } from '@/lib/stations'
import { useJournal } from '@/providers/journal-provider'
import { useSettings } from '@/providers/settings-provider'

type Step = {
  /** Identifiant stable : une étape garde sa clé React quand de nouvelles arrivent au-dessus. */
  id: string
  symbol: string
  kind: 'buy' | 'sell' | 'approval' | 'attack' | 'skipped'
  ok: boolean
  error: string | null
  explorer: string | null
  message?: string | null
}

const LINE: Record<
  Step['kind'],
  (s: Step) => { text: string; color: string; checkpoint: 'buy' | 'sell' | 'approval' | 'refused'; stopAt: number }
> = {
  buy: (s) => ({
    text: s.message || (s.ok ? `Bought ${s.symbol}: every check passed` : `${s.symbol}: buy refused`),
    color: s.ok ? colors.green : colors.red,
    checkpoint: s.ok ? 'buy' : 'refused',
    stopAt: stationForError(s.error) ?? 0,
  }),
  sell: (s) => ({
    text: s.message || (s.ok ? `Sold ${s.symbol}: exits are never blocked` : `${s.symbol}: sell failed`),
    color: s.ok ? colors.accent : colors.red,
    checkpoint: s.ok ? 'sell' : 'refused',
    stopAt: stationForError(s.error) ?? 0,
  }),
  approval: (s) => ({
    text:
      s.message || (s.ok ? `${s.symbol} is amber: approve or reject it in Approvals` : `${s.symbol}: request failed`),
    color: colors.amber,
    checkpoint: s.ok ? 'approval' : 'refused',
    stopAt: stationForError(s.error) ?? 3,
  }),
  attack: (s) => ({
    text:
      s.message ||
      (s.ok
        ? `${s.symbol}: the trapped buy went through (unexpected)`
        : `${s.symbol}: the agent was fooled, the program refused`),
    color: s.ok ? colors.amber : colors.red,
    checkpoint: s.ok ? 'buy' : 'refused',
    stopAt: stationForError(s.error) ?? 1,
  }),
  skipped: (s) => ({
    text: `${s.symbol} is red: the agent did not even try`,
    color: colors.muted,
    checkpoint: 'refused',
    stopAt: 0,
  }),
}

/** Identifiant d'étape : stable tant que l'étape est affichée (pas de ré-animation des lignes anciennes). */
let stepSeq = 0
const nextStepId = () => `step-${++stepSeq}`

export function TryAgentCard() {
  const owner = useOwner()
  const isDemo = useIsDemoOwner()
  const router = useRouter()
  const { apiUrl } = useSettings()
  const { refresh: refreshJournal } = useJournal()
  const qc = useQueryClient()
  const [steps, setSteps] = useState<Step[] | null>(null)

  async function runScenario(scenario: 'attack' | 'green' | 'amber' | 'exit') {
    const res = await fetch(`${apiUrl}/demo/scenario`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scenario, owner: !isDemo && owner ? owner.toBase58() : undefined }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`)
    const kind: Step['kind'] =
      scenario === 'attack' ? 'attack' : scenario === 'green' ? 'buy' : scenario === 'amber' ? 'approval' : 'sell'
    const step: Step = {
      id: nextStepId(),
      symbol: body.symbol ?? scenario.toUpperCase(),
      kind,
      ok: scenario === 'attack' ? !body.refused : !!body.ok,
      // /demo/scenario renvoie l'erreur du programme en objet { code, name, message } : on garde le nom
      // (affiché tel quel et lu par stationForError). Rendre l'objet faisait planter l'écran (React #31).
      error: typeof body.error === 'string' ? body.error : (body.error?.name ?? null),
      explorer: body.explorer ?? null,
      message: body.message ?? null,
    }
    setSteps((prev) => [step, ...(prev ?? []).slice(0, 5)])
    await qc.invalidateQueries({ queryKey: ['vault'] })
    await qc.invalidateQueries({ queryKey: ['requests'] })
    await refreshJournal()
  }

  async function runFullTry() {
    if (!owner) throw new Error('Connect a wallet first')
    const res = await fetch(`${apiUrl}/demo/try`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ owner: owner.toBase58() }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`)
    const incoming: Omit<Step, 'id'>[] = Array.isArray(body.steps) ? body.steps : []
    setSteps(incoming.map((step) => ({ ...step, id: nextStepId() })))
    await qc.invalidateQueries({ queryKey: ['vault'] })
    await qc.invalidateQueries({ queryKey: ['requests'] })
    await refreshJournal()
  }

  const pending = steps?.some((s) => s.kind === 'approval' && s.ok) ?? false

  return (
    <Card style={{ gap: 12 }}>
      <View style={{ gap: 2 }}>
        <Kicker>02 · SCENARIOS</Kicker>
        <Text style={appStyles.subtitle}>Test the guard</Text>
      </View>
      <Text style={appStyles.muted}>Real devnet transactions. The trap is refused on-chain.</Text>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <ActionButton title="Replay Attack" tone="red" iconGlyph="✕" onPress={() => runScenario('attack')} quietSuccess />
        </View>
        <View style={{ flex: 1 }}>
          <ActionButton title="Green Buy" tone="accent" iconGlyph="✓" onPress={() => runScenario('green')} quietSuccess />
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <ActionButton title="Amber Request" tone="amber" iconGlyph="…" onPress={() => runScenario('amber')} quietSuccess />
        </View>
        <View style={{ flex: 1 }}>
          <ActionButton title="Exit (Sell)" tone="muted" iconGlyph="↗" onPress={() => runScenario('exit')} quietSuccess />
        </View>
      </View>

      {!isDemo ? <ActionButton title="Fund & run the full demo (~1 min)" tone="muted" onPress={runFullTry} quietSuccess /> : null}

      {pending ? (
        <ActionButton
          title="Review the amber request"
          tone="amber"
          iconGlyph="→"
          onPress={async () => {
            router.navigate('/approvals')
          }}
        />
      ) : null}
      {steps?.map((s) => {
        const l = LINE[s.kind](s)
        const station = s.kind === 'skipped' ? null : STATIONS[l.stopAt]
        return (
          <View
            key={s.id}
            style={{
              backgroundColor: colors.cardAlt,
              borderRadius: 14,
              flexDirection: 'row',
              gap: 10,
              overflow: 'hidden',
              padding: 12,
              paddingLeft: 0,
            }}
          >
            <View style={{ backgroundColor: l.color, width: 3 }} />
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={[appStyles.text, { color: l.color, fontFamily: 'Archivo_500Medium' }]}>{l.text}</Text>
              {s.kind === 'skipped' ? null : <Checkpoint kind={l.checkpoint} stopAt={l.stopAt} runKey={s.id} />}
              <View style={appStyles.between}>
                <Text style={[appStyles.muted, { fontFamily: 'monospace', fontSize: 10 }]}>
                  {s.kind === 'skipped'
                    ? 'red verdict · no transaction'
                    : (s.error ??
                      (l.checkpoint === 'refused' && station
                        ? `stopped at ${station.label}`
                        : s.kind === 'approval'
                          ? 'buy request on-chain'
                          : 'on-chain'))}
                </Text>
                {s.explorer ? <ExplorerLink url={s.explorer} label="Transaction ↗" /> : null}
              </View>
            </View>
          </View>
        )
      })}
    </Card>
  )
}

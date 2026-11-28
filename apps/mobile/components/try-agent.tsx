// « Try the agent » : le service alimente ce coffre sur les marchés de démo (devnet) et l'agent trade pour lui.
// Le juré voit un achat, une demande ambre à approuver dans Approvals, et le coin piégé refusé on-chain.
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { ActionButton, Card, ExplorerLink } from '@/components/sift-ui'
import { appStyles, colors } from '@/constants/app-styles'
import { useOwner } from '@/hooks/use-guard'
import { useSettings } from '@/providers/settings-provider'

type Step = { symbol: string; kind: 'buy' | 'approval' | 'attack' | 'skipped'; ok: boolean; error: string | null; explorer: string | null }

const LINE: Record<Step['kind'], (s: Step) => { text: string; color: string }> = {
  buy: (s) => ({ text: s.ok ? `Bought ${s.symbol}: every check passed` : `${s.symbol}: buy refused (${s.error})`, color: s.ok ? colors.green : colors.red }),
  approval: (s) => ({ text: s.ok ? `${s.symbol} is amber: approve or reject it in Approvals` : `${s.symbol}: request failed (${s.error})`, color: colors.amber }),
  attack: (s) => ({ text: s.ok ? `${s.symbol}: the trapped buy went through (unexpected)` : `${s.symbol}: the agent was fooled, the program refused (${s.error})`, color: s.ok ? colors.amber : colors.red }),
  skipped: (s) => ({ text: `${s.symbol} is red: the agent did not even try`, color: colors.muted }),
}

export function TryAgentCard() {
  const owner = useOwner()
  const { apiUrl } = useSettings()
  const qc = useQueryClient()
  const [steps, setSteps] = useState<Step[] | null>(null)

  async function run() {
    if (!owner) throw new Error('Connect a wallet first')
    const res = await fetch(`${apiUrl}/demo/try`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ owner: owner.toBase58() }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`)
    setSteps(body.steps)
    await qc.invalidateQueries({ queryKey: ['vault'] })
    await qc.invalidateQueries({ queryKey: ['requests'] })
  }

  return (
    <Card>
      <Text style={appStyles.subtitle}>Try the agent</Text>
      <Text style={appStyles.muted}>
        The demo funds your vault on devnet replica markets (test USDC, no real money) and lets the agent trade for you:
        a green buy, an amber request for your thumb, and a booby-trapped coin. About 30 seconds.
      </Text>
      <ActionButton title="Try the agent" onPress={run} />
      {steps?.map((s) => {
        const l = LINE[s.kind](s)
        return (
          <View key={s.symbol + s.kind} style={{ gap: 2 }}>
            <Text style={[appStyles.text, { color: l.color }]}>{l.text}</Text>
            {s.explorer ? <ExplorerLink url={s.explorer} label="Transaction" /> : null}
          </View>
        )
      })}
    </Card>
  )
}

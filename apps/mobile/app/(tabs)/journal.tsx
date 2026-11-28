// Écran « Journal » : chaque décision de l'agent en une phrase, avec le lien explorateur devnet.
// Les refus on-chain (signature renseignée) prouvent que la garde est dans le programme.
import { useRouter } from 'expo-router'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { Banner, Card, CheckpointMini, ExplorerLink, Kicker, VerdictBadge } from '@/components/sift-ui'
import { explorerTx } from '@/constants/app-config'
import { appStyles, colors, verdictColor, verdictLabel } from '@/constants/app-styles'
import type { JournalEvent } from '@/lib/api'
import { ago, clock, short } from '@/lib/format'
import { eventKey, useJournal } from '@/providers/journal-provider'

const KIND: Record<JournalEvent['kind'], { label: string; color: string }> = {
  buy: { label: 'BOUGHT', color: colors.green },
  sell: { label: 'SOLD', color: colors.accent },
  refused: { label: 'REFUSED', color: colors.red },
  approval: { label: 'APPROVAL', color: colors.amber },
  kill: { label: 'KILL', color: colors.red },
}

/** Station du programme où le refus a eu lieu, d'après le code d'erreur du message. */
const STOP_AT: Record<string, number> = {
  Killed: 0,
  MintAuthorityActive: 1,
  FreezeAuthorityActive: 1,
  NotATokenMint: 1,
  MintMarketMismatch: 1,
  NotAManifestMarket: 1,
  PermanentDelegate: 1,
  TransferHook: 1,
  NonTransferable: 1,
  DefaultFrozen: 1,
  HighTransferFee: 1,
  NoAttestation: 2,
  BadAttestation: 2,
  WrongOracle: 2,
  AttestationMintMismatch: 2,
  AttestationExpired: 2,
  TokenFlagged: 3,
  NeedsOwnerApproval: 3,
  NotAmberVerdict: 3,
  OutsideCollar: 4,
  TooBig: 4,
  DailyBudgetExceeded: 4,
  BadExponent: 4,
}

function checkpointOf(e: JournalEvent): { kind: 'buy' | 'sell' | 'approval' | 'refused'; stopAt: number } {
  if (e.kind === 'buy') return { kind: 'buy', stopAt: 0 }
  if (e.kind === 'sell') return { kind: 'sell', stopAt: 0 }
  if (e.kind === 'approval') return { kind: 'approval', stopAt: 3 }
  const m = /(?:refused|failed) \((\w+)\)/.exec(e.message)
  return { kind: 'refused', stopAt: m && m[1] in STOP_AT ? STOP_AT[m[1]] : 0 }
}

function sentence(e: JournalEvent) {
  if (e.message) return e.message
  const coin = short(e.mint)
  switch (e.kind) {
    case 'buy':
      return `Bought ${e.size} of ${coin}${e.price !== null ? ` at ${e.price}` : ''}.`
    case 'sell':
      return `Sold ${e.size} of ${coin}${e.price !== null ? ` at ${e.price}` : ''}.`
    case 'refused':
      return `Tried to buy ${coin}; the program refused${e.reasons.length ? `: ${e.reasons.join(', ')}` : ''}.`
    case 'approval':
      return `Asked the owner to approve a buy of ${coin}.`
    case 'kill':
      return 'Kill switch triggered by the owner.'
  }
}

export default function JournalScreen() {
  const { events, error, lastFetch, refresh } = useJournal()
  const router = useRouter()
  const refused = events.filter((e) => e.kind === 'refused')
  const onChain = refused.filter((e) => e.signature).length

  return (
    <ScrollView
      style={appStyles.screen}
      contentContainerStyle={appStyles.scroll}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => void refresh()} tintColor={colors.muted} />}
    >
      <View style={{ gap: 2 }}>
        <Kicker>01 · ON-CHAIN AUDIT LEDGER</Kicker>
        <View style={appStyles.between}>
          <Text style={appStyles.subtitle}>
            {events.length} {events.length === 1 ? 'decision' : 'decisions'} · {onChain} refused on-chain
          </Text>
          <Text style={appStyles.muted}>{lastFetch ? `polled ${clock(lastFetch)}` : ''}</Text>
        </View>
      </View>
      {error ? <Banner tone="amber">Journal unavailable: {error}</Banner> : null}
      {events.length === 0 && !error ? <Text style={appStyles.muted}>No agent activity yet.</Text> : null}
      {events.map((e, idx) => {
        const k = KIND[e.kind] ?? { label: e.kind.toUpperCase(), color: colors.muted }
        const cp = checkpointOf(e)
        return (
          <Card key={eventKey(e)} style={e.kind === 'refused' ? { borderColor: colors.red + '77' } : undefined}>
            <View style={appStyles.between}>
              <View style={appStyles.row}>
                <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 11 }}>
                  {String(idx + 1).padStart(4, '0')}
                </Text>
                <Text style={{ color: k.color, fontSize: 12, fontFamily: 'Archivo_500Medium', letterSpacing: 1 }}>
                  {k.label}
                </Text>
              </View>
              <View style={appStyles.row}>
                {e.verdict !== null && e.kind !== 'sell' ? (
                  <VerdictBadge verdict={e.verdict} compact />
                ) : e.verdict !== null ? (
                  <Text style={{ color: verdictColor(e.verdict), fontSize: 11.5, fontFamily: 'Archivo_500Medium' }}>
                    {verdictLabel(e.verdict)} coin
                  </Text>
                ) : null}
                <Text style={appStyles.muted}>{ago(e.t)}</Text>
              </View>
            </View>
            <Text style={[appStyles.text, { lineHeight: 20 }]}>{sentence(e)}</Text>
            {e.kind === 'kill' ? null : <CheckpointMini kind={cp.kind} stopAt={cp.stopAt} />}
            <View style={appStyles.between}>
              {e.mint ? (
                <Pressable onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: e.mint } })}>
                  <Text style={[appStyles.link, { fontSize: 12 }]}>Coin {short(e.mint)}</Text>
                </Pressable>
              ) : (
                <View />
              )}
              {e.signature ? (
                <ExplorerLink
                  url={explorerTx(e.signature)}
                  label={e.kind === 'refused' ? 'Failed tx on Explorer' : 'Tx on Explorer'}
                />
              ) : e.kind === 'refused' ? (
                <Text style={appStyles.muted}>refused before sending</Text>
              ) : null}
            </View>
          </Card>
        )
      })}
    </ScrollView>
  )
}

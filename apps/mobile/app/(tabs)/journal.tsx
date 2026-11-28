// Écran « Journal » : chaque décision de l'agent en une phrase, avec le lien explorateur devnet.
// Les refus on-chain (signature renseignée) prouvent que la garde est dans le programme.
import { useRouter } from 'expo-router'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { Banner, Card, ExplorerLink, VerdictBadge } from '@/components/sift-ui'
import { explorerTx } from '@/constants/app-config'
import { appStyles, colors } from '@/constants/app-styles'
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
      <View style={appStyles.between}>
        <Text style={appStyles.muted}>
          {events.length} {events.length === 1 ? 'decision' : 'decisions'}, {refused.length} refused ({onChain} on-chain)
        </Text>
        <Text style={appStyles.muted}>{lastFetch ? `polled ${clock(lastFetch)}` : ''}</Text>
      </View>
      {error ? <Banner tone="amber">Journal unavailable: {error}</Banner> : null}
      {events.length === 0 && !error ? <Text style={appStyles.muted}>No agent activity yet.</Text> : null}
      {events.map((e) => {
        const k = KIND[e.kind] ?? { label: e.kind.toUpperCase(), color: colors.muted }
        return (
          <Card key={eventKey(e)} style={e.kind === 'refused' ? { borderColor: colors.red } : undefined}>
            <View style={appStyles.between}>
              <Text style={{ color: k.color, fontSize: 12, fontWeight: '800', letterSpacing: 1 }}>{k.label}</Text>
              <View style={appStyles.row}>
                {e.verdict !== null ? <VerdictBadge verdict={e.verdict} compact /> : null}
                <Text style={appStyles.muted}>{ago(e.t)}</Text>
              </View>
            </View>
            <Text style={[appStyles.text, { lineHeight: 20 }]}>{sentence(e)}</Text>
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

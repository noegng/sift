// Fiche d'un coin : les vrais chiffres face aux chiffres affichés, la phrase du verdict et ses raisons.
import { useQuery } from '@tanstack/react-query'
import { Stack, useLocalSearchParams } from 'expo-router'
import { RefreshControl, ScrollView, Text, View } from 'react-native'
import { Banner, Card, ExplorerLink, KV, Loading, SectionTitle, VerdictBadge } from '@/components/sift-ui'
import { explorerAddress } from '@/constants/app-config'
import { appStyles, colors, verdictColor } from '@/constants/app-styles'
import { api } from '@/lib/api'
import { age, clock, count, pct, pct100, short, usd } from '@/lib/format'
import { useSettings } from '@/providers/settings-provider'

export default function TokenScreen() {
  const { mint } = useLocalSearchParams<{ mint: string }>()
  const { apiUrl, loaded } = useSettings()
  const q = useQuery({
    queryKey: ['token', apiUrl, mint],
    queryFn: () => api.token(apiUrl, mint),
    enabled: loaded && !!mint,
  })
  const t = q.data

  return (
    <ScrollView
      style={appStyles.screen}
      contentContainerStyle={appStyles.scroll}
      refreshControl={
        <RefreshControl refreshing={q.isFetching} onRefresh={() => void q.refetch()} tintColor={colors.muted} />
      }
    >
      <Stack.Screen options={{ title: t ? t.symbol : 'Token' }} />
      {q.isLoading ? <Loading label="Computing verdict on live data…" /> : null}
      {q.error ? <Banner tone="amber">Risk data unavailable: {q.error.message}</Banner> : null}
      {t ? (
        <>
          <Card style={{ borderColor: verdictColor(t.verdict) }}>
            <View style={appStyles.between}>
              <View style={{ flexShrink: 1 }}>
                <Text style={appStyles.title}>{t.symbol}</Text>
                {t.name && t.name.toLowerCase() !== String(t.symbol).toLowerCase() ? <Text style={appStyles.muted}>{t.name}</Text> : null}
              </View>
              <VerdictBadge verdict={t.verdict} />
            </View>
            <Text style={[appStyles.text, { fontSize: 16, lineHeight: 22 }]}>{t.summary}</Text>
            {t.replicaOf ? (
              <Text style={{ color: colors.accent, fontSize: 13 }}>
                Devnet replica of {short(t.replicaOf, 6)} (mainnet). The verdict is computed on the real coin.
              </Text>
            ) : null}
            {t.replicas && t.replicas.length ? (
              <Text style={appStyles.muted}>Devnet replicas: {t.replicas.map((r) => short(r)).join(', ')}</Text>
            ) : null}
            <ExplorerLink url={explorerAddress(t.mint)} label={`Mint ${short(t.mint, 6)}`} />
          </Card>

          <SectionTitle>Real numbers vs. displayed numbers</SectionTitle>
          <Card>
            <KV k="Volume 1h (displayed)" v={usd(t.numbers.volume1h)} />
            <KV
              k="Volume 1h from humans"
              v={`${usd(t.numbers.volume1h * Math.max(0, t.numbers.organicShare1h))} (${pct(t.numbers.organicShare1h)})`}
              color={t.numbers.organicShare1h < 0.1 ? colors.red : undefined}
            />
            {t.details.numTraders1h !== null ? (
              <KV
                k="Traders 1h / organic buyers"
                v={`${count(t.details.numTraders1h)} / ${count(t.details.numOrganicBuyers1h)}`}
              />
            ) : null}
            <KV
              k="Top 10 wallets hold"
              v={pct100(t.numbers.top10Pct)}
              color={t.numbers.top10Pct > 50 ? colors.red : undefined}
            />
            <KV k="Holders" v={count(t.numbers.holders)} />
            <KV
              k="Mint authority"
              v={t.numbers.mintAuthority ? 'Revoked' : 'ACTIVE (can print tokens)'}
              color={t.numbers.mintAuthority ? colors.green : colors.red}
            />
            <KV
              k="Freeze authority"
              v={t.numbers.freezeAuthority ? 'Revoked' : 'ACTIVE (can freeze wallets)'}
              color={t.numbers.freezeAuthority ? colors.green : colors.red}
            />
            <KV
              k="Creator history"
              v={t.numbers.creatorRugs > 0 ? 'Creator rugged before' : 'No rug flagged'}
              color={t.numbers.creatorRugs > 0 ? colors.red : undefined}
            />
            {t.details.devMints !== null ? <KV k="Coins launched by creator" v={count(t.details.devMints)} /> : null}
            <KV k="Age" v={age(t.numbers.ageMin)} />
            <KV k="Price / liquidity" v={`${usd(t.usdPrice)} · ${usd(t.liquidity)}`} />
            {t.details.organicScore !== null ? (
              <KV
                k="Organic score (Jupiter)"
                v={`${t.details.organicScore.toFixed(0)}${t.details.organicScoreLabel ? ` · ${t.details.organicScoreLabel}` : ''}`}
              />
            ) : null}
            {t.details.rugcheckScore !== null ? <KV k="RugCheck score" v={String(t.details.rugcheckScore)} /> : null}
            {t.details.lpLockedPct !== null ? <KV k="LP locked" v={pct100(t.details.lpLockedPct)} /> : null}
            {t.details.launchpad ? <KV k="Launchpad" v={t.details.launchpad} /> : null}
          </Card>

          <SectionTitle>Why this verdict</SectionTitle>
          <Card>
            {t.reasons.length === 0 ? <Text style={appStyles.muted}>No risk signal found.</Text> : null}
            {t.reasons.map((r) => (
              <View key={r.code} style={{ gap: 2 }}>
                <Text style={appStyles.text}>• {r.text}</Text>
                <Text style={[appStyles.muted, { fontFamily: 'monospace', fontSize: 10 }]}>{r.code}</Text>
              </View>
            ))}
          </Card>

          <Text style={appStyles.muted}>
            Sources: Jupiter {t.sources.jupiter} · RugCheck {t.sources.rugcheck} · RPC {t.sources.rpc} · computed{' '}
            {clock(t.computedAt)}
          </Text>
          <Text style={appStyles.muted}>
            The guard program re-checks on-chain, at every buy, that the creator can no longer mint or freeze and that the coin has no Token-2022 trap, whatever the server says.
          </Text>
        </>
      ) : null}
    </ScrollView>
  )
}

// Écran « Trending » : coins du moment (données mainnet réelles via le serveur de risque),
// un badge par coin, les rouges repliés derrière le compteur « N hidden », onglet Verified à part.
import { useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { Banner, Card, Loading, Segmented, VerdictBadge } from '@/components/sift-ui'
import { AppConfig } from '@/constants/app-config'
import { appStyles, colors } from '@/constants/app-styles'
import { api, type FeedItem, type FeedList } from '@/lib/api'
import { clock, pct, pct100, usd } from '@/lib/format'
import { useSettings } from '@/providers/settings-provider'

type View_ = 'memes' | 'verified'

export default function TrendingScreen() {
  const { apiUrl, loaded } = useSettings()
  const [list, setList] = useState<FeedList>('trending1h')
  const [tab, setTab] = useState<View_>('memes')
  const [showHidden, setShowHidden] = useState(false)

  const feed = useQuery({
    queryKey: ['feed', apiUrl, list],
    queryFn: () => api.feed(apiUrl, list),
    enabled: loaded,
    refetchInterval: 60_000,
  })

  const { visible, hidden, verified } = useMemo(() => {
    const items = feed.data?.items ?? []
    const memes = items.filter((i) => !i.isVerified)
    return {
      visible: memes.filter((i) => i.verdict !== 2).sort((a, b) => a.verdict - b.verdict),
      hidden: memes.filter((i) => i.verdict === 2),
      verified: items.filter((i) => i.isVerified),
    }
  }, [feed.data])

  const counts = feed.data?.counts
  const hiddenCount = counts?.hidden ?? hidden.length

  return (
    <ScrollView
      style={appStyles.screen}
      contentContainerStyle={appStyles.scroll}
      refreshControl={
        <RefreshControl refreshing={feed.isFetching} onRefresh={() => void feed.refetch()} tintColor={colors.muted} />
      }
    >
      <Text style={[appStyles.muted, { fontStyle: 'italic' }]}>{AppConfig.tagline}</Text>
      <Segmented
        value={list}
        onChange={setList}
        options={[
          { value: 'trending1h', label: 'Trending 1h' },
          { value: 'trending5m', label: '5m' },
          { value: 'recent', label: 'New launches' },
        ]}
      />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'memes', label: `Memecoins${counts ? ` (${counts.green + counts.amber + counts.red})` : ''}` },
          { value: 'verified', label: `Verified${counts ? ` (${counts.verified})` : ''}` },
        ]}
      />

      {feed.isLoading ? <Loading label="Loading live mainnet data…" /> : null}
      {feed.error ? (
        <Banner tone="amber">
          Risk data unavailable. {feed.error.message} Your agent cannot buy without a fresh attestation; sells stay
          possible.
        </Banner>
      ) : null}

      {feed.data ? (
        <View style={appStyles.between}>
          <Text style={appStyles.muted}>Live mainnet data, {clock(feed.data.fetchedAt)}</Text>
          {counts ? (
            <Text style={appStyles.muted}>
              <Text style={{ color: colors.green, fontWeight: '800' }}>{counts.green}</Text> can buy{'   '}
              <Text style={{ color: colors.amber, fontWeight: '800' }}>{counts.amber}</Text> you decide{'   '}
              <Text style={{ color: colors.red, fontWeight: '800' }}>{counts.red}</Text> refused
            </Text>
          ) : null}
        </View>
      ) : null}

      {tab === 'memes' && feed.data ? (
        <>
          {hiddenCount > 0 ? (
            <Pressable onPress={() => setShowHidden((s) => !s)}>
              <Card style={{ borderColor: colors.red }}>
                <View style={appStyles.between}>
                  <Text style={{ color: colors.red, fontSize: 18, fontWeight: '800' }}>{hiddenCount} hidden</Text>
                  <Text style={appStyles.muted}>{showHidden ? 'Hide' : 'Show them'}</Text>
                </View>
                <Text style={appStyles.muted}>
                  Refused: bot volume, concentrated holders, live mint or freeze authority, or a creator who rugged
                  before. Your agent can never buy them.
                </Text>
              </Card>
            </Pressable>
          ) : null}
          {showHidden ? hidden.map((i) => <TokenRow key={i.mint} item={i} />) : null}
          {visible.map((i) => (
            <TokenRow key={i.mint} item={i} />
          ))}
          {visible.length === 0 && !feed.isLoading ? (
            <Text style={appStyles.muted}>No coin in this list passes the checks right now.</Text>
          ) : null}
        </>
      ) : null}

      {tab === 'verified' && feed.data ? (
        <>
          <Text style={appStyles.muted}>
            Assets verified by Jupiter (tokenized stocks, RWAs, wrapped BTC). Read-only: shown for reference, outside
            the agent mandate.
          </Text>
          {verified.map((i) => (
            <TokenRow key={i.mint} item={i} readOnly />
          ))}
        </>
      ) : null}
    </ScrollView>
  )
}

function TokenRow({ item, readOnly }: { item: FeedItem; readOnly?: boolean }) {
  const router = useRouter()
  const n = item.numbers
  const top = item.reasons[0]
  return (
    <Pressable onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: item.mint } })}>
      <Card>
        <View style={appStyles.between}>
          <View style={[appStyles.row, { flexShrink: 1 }]}>
            {item.icon ? (
              <Image source={{ uri: item.icon }} style={{ borderRadius: 14, height: 28, width: 28 }} />
            ) : (
              <View style={{ backgroundColor: colors.cardAlt, borderRadius: 14, height: 28, width: 28 }} />
            )}
            <View style={{ flexShrink: 1 }}>
              <Text style={appStyles.subtitle} numberOfLines={1}>
                {item.symbol}
              </Text>
              {item.name && item.name.toLowerCase() !== String(item.symbol).toLowerCase() ? (
                <Text style={appStyles.muted} numberOfLines={1}>
                  {item.name}
                </Text>
              ) : null}
            </View>
          </View>
          {readOnly ? <Text style={appStyles.muted}>Verified</Text> : <VerdictBadge verdict={item.verdict} />}
        </View>
        <View style={appStyles.between}>
          <Text style={appStyles.muted}>Vol 1h {usd(n.volume1h)}</Text>
          <Text style={appStyles.muted}>Human {pct(n.organicShare1h)}</Text>
          <Text style={appStyles.muted}>Top 10 {pct100(n.top10Pct)}</Text>
        </View>
        {top && !readOnly ? (
          <Text style={{ color: colors.muted, fontSize: 12 }} numberOfLines={2}>
            {top.text}
          </Text>
        ) : null}
        {item.replicaOf ? <Text style={[appStyles.muted, { color: colors.accent }]}>Devnet replica</Text> : null}
      </Card>
    </Pressable>
  )
}

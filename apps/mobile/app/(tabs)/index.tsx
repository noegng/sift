// Écran « Markets / Trending » : Design inspiré de Stocks.ai (Écran 2) & Sooth Blueprint.
// En haut : le Slab de télémétrie live + carrousel horizontal de cartes carrées pour les marchés de démo Manifest.
// En bas : la Watchlist de cartes horizontales 90px pour les coins live mainnet.
import { useQuery } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { Banner, Card, Kicker, Loading, ProgressBar, SectionTitle, Segmented, VerdictBadge } from '@/components/sift-ui'
import { appStyles, colors, fonts, verdictColor } from '@/constants/app-styles'
import { api, type FeedItem, type FeedList, type Replica } from '@/lib/api'
import { clock, pct, pct100, short, usd } from '@/lib/format'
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

  const recent = useQuery({
    queryKey: ['feed', apiUrl, 'recent'],
    queryFn: () => api.feed(apiUrl, 'recent'),
    enabled: loaded,
    refetchInterval: 60_000,
  })
  const recentCounts = recent.data?.counts

  const replicas = useQuery({
    queryKey: ['replicas', apiUrl],
    queryFn: () => api.replicas(apiUrl),
    enabled: loaded,
    staleTime: 60_000,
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

  const demoList = useMemo(() => {
    const all = replicas.data ?? []
    // Garde les 4 plus récentes répliques (le monde courant déployé sur Manifest).
    return [...all].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, 4)
  }, [replicas.data])

  const counts = feed.data?.counts
  const hiddenCount = counts?.hidden ?? hidden.length
  const totalMemes = counts ? counts.green + counts.amber + counts.red : visible.length + hidden.length

  return (
    <ScrollView
      style={appStyles.screen}
      contentContainerStyle={appStyles.scroll}
      refreshControl={
        <RefreshControl refreshing={feed.isFetching} onRefresh={() => void feed.refetch()} tintColor={colors.muted} />
      }
    >
      {/* Chiffre clé : nouveaux lancements notés rouges en ce moment (serif, accent rouge), pas de bloc coloré */}
      <View style={{ gap: 6, paddingTop: 6, paddingBottom: 10, borderBottomWidth: 1, borderColor: colors.border }}>
        <Text style={[appStyles.kicker, { letterSpacing: 1.8 }]}>Newest Solana coins · rated red, live</Text>
        <Text style={{ color: colors.red, fontFamily: fonts.serif, fontSize: 76, lineHeight: 80, letterSpacing: -1 }}>
          {recentCounts ? `${recentCounts.red} / ${recentCounts.red + recentCounts.amber + recentCounts.green}` : '…'}
        </Text>
        <Text style={{ color: colors.text, fontFamily: fonts.light, fontSize: 17, lineHeight: 23 }}>
          of the newest coins are rated red right now. Your agent cannot buy them.
        </Text>
        {recentCounts ? (
          <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 11 }}>
            {recentCounts.green} green · {recentCounts.amber} amber (your thumb) · {recentCounts.red} red (refused)
          </Text>
        ) : null}
      </View>

      {/* Carrousel horizontal "Portfolio" de cartes carrées 175×165 (Figma Stocks.ai Frame 1:150) */}
      {demoList.length > 0 ? (
        <View style={{ gap: 10 }}>
          <SectionTitle
            kicker="01 · DEVNET REPLICA MARKETS"
            right={
              <Text style={[appStyles.muted, { fontFamily: 'monospace', fontSize: 11 }]}>
                Manifest CLOB ({demoList.length})
              </Text>
            }
          >
            Demo Markets
          </SectionTitle>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {demoList.map((r) => (
              <ReplicaSquareCard key={r.devnetMint} replica={r} />
            ))}
          </ScrollView>
        </View>
      ) : null}

      <SectionTitle
        kicker="02 · MAINNET TELEMETRY"
        right={feed.data ? <Text style={appStyles.muted}>{clock(feed.data.fetchedAt)}</Text> : null}
      >
        Live Watchlist
      </SectionTitle>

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
          { value: 'memes', label: `Memecoins${counts ? ` (${totalMemes})` : ''}` },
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

      {tab === 'memes' && feed.data ? (
        <>
          {hiddenCount > 0 ? (
            <Pressable onPress={() => setShowHidden((s) => !s)}>
              <Card style={{ backgroundColor: '#1E1113', borderColor: colors.red + '88' }}>
                <View style={appStyles.between}>
                  <View style={appStyles.row}>
                    <View
                      style={{
                        alignItems: 'center',
                        backgroundColor: colors.red,
                        borderRadius: 12,
                        height: 24,
                        justifyContent: 'center',
                        paddingHorizontal: 8,
                      }}
                    >
                      <Text style={{ color: '#fff', fontSize: 11, fontFamily: 'Archivo_500Medium' }}>
                        {hiddenCount} HIDDEN
                      </Text>
                    </View>
                    <Text style={{ color: colors.red, fontSize: 14, fontFamily: 'Archivo_500Medium' }}>
                      Refused by the guard
                    </Text>
                  </View>
                  <Text style={{ color: colors.text, fontSize: 12, fontFamily: 'Archivo_500Medium' }}>
                    {showHidden ? 'Hide ↑' : 'Inspect →'}
                  </Text>
                </View>
                <Text style={appStyles.muted}>
                  Bot volume, concentrated holders, active mint/freeze authority, or a creator who rugged before.
                </Text>
              </Card>
            </Pressable>
          ) : null}
          {showHidden ? hidden.map((i, idx) => <WatchlistRow key={i.mint} item={i} index={idx + 1} />) : null}
          {visible.map((i, idx) => (
            <WatchlistRow key={i.mint} item={i} index={idx + 1} />
          ))}
          {visible.length === 0 && !feed.isLoading ? (
            <Text style={appStyles.muted}>No coin in this list passes the checks right now.</Text>
          ) : null}
        </>
      ) : null}

      {tab === 'verified' && feed.data ? (
        <>
          <Text style={appStyles.muted}>
            Assets verified by Jupiter (tokenized stocks, RWAs, wrapped BTC). Read-only: outside the agent mandate.
          </Text>
          {verified.map((i, idx) => (
            <WatchlistRow key={i.mint} item={i} index={idx + 1} readOnly />
          ))}
        </>
      ) : null}
    </ScrollView>
  )
}

/**
 * Carte carrée 178×166 calquée sur le Figma Stocks.ai Frame 1:151 ("Portfolio AAPL / TSLA").
 */
function ReplicaSquareCard({ replica }: { replica: Replica }) {
  const router = useRouter()
  const { apiUrl } = useSettings()
  const q = useQuery({
    queryKey: ['token', apiUrl, replica.devnetMint],
    queryFn: () => api.token(apiUrl, replica.devnetMint),
    staleTime: 45_000,
  })
  const t = q.data
  const v = t?.verdict ?? (replica.staged ? 2 : 0)
  const c = verdictColor(v)
  const organic = t?.numbers.organicShare1h ?? 0

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: replica.devnetMint } })}
      style={({ pressed }) => ({
        backgroundColor: '#1E1F23',
        borderColor: replica.staged ? c + '88' : colors.border,
        borderRadius: 16,
        borderWidth: 1,
        height: 152,
        justifyContent: 'space-between',
        opacity: pressed ? 0.85 : 1,
        padding: 14,
        width: 178,
      })}
    >
      {/* Top: 40x40 circle + Symbol + Sub */}
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 10 }}>
        {t?.icon ? (
          <Image source={{ uri: t.icon }} style={{ borderRadius: 20, height: 38, width: 38 }} />
        ) : (
          <View
            style={{
              alignItems: 'center',
              backgroundColor: c + '22',
              borderColor: c + '55',
              borderRadius: 19,
              borderWidth: 1,
              height: 38,
              justifyContent: 'center',
              width: 38,
            }}
          >
            <Text style={{ color: c, fontSize: 13, fontFamily: 'Archivo_500Medium' }}>
              {(replica.symbol || 'M').slice(0, 2).toUpperCase()}
            </Text>
          </View>
        )}
        <View style={{ flexShrink: 1 }}>
          <Text style={{ color: colors.white, fontSize: 15, fontFamily: 'Archivo_500Medium' }} numberOfLines={1}>
            {replica.symbol || short(replica.devnetMint, 4)}
          </Text>
          <Text style={{ color: replica.staged ? c : colors.muted, fontSize: 10.5 }} numberOfLines={1}>
            {replica.staged ? 'STAGED TRAP' : 'Manifest Replica'}
          </Text>
        </View>
      </View>

      {/* Middle: répartition humain / manufacturé du volume affiché (donnée réelle, pas de faux sparkline) */}
      <View style={{ gap: 6 }}>
        <View
          style={{
            backgroundColor: colors.cardAlt,
            borderRadius: 5,
            flexDirection: 'row',
            height: 10,
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              backgroundColor: c,
              width: `${Math.max(1.5, Math.min(100, organic * 100))}%`,
            }}
          />
        </View>
        <Text style={{ color: colors.muted, fontSize: 10.5 }} numberOfLines={1}>
          {t ? `${pct(organic)} human · top10 ${pct100(t.numbers.top10Pct)}` : 'Reading on-chain…'}
        </Text>
      </View>

      {/* Bottom: Price left + Verdict pill right */}
      <View style={appStyles.between}>
        <Text style={{ color: colors.white, fontFamily: 'monospace', fontSize: 13.5 }}>
          {t ? usd(t.numbers.volume1h) : 'devnet'}
        </Text>
        <VerdictBadge verdict={v} compact />
      </View>
    </Pressable>
  )
}

/**
 * Carte horizontale 88px calquée sur le Figma Stocks.ai Frame 1:112 ("Watchlist MSFT").
 */
function WatchlistRow({ item, index, readOnly }: { item: FeedItem; index: number; readOnly?: boolean }) {
  const router = useRouter()
  const n = item.numbers
  const top = item.reasons[0]
  const c = verdictColor(item.verdict)

  return (
    <Pressable onPress={() => router.push({ pathname: '/token/[mint]', params: { mint: item.mint } })}>
      <View
        style={{
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderRadius: 16,
          borderWidth: 1,
          gap: 10,
          padding: 14,
        }}
      >
        <View style={{ alignItems: 'center', flexDirection: 'row', gap: 12 }}>
          {/* 40x40 Circle Icon */}
          {item.icon ? (
            <Image source={{ uri: item.icon }} style={{ borderRadius: 20, height: 40, width: 40 }} />
          ) : (
            <View
              style={{
                alignItems: 'center',
                backgroundColor: colors.cardAlt,
                borderRadius: 20,
                height: 40,
                justifyContent: 'center',
                width: 40,
              }}
            >
              <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 11 }}>
                {String(index).padStart(2, '0')}
              </Text>
            </View>
          )}

          {/* Symbol & Name */}
          <View style={{ flex: 1 }}>
            <View style={{ alignItems: 'center', flexDirection: 'row', gap: 6 }}>
              <Text style={{ color: colors.white, fontSize: 15.5, fontFamily: 'Archivo_500Medium' }} numberOfLines={1}>
                {item.symbol}
              </Text>
              {item.hasReplica || item.replicaOf ? (
                <View
                  style={{
                    borderColor: colors.text,
                    borderWidth: 1,
                    borderRadius: 2,
                    paddingHorizontal: 5,
                    paddingVertical: 1,
                  }}
                >
                  <Text style={{ color: colors.text, fontFamily: 'monospace', fontSize: 9 }}>REPLICA</Text>
                </View>
              ) : null}
            </View>
            <Text style={{ color: colors.muted, fontSize: 11.5 }} numberOfLines={1}>
              {top && !readOnly ? top.text : item.name || 'No red flag in risk data'}
            </Text>
          </View>

          {/* Center Mini Spark Bar */}
          <View style={{ gap: 4, width: 64 }}>
            <ProgressBar value01={Math.max(0.06, n.organicShare1h)} color={c} height={5} />
            <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 10, textAlign: 'center' }}>
              {pct(n.organicShare1h)} org
            </Text>
          </View>

          {/* Right Volume & Verdict */}
          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <Text style={{ color: colors.white, fontSize: 15, fontFamily: 'Archivo_500Medium' }}>
              {usd(n.volume1h)}
            </Text>
            {readOnly ? <Kicker>VERIFIED</Kicker> : <VerdictBadge verdict={item.verdict} compact />}
          </View>
        </View>
      </View>
    </Pressable>
  )
}

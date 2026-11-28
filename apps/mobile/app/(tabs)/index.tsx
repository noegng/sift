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
import { api, type FeedItem, type FeedList } from '@/lib/api'
import { clock, pct, pct100, short, usd } from '@/lib/format'
import { useSettings } from '@/providers/settings-provider'

type View_ = 'memes' | 'verified'

/** Réplique du monde de démo, telle que `GET /world` la renvoie (services/agent). */
type WorldReplica = {
  symbol?: string
  devnetMint: string
  market?: string
  priceUsd?: number
  staged?: boolean
  mintAuthorityActive?: boolean
  freezeAuthorityActive?: boolean
  description?: string
  createdAt?: number
}

/**
 * Le serveur web expose le monde courant (`GET /world` → 4 marchés avec leur `priceUsd`).
 * Le serveur de risque seul ne l'a pas : on retombe alors sur le registre `/replicas`.
 */
async function fetchWorldReplicas(apiUrl: string): Promise<WorldReplica[]> {
  try {
    const res = await fetch(`${apiUrl}/world`, { headers: { accept: 'application/json' } })
    if (res.ok) {
      const body = (await res.json()) as { replicas?: WorldReplica[] }
      if (Array.isArray(body.replicas) && body.replicas.length > 0) return body.replicas
    }
  } catch {
    // `/world` absent (serveur de risque seul) ou réseau : on essaie le registre historique.
  }
  const replicas = await api.replicas(apiUrl)
  return replicas.map((r) => ({
    symbol: r.symbol,
    devnetMint: r.devnetMint,
    market: r.market,
    staged: r.staged,
    description: r.description,
    createdAt: r.createdAt,
  }))
}

/** Prix unitaire du coin répliqué : assez de chiffres pour les micro-capitalisations ($0.001004), jamais « $0 ». */
function priceUsd(v: number | null | undefined) {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) return 'n/a'
  if (v >= 1) return usd(v)
  if (v >= 0.01) return `$${Number(v.toPrecision(3))}`
  if (v >= 1e-6) return `$${Number(v.toPrecision(4))}`
  return `$${v.toExponential(2)}`
}

/** Bloc gris arrondi : remplace un chiffre pendant que la requête /token charge (jamais de « $0 »). */
function Skeleton({ width, height = 10 }: { width: number; height?: number }) {
  return <View style={{ backgroundColor: colors.pillDark, borderRadius: height / 2, height, width }} />
}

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
    queryKey: ['world-replicas', apiUrl],
    queryFn: () => fetchWorldReplicas(apiUrl),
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
    // Dédoublonne par mint (le registre historique contient plusieurs mondes) puis garde
    // les 4 répliques les plus récentes : le monde courant déployé sur Manifest.
    const byMint = new Map<string, WorldReplica>()
    for (const r of replicas.data ?? []) {
      if (!r?.devnetMint) continue
      const prev = byMint.get(r.devnetMint)
      if (!prev || (r.createdAt ?? 0) > (prev.createdAt ?? 0)) byMint.set(r.devnetMint, r)
    }
    return [...byMint.values()].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, 4)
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
            <Card
              onPress={() => setShowHidden((s) => !s)}
              style={{ backgroundColor: '#1E1113', borderColor: colors.red + '88' }}
            >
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
 * Le prix vient de `GET /world` (monde courant), le verdict de `GET /token/:devnetMint` (attestation live).
 */
function ReplicaSquareCard({ replica }: { replica: WorldReplica }) {
  const router = useRouter()
  const { apiUrl } = useSettings()
  const q = useQuery({
    queryKey: ['token', apiUrl, replica.devnetMint],
    queryFn: () => api.token(apiUrl, replica.devnetMint),
    staleTime: 45_000,
  })
  const t = q.data
  // Pendant le chargement on n'invente ni verdict ni chiffre : des blocs gris, puis la vraie donnée.
  const loading = q.isPending
  // Verdict uniquement depuis l'attestation live : en cas d'erreur on affiche « Unknown », jamais un vert inventé.
  const c = t ? verdictColor(t.verdict) : colors.muted
  const organic = t?.numbers.organicShare1h ?? 0
  const price = priceUsd(replica.priceUsd)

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
            {replica.staged ? 'STAGED' : 'Manifest Replica'}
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
          {loading ? null : (
            <View
              style={{
                backgroundColor: c,
                width: `${Math.max(1.5, Math.min(100, organic * 100))}%`,
              }}
            />
          )}
        </View>
        {loading ? (
          <Skeleton width={104} height={9} />
        ) : (
          <Text style={{ color: colors.muted, fontSize: 10.5 }} numberOfLines={1}>
            {t ? `${pct(organic)} human · top10 ${pct100(t.numbers.top10Pct)}` : 'Verdict unavailable'}
          </Text>
        )}
      </View>

      {/* Bottom: prix réel du coin répliqué + verdict live */}
      <View style={appStyles.between}>
        {replica.priceUsd === undefined || replica.priceUsd === null ? (
          <Skeleton width={64} height={13} />
        ) : (
          <Text style={{ color: colors.white, fontFamily: 'monospace', fontSize: 13.5 }} numberOfLines={1}>
            {price}
          </Text>
        )}
        {loading ? (
          <View style={{ backgroundColor: colors.pillDark, borderRadius: 999, height: 18, width: 62 }} />
        ) : (
          <VerdictBadge verdict={t?.verdict} compact />
        )}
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

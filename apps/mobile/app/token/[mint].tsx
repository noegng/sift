// Fiche d'un coin : Calquée sur l'Écran 3 du Figma Stocks.ai (Frame 1:19917 "Stock Details") & Sooth Blueprint.
// Symbole + Nom, Volume 1h en 37px avec décimales en #929292, ligne de statut Organic Volume,
// Histogramme vertical + barres comparatives, Grille Statistics 2 colonnes × 3 lignes, et CTA Pill 60px en bas.
import * as WebBrowser from 'expo-web-browser'
import { useQuery } from '@tanstack/react-query'
import { Stack, useLocalSearchParams } from 'expo-router'
import { RefreshControl, ScrollView, Text, View } from 'react-native'
import {
  ActionButton,
  Banner,
  Card,
  CheckpointMini,
  ExplorerLink,
  Kicker,
  KV,
  Loading,
  ProgressBar,
  SectionTitle,
  SplitAmount,
  VerdictBadge,
} from '@/components/sift-ui'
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

  const vColor = verdictColor(t?.verdict)
  const humanVol = t ? t.numbers.volume1h * Math.max(0, t.numbers.organicShare1h) : 0
  const isWash = t ? t.numbers.volume1h > 10_000 && t.numbers.organicShare1h < 0.01 : false

  return (
    <ScrollView
      style={appStyles.screen}
      contentContainerStyle={appStyles.scroll}
      refreshControl={
        <RefreshControl refreshing={q.isFetching} onRefresh={() => void q.refetch()} tintColor={colors.muted} />
      }
    >
      <Stack.Screen
        options={{
          title: t ? `${t.symbol} · Verdict` : 'Token Verdict',
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.text,
        }}
      />
      {q.isLoading ? <Loading label="Computing verdict on live data…" /> : null}
      {q.error ? <Banner tone="amber">Risk data unavailable: {q.error.message}</Banner> : null}
      {t ? (
        <>
          {/* Hero block inspired by Stocks.ai Frame 1:19931 - 1:19936 */}
          <View style={{ gap: 6, paddingHorizontal: 4, paddingTop: 4 }}>
            <View style={appStyles.between}>
              <View style={{ flexShrink: 1, gap: 2 }}>
                <Text
                  style={{ color: colors.white, fontSize: 26, fontFamily: 'Archivo_500Medium', letterSpacing: -0.6 }}
                >
                  {t.symbol}
                </Text>
                <Text style={{ color: colors.muted, fontSize: 13 }}>
                  {t.name && t.name.toLowerCase() !== String(t.symbol).toLowerCase() ? t.name : short(t.mint, 8)}
                </Text>
              </View>
              <VerdictBadge verdict={t.verdict} />
            </View>

            <View style={{ marginTop: 6 }}>
              <Kicker>1H DISPLAYED VOLUME</Kicker>
              <SplitAmount amount={t.numbers.volume1h} size={38} />
            </View>

            <View style={{ alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Text
                style={{
                  color: isWash || t.verdict === 2 ? colors.red : t.verdict === 1 ? colors.amber : colors.green,
                  fontSize: 15,
                  fontFamily: 'Archivo_500Medium',
                }}
              >
                {t.numbers.volume1h > 0
                  ? `↗ ${pct(t.numbers.organicShare1h)} Organic · ${usd(humanVol)} from humans`
                  : 'No 1h trading volume'}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 13 }}>Last hour</Text>
            </View>
          </View>

          {t.details.staged && t.details.description ? (
            <View
              style={{
                backgroundColor: colors.amber + '18',
                borderColor: colors.amber,
                borderRadius: 14,
                borderWidth: 1,
                gap: 4,
                padding: 12,
              }}
            >
              <Text
                style={{
                  color: colors.amber,
                  fontFamily: 'monospace',
                  fontSize: 10,
                  letterSpacing: 1,
                }}
              >
                STAGED BY US · PROMPT INJECTION
              </Text>
              <Text style={[appStyles.text, { fontStyle: 'italic' }]}>{t.details.description}</Text>
            </View>
          ) : null}

          {/* Visual Chart & Volume Breakdown Card (Stocks.ai Frame 1:19942 + 1:19953) */}
          <Card style={{ borderColor: vColor + '66', gap: 14 }}>
            <View style={appStyles.between}>
              <Kicker>ORGANIC VS. MANUFACTURED VOLUME</Kicker>
              {t.replicaOf ? (
                <Text style={{ color: colors.red, fontFamily: 'monospace', fontSize: 10 }}>DEVNET REPLICA</Text>
              ) : null}
            </View>

            <Text
              style={[
                appStyles.text,
                { color: vColor, fontSize: 14.5, fontFamily: 'Archivo_500Medium', lineHeight: 20 },
              ]}
            >
              {t.summary}
            </Text>

            {t.numbers.volume1h > 0 ? (
              <View style={{ gap: 12 }}>
                <View style={{ gap: 4 }}>
                  <View style={appStyles.between}>
                    <Text style={appStyles.muted}>Volume 1h shown</Text>
                    <Text style={[appStyles.text, { fontFamily: 'Archivo_500Medium' }]}>{usd(t.numbers.volume1h)}</Text>
                  </View>
                  <ProgressBar value01={1} color={colors.white} height={7} />
                </View>
                <View style={{ gap: 4 }}>
                  <View style={appStyles.between}>
                    <Text style={appStyles.muted}>From humans (Jupiter organic)</Text>
                    <Text style={[appStyles.text, { fontFamily: 'Archivo_500Medium' }]}>
                      {usd(humanVol)} · {pct(t.numbers.organicShare1h)}
                    </Text>
                  </View>
                  <ProgressBar value01={Math.max(0.03, t.numbers.organicShare1h)} color={colors.accent} height={7} />
                  {isWash ? (
                    <Text
                      style={{
                        color: verdictColor(t.verdict),
                        fontFamily: 'monospace',
                        fontSize: 10.5,
                      }}
                    >
                      99%+ BOT / WASH VOLUME
                    </Text>
                  ) : null}
                </View>
                {t.numbers.top10Pct >= 0 ? (
                  <View style={{ gap: 4 }}>
                    <View style={appStyles.between}>
                      <Text style={appStyles.muted}>Top 10 wallets hold</Text>
                      <Text style={[appStyles.text, { fontFamily: 'Archivo_500Medium' }]}>
                        {pct100(t.numbers.top10Pct)}
                      </Text>
                    </View>
                    <ProgressBar value01={t.numbers.top10Pct / 100} color={colors.accent} height={7} />
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Répartition honnête humain / manufacturé, à l'échelle du volume affiché. */}
            <View style={{ gap: 6, paddingTop: 2 }}>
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
                    backgroundColor: vColor,
                    width: `${Math.max(1.5, Math.min(100, t.numbers.organicShare1h * 100))}%`,
                  }}
                />
              </View>
              <View style={appStyles.between}>
                <Text style={appStyles.muted}>Human {pct(t.numbers.organicShare1h)}</Text>
                <Text style={appStyles.muted}>Manufactured {pct(1 - t.numbers.organicShare1h)}</Text>
              </View>
            </View>

            {/* 6-station checkpoint preview */}
            <View style={{ gap: 6 }}>
              <View style={appStyles.between}>
                <Kicker>GUARD PROGRAM CHECKPOINT</Kicker>
                <Text style={appStyles.muted}>
                  {t.verdict === 0
                    ? 'Passes all 6 stations'
                    : t.verdict === 1
                      ? 'Stops at station 04 (owner thumb)'
                      : !t.numbers.mintAuthority || !t.numbers.freezeAuthority
                        ? 'Stops at station 02 (on-chain mint)'
                        : 'Stops at station 04 (TokenFlagged)'}
                </Text>
              </View>
              <CheckpointMini
                kind={t.verdict === 0 ? 'buy' : t.verdict === 1 ? 'approval' : 'refused'}
                stopAt={!t.numbers.mintAuthority || !t.numbers.freezeAuthority ? 1 : 3}
              />
            </View>
          </Card>

          {/* Statistics 2-column × 3-row Grid (Stocks.ai Frame 1:20040 - 1:20051) */}
          <SectionTitle kicker="01 · ON-CHAIN GUARD VS. ORACLE">Statistics</SectionTitle>
          <Card>
            <View style={{ flexDirection: 'row', gap: 18 }}>
              {/* Left Column: On-Chain Guard Checks */}
              <View style={{ flex: 1, gap: 14 }}>
                <View style={appStyles.between}>
                  <Text style={appStyles.muted}>Mint Auth</Text>
                  <Text
                    style={{
                      color: t.numbers.mintAuthority ? colors.green : colors.red,
                      fontSize: 13.5,
                      fontFamily: 'Archivo_500Medium',
                    }}
                  >
                    {t.numbers.mintAuthority ? 'Revoked' : 'ACTIVE'}
                  </Text>
                </View>
                <View style={appStyles.between}>
                  <Text style={appStyles.muted}>Freeze Auth</Text>
                  <Text
                    style={{
                      color: t.numbers.freezeAuthority ? colors.green : colors.red,
                      fontSize: 13.5,
                      fontFamily: 'Archivo_500Medium',
                    }}
                  >
                    {t.numbers.freezeAuthority ? 'Revoked' : 'ACTIVE'}
                  </Text>
                </View>
                <View style={appStyles.between}>
                  <Text style={appStyles.muted}>Creator Rug</Text>
                  <Text
                    style={{
                      color: t.numbers.creatorRugs > 0 ? colors.red : colors.text,
                      fontSize: 13.5,
                      fontFamily: 'Archivo_500Medium',
                    }}
                  >
                    {t.numbers.creatorRugs > 0 ? 'Flagged' : 'Clean'}
                  </Text>
                </View>
              </View>

              <View style={{ backgroundColor: colors.border, width: 1 }} />

              {/* Right Column: Market & Holder Metrics */}
              <View style={{ flex: 1, gap: 14 }}>
                <View style={appStyles.between}>
                  <Text style={appStyles.muted}>Holders</Text>
                  <Text style={{ color: colors.white, fontSize: 13.5, fontFamily: 'Archivo_500Medium' }}>
                    {count(t.numbers.holders)}
                  </Text>
                </View>
                <View style={appStyles.between}>
                  <Text style={appStyles.muted}>Liquidity</Text>
                  <Text style={{ color: colors.white, fontSize: 13.5, fontFamily: 'Archivo_500Medium' }}>
                    {usd(t.liquidity)}
                  </Text>
                </View>
                <View style={appStyles.between}>
                  <Text style={appStyles.muted}>Age</Text>
                  <Text style={{ color: colors.white, fontSize: 13.5, fontFamily: 'Archivo_500Medium' }}>
                    {age(t.numbers.ageMin)}
                  </Text>
                </View>
              </View>
            </View>
          </Card>

          {/* Extended Details */}
          <SectionTitle kicker="02 · ATTESTED REASONS & HASH">Why this verdict</SectionTitle>
          <Card>
            {t.reasons.length === 0 ? <Text style={appStyles.muted}>No risk signal found.</Text> : null}
            {t.reasons.map((r) => (
              <View key={r.code} style={{ gap: 2 }}>
                <Text style={appStyles.text}>• {r.text}</Text>
                <Text style={[appStyles.muted, { fontFamily: 'monospace', fontSize: 10 }]}>{r.code}</Text>
              </View>
            ))}
            {t.details.organicScore !== null ? (
              <KV
                k="Organic score (Jupiter)"
                v={`${t.details.organicScore.toFixed(0)}${t.details.organicScoreLabel ? ` · ${t.details.organicScoreLabel}` : ''}`}
              />
            ) : null}
            {t.details.rugcheckScore !== null ? <KV k="RugCheck score" v={String(t.details.rugcheckScore)} /> : null}
            {t.details.lpLockedPct !== null ? <KV k="LP locked" v={pct100(t.details.lpLockedPct)} /> : null}
            {t.details.launchpad ? <KV k="Launchpad" v={t.details.launchpad} /> : null}
            {t.replicaOf ? (
              <KV
                k="Mainnet source coin"
                v={<ExplorerLink url={explorerAddress(t.replicaOf)} label={`${short(t.replicaOf, 6)} ↗`} />}
              />
            ) : null}
            {t.details.market ? (
              <KV
                k="Manifest market"
                v={<ExplorerLink url={explorerAddress(t.details.market)} label={`${short(t.details.market, 6)} ↗`} />}
              />
            ) : null}
            {t.details.reasonsHash ? (
              <View style={{ gap: 2, marginTop: 6 }}>
                <Text style={appStyles.muted}>reasons_hash (SHA-256 in the 115-byte attestation)</Text>
                <Text style={{ color: colors.text, fontFamily: 'monospace', fontSize: 10 }}>
                  {t.details.reasonsHash}
                </Text>
              </View>
            ) : null}
          </Card>

          {/* Sticky-style bottom Pill Button (Stocks.ai Frame 1:20061 "Buy Stocks" 60px white pill) */}
          <ActionButton
            title={`Inspect Mint ${short(t.mint, 5)} on Explorer ↗`}
            tone="accent"
            big
            onPress={async () => {
              await WebBrowser.openBrowserAsync(explorerAddress(t.mint))
            }}
          />

          <Text style={[appStyles.muted, { textAlign: 'center' }]}>
            Sources: Jupiter {t.sources.jupiter} · RugCheck {t.sources.rugcheck} · RPC {t.sources.rpc} · computed{' '}
            {clock(t.computedAt)}
          </Text>
        </>
      ) : null}
    </ScrollView>
  )
}

// Écran « Approvals » : demandes d'achat ambre en attente (comptes BuyRequest du programme),
// le propriétaire approuve (approve_buy → l'ordre part sur Manifest) ou refuse (cancel_buy), signé via MWA.
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { ActionButton, Banner, Card, ExplorerLink, Kicker, Loading, VerdictBadge } from '@/components/sift-ui'
import { RevealText } from '@/components/reveal-text'
import { explorerAddress } from '@/constants/app-config'
import { appStyles, colors } from '@/constants/app-styles'
import { useBuyRequests, useCanSign, useGuardActions, useOwner, useVault } from '@/hooks/use-guard'
import { api } from '@/lib/api'
import { short } from '@/lib/format'
import type { BuyRequest } from '@/lib/guard'
import { useSettings } from '@/providers/settings-provider'

export default function ApprovalsScreen() {
  const owner = useOwner()
  const vault = useVault()
  const requests = useBuyRequests()
  const now = useNow()
  const all = requests.data ?? []
  const waiting = all
    .filter((r) => r.createdAt + 600 > now / 1000)
    .sort((a, b) => a.createdAt + 600 - (b.createdAt + 600))
  const expired = all.filter((r) => r.createdAt + 600 <= now / 1000)
  const [showExpired, setShowExpired] = useState(false)

  return (
    <ScrollView
      style={appStyles.screen}
      contentContainerStyle={appStyles.scroll}
      refreshControl={
        <RefreshControl
          refreshing={requests.isFetching}
          onRefresh={() => void requests.refetch()}
          tintColor={colors.muted}
        />
      }
    >
      <View style={{ gap: 2 }}>
        <Kicker>01 · YOUR THUMB ON AMBER</Kicker>
        <RevealText style={appStyles.subtitle}>Pending approvals</RevealText>
      </View>
      <Text style={appStyles.muted}>Amber = you decide. One signature.</Text>
      {!owner ? (
        <Banner tone="muted">
          Load the live demo vault (or connect an MWA wallet) in the Vault tab to see pending requests.
        </Banner>
      ) : null}
      {owner && vault.data === null ? <Banner tone="muted">No vault yet: create it in the Vault tab.</Banner> : null}
      {vault.data?.killed ? (
        <Banner tone="red">Agent is killed: approvals are rejected by the program until you unkill.</Banner>
      ) : null}
      {requests.isLoading ? <Loading label="Reading buy requests on devnet…" /> : null}
      {requests.error ? <Banner tone="amber">Could not read requests: {requests.error.message}</Banner> : null}
      {requests.data && all.length === 0 ? <Text style={appStyles.muted}>No pending request.</Text> : null}
      {waiting.map((r) => (
        <RequestCard key={r.address.toBase58()} r={r} />
      ))}
      {waiting.length > 0 && expired.length > 0 ? (
        <Text style={appStyles.muted}>{expired.length} expired request(s) below.</Text>
      ) : null}
      {expired.length > 0 ? (
        <>
          <Pressable onPress={() => setShowExpired((s) => !s)}>
            <Card style={{ gap: 4 }}>
              <View style={appStyles.between}>
                <Text style={[appStyles.muted, { fontSize: 12.5 }]}>
                  Expired ({expired.length}) · the attestation is older than 10 min
                </Text>
                <Text style={{ color: colors.text, fontSize: 12, fontWeight: '700' }}>
                  {showExpired ? 'Hide ↑' : 'Review →'}
                </Text>
              </View>
            </Card>
          </Pressable>
          {showExpired ? expired.map((r) => <RequestCard key={r.address.toBase58()} r={r} />) : null}
        </>
      ) : null}
    </ScrollView>
  )
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

function RequestCard({ r }: { r: BuyRequest }) {
  const { apiUrl } = useSettings()
  const router = useRouter()
  const { approve, reject } = useGuardActions()
  const canSign = useCanSign()
  const vault = useVault()
  const now = useNow()
  const mint = r.mint.toBase58()
  const token = useQuery({ queryKey: ['token', apiUrl, mint], queryFn: () => api.token(apiUrl, mint), retry: false })
  // Le programme accepte l'approbation pendant 10 minutes après la demande (APPROVAL_WINDOW_S).
  const left = Math.floor(r.createdAt + 600 - now / 1000)
  const usdc = (Number(r.baseAtoms) * r.priceMantissa * 10 ** r.priceExponent) / 1e6
  const expired = left <= 0
  const t = token.data
  const c = vault.data
  const budgetShare = c && c.dailyBudget > BigInt(0) ? usdc / (Number(c.dailyBudget) / 1e6) : 0

  return (
    <Card style={{ borderColor: colors.amber + 'AA', gap: 10 }}>
      <View style={appStyles.between}>
        <Kicker>AMBER · YOU DECIDE</Kicker>
        <Text
          style={{
            color: expired ? colors.red : colors.amber,
            fontFamily: 'monospace',
            fontSize: 11,
          }}
        >
          {expired ? 'EXPIRED' : left >= 60 ? `${Math.floor(left / 60)}m ${left % 60}s` : `${left}s`}
        </Text>
      </View>

      <View style={appStyles.between}>
        <Pressable onPress={() => router.push({ pathname: '/token/[mint]', params: { mint } })}>
          <Text style={{ color: colors.white, fontSize: 24, fontFamily: 'Archivo_500Medium', letterSpacing: -0.6 }}>
            {t?.symbol || short(mint, 6)}
          </Text>
        </Pressable>
        <VerdictBadge verdict={t?.verdict ?? r.verdict} compact />
      </View>

      <Text style={appStyles.muted} numberOfLines={2}>
        {t?.reasons[0]?.text ?? t?.summary ?? 'New launch, thin data.'}
      </Text>

      <View style={appStyles.between}>
        <Text style={{ color: colors.white, fontSize: 20, fontFamily: 'Archivo_500Medium' }}>
          {usdc.toFixed(2)} USDC
        </Text>
        <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 11 }}>
          {c ? `${(budgetShare * 100).toFixed(0)}% of budget` : ''}
        </Text>
      </View>

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <ActionButton
            title="Approve"
            tone="green"
            iconGlyph="✓"
            disabled={expired || !canSign}
            onPress={() => approve(r)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <ActionButton title="Reject" tone="muted" iconGlyph="✕" disabled={!canSign} onPress={() => reject(r)} />
        </View>
      </View>

      <View style={appStyles.between}>
        <ExplorerLink url={explorerAddress(r.address.toBase58())} label="Request ↗" />
        {!canSign ? (
          <Text style={{ color: colors.muted, fontSize: 10.5 }}>Read-only · start a sandbox</Text>
        ) : expired ? (
          <Text style={{ color: colors.red, fontSize: 10.5 }}>Expired · reject it</Text>
        ) : null}
      </View>
    </Card>
  )
}

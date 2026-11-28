// Écran « Approvals » : demandes d'achat ambre en attente (comptes BuyRequest du programme),
// le propriétaire approuve (approve_buy → l'ordre part sur Manifest) ou refuse (cancel_buy), signé via MWA.
import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native'
import { ActionButton, Banner, Card, ExplorerLink, KV, Loading, VerdictBadge } from '@/components/sift-ui'
import { explorerAddress } from '@/constants/app-config'
import { appStyles, colors } from '@/constants/app-styles'
import { useBuyRequests, useGuardActions, useOwner, useVault } from '@/hooks/use-guard'
import { api } from '@/lib/api'
import { ago, price, short } from '@/lib/format'
import type { BuyRequest } from '@/lib/guard'
import { useSettings } from '@/providers/settings-provider'

export default function ApprovalsScreen() {
  const owner = useOwner()
  const vault = useVault()
  const requests = useBuyRequests()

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
      <Text style={appStyles.muted}>
        Amber coins (new launch, few holders, missing data) are never bought by the agent alone. It files a request
        on-chain; the order only goes out with your signature.
      </Text>
      {!owner ? <Banner tone="muted">Connect your wallet in the Vault tab to see pending requests.</Banner> : null}
      {owner && vault.data === null ? <Banner tone="muted">No vault yet: create it in the Vault tab.</Banner> : null}
      {vault.data?.killed ? (
        <Banner tone="red">Agent is killed: approvals are rejected by the program until you unkill.</Banner>
      ) : null}
      {requests.isLoading ? <Loading label="Reading buy requests on devnet…" /> : null}
      {requests.error ? <Banner tone="amber">Could not read requests: {requests.error.message}</Banner> : null}
      {requests.data && requests.data.length === 0 ? <Text style={appStyles.muted}>No pending request.</Text> : null}
      {requests.data?.map((r) => (
        <RequestCard key={r.address.toBase58()} r={r} />
      ))}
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
  const now = useNow()
  const mint = r.mint.toBase58()
  const token = useQuery({ queryKey: ['token', apiUrl, mint], queryFn: () => api.token(apiUrl, mint), retry: false })
  // Le programme accepte l'approbation pendant 10 minutes après la demande (APPROVAL_WINDOW_S).
  const left = Math.floor(r.createdAt + 600 - now / 1000)
  // Montant engagé : atomes de base × prix (atomes de quote par atome de base), en USDC (6 décimales).
  const usdc = (Number(r.baseAtoms) * r.priceMantissa * 10 ** r.priceExponent) / 1e6
  const expired = left <= 0
  const t = token.data

  return (
    <Card style={{ borderColor: colors.amber }}>
      <View style={appStyles.between}>
        <Pressable onPress={() => router.push({ pathname: '/token/[mint]', params: { mint } })}>
          <Text style={appStyles.subtitle}>{t?.symbol || short(mint, 6)}</Text>
          <Text style={appStyles.muted}>{t?.name || 'Open the coin'}</Text>
        </Pressable>
        <VerdictBadge verdict={t?.verdict ?? r.verdict} />
      </View>
      {t ? <Text style={appStyles.text}>{t.summary}</Text> : null}
      {t?.reasons.slice(0, 3).map((x) => (
        <Text key={x.code} style={appStyles.muted}>
          • {x.text}
        </Text>
      ))}
      <KV k="Amount" v={`${usdc.toFixed(2)} USDC`} />
      <KV k="Limit price" v={price(r.priceMantissa, r.priceExponent)} />
      <KV k="Requested" v={ago(r.createdAt)} />
      <KV
        k="Expires"
        v={expired ? 'expired' : left >= 60 ? `in ${Math.floor(left / 60)} min ${left % 60}s` : `in ${left}s`}
        color={expired ? colors.red : left < 60 ? colors.amber : undefined}
      />
      <ExplorerLink url={explorerAddress(r.address.toBase58())} label={`Request ${short(r.address.toBase58(), 6)}`} />
      <View style={appStyles.row}>
        <View style={{ flex: 1 }}>
          <ActionButton title="Approve" tone="green" disabled={expired} onPress={() => approve(r)} />
        </View>
        <View style={{ flex: 1 }}>
          <ActionButton title="Reject" tone="red" onPress={() => reject(r)} />
        </View>
      </View>
      {expired ? (
        <Text style={appStyles.muted}>The attestation expired: reject to close the request and recover its rent.</Text>
      ) : null}
    </Card>
  )
}

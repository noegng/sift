// Écran « Vault » : le coffre lu sur devnet (limites, budget, kill), sa création signée au téléphone,
// le gros bouton KILL et sa levée, et les réglages (URL du serveur, marché du KILL).
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { ActionButton, Banner, Card, ExplorerLink, Field, KV, Loading, SectionTitle } from '@/components/sift-ui'
import { WalletCard } from '@/components/wallet-card'
import { TryAgentCard } from '@/components/try-agent'
import { AppConfig, explorerAddress } from '@/constants/app-config'
import { appStyles, colors } from '@/constants/app-styles'
import { useGuardActions, useHealth, useOwner, useVault } from '@/hooks/use-guard'
import { atoms, clock, price, short, toAtoms } from '@/lib/format'
import { configPda, vaultPda } from '@/lib/guard'
import { useSettings } from '@/providers/settings-provider'

/** « USDC » de devnet utilisé comme quote sur les marchés Manifest de démo. */
const QUOTE_DECIMALS = 6
const U64_MAX = BigInt('18446744073709551615')

export default function VaultScreen() {
  const owner = useOwner()
  const vault = useVault()

  return (
    <ScrollView style={appStyles.screen} contentContainerStyle={appStyles.scroll} keyboardShouldPersistTaps="handled">
      <WalletCard />
      {owner ? (
        vault.isLoading ? (
          <Loading label="Reading vault on devnet…" />
        ) : vault.error ? (
          <Banner tone="amber">Could not read the vault on devnet: {vault.error.message}</Banner>
        ) : vault.data ? (
          <>
            <KillPanel killed={vault.data.killed} />
            {vault.data.killed ? null : <TryAgentCard />}
            <VaultCard />
          </>
        ) : (
          <CreateVault />
        )
      ) : null}
      <SettingsWrapper />
    </ScrollView>
  )
}

function KillPanel({ killed }: { killed: boolean }) {
  const { kill, unkill } = useGuardActions()
  return (
    <Card style={{ borderColor: killed ? colors.red : colors.border }}>
      {killed ? (
        <>
          <Text style={{ color: colors.red, fontSize: 18, fontWeight: '800' }}>Agent is KILLED</Text>
          <Text style={appStyles.muted}>
            The program rejects every buy and sell from the agent until you lift the kill.
          </Text>
          <ActionButton title="Unkill (resume agent)" tone="muted" onPress={unkill} />
        </>
      ) : (
        <>
          <ActionButton title="KILL" tone="red" big onPress={kill} />
          <Text style={appStyles.muted}>
            One signature: the program blocks the agent and cancels its open orders on Manifest. Only you can lift it.
          </Text>
        </>
      )}
    </Card>
  )
}

function VaultCard() {
  const owner = useOwner()!
  const { data: c, dataUpdatedAt } = useVault()
  if (!c) return null
  const vault = vaultPda(owner).toBase58()
  const config = configPda(owner).toBase58()
  const perTrade = c.maxQuotePerTrade ?? c.dailyBudget
  const spentPct = c.dailyBudget > BigInt(0) ? Number((c.spentToday * BigInt(10000)) / c.dailyBudget) / 100 : 0
  return (
    <>
      <SectionTitle right={<Text style={appStyles.muted}>read {clock(Math.floor(dataUpdatedAt / 1000))}</Text>}>
        Mandate (on-chain)
      </SectionTitle>
      <Card>
        <KV k="Status" v={c.killed ? 'KILLED' : 'Active'} color={c.killed ? colors.red : colors.green} />
        <KV k="Max per trade" v={`${atoms(perTrade, QUOTE_DECIMALS)} USDC`} />
        <KV k="Daily budget" v={`${atoms(c.dailyBudget, QUOTE_DECIMALS)} USDC`} />
        <KV k="Spent today" v={`${atoms(c.spentToday, QUOTE_DECIMALS)} USDC (${spentPct.toFixed(1)}%)`} />
        <View style={{ backgroundColor: colors.cardAlt, borderRadius: 4, height: 6, overflow: 'hidden' }}>
          <View
            style={{
              backgroundColor: spentPct > 90 ? colors.red : colors.green,
              height: 6,
              width: `${Math.min(100, spentPct)}%`,
            }}
          />
        </View>
        <KV k="Max size (base atoms)" v={c.maxBaseAtoms === U64_MAX ? 'no cap' : c.maxBaseAtoms.toString()} />
        <KV k="Price collar" v={`±${(c.collarBps / 100).toFixed(2)}%`} />
        <KV k="Reference price" v={price(c.refMantissa, c.refExponent)} />
        <KV k="Buy requests so far" v={String(c.requestNonce)} />
      </Card>
      <Card>
        <KV k="Vault (trader on Manifest)" v={<ExplorerLink url={explorerAddress(vault)} label={short(vault, 6)} />} />
        <KV k="Config account" v={<ExplorerLink url={explorerAddress(config)} label={short(config, 6)} />} />
        <KV
          k="Agent key"
          v={<ExplorerLink url={explorerAddress(c.bot.toBase58())} label={short(c.bot.toBase58(), 6)} />}
        />
        <KV
          k="Risk oracle key"
          v={<ExplorerLink url={explorerAddress(c.oracle.toBase58())} label={short(c.oracle.toBase58(), 6)} />}
        />
        <Text style={appStyles.muted}>
          The agent never holds the funds: the vault is a program address. The agent can only send orders the program
          checks.
        </Text>
      </Card>
    </>
  )
}

/** Lecture simple du mandat écrit en anglais (sur le téléphone, sans LLM) pour pré-remplir les limites. */
function parseMandate(text: string): { perTrade?: string; daily?: string } {
  const num = '(\\d+(?:\\.\\d+)?)'
  const per = new RegExp(`${num}\\s*(?:usdc|\\$|usd)?\\s*(?:per|a|each|/)\\s*(?:coin|trade|order|buy)`, 'i').exec(text)
  const day = new RegExp(`${num}\\s*(?:usdc|\\$|usd)?\\s*(?:per|a|each|/)\\s*day`, 'i').exec(text)
  return { perTrade: per?.[1], daily: day?.[1] }
}

function CreateVault() {
  const { createVault } = useGuardActions()
  const health = useHealth()
  const [mandate, setMandate] = useState(
    'Trade the clean memes of the moment, 25 USDC per coin, 100 USDC per day at most.',
  )
  // null = champ non modifié : on propose la variable d'environnement, sinon la clé exposée par /health.
  const [botInput, setBot] = useState<string | null>(null)
  const [oracleInput, setOracle] = useState<string | null>(null)
  const bot = botInput ?? (AppConfig.defaultBot || health.data?.bot || health.data?.agent || '')
  const oracle = oracleInput ?? (AppConfig.defaultOracle || health.data?.oracle || '')
  const [perTrade, setPerTrade] = useState('25')
  const [daily, setDaily] = useState('100')
  const [collar, setCollar] = useState('500')

  return (
    <>
      <SectionTitle>Create your vault</SectionTitle>
      <Card>
        <Text style={appStyles.muted}>
          No vault yet for this wallet. Describe the mandate, check the limits, then sign once: the program creates the
          vault and enforces these limits on every agent order.
        </Text>
        <Field
          label="Mandate"
          value={mandate}
          onChangeText={setMandate}
          multiline
          style={[appStyles.input, { fontFamily: undefined, minHeight: 60 }]}
        />
        <ActionButton
          title="Propose limits"
          tone="muted"
          onPress={async () => {
            const p = parseMandate(mandate)
            if (!p.perTrade && !p.daily)
              throw new Error('No amount found. Write e.g. "25 USDC per coin, 100 USDC per day".')
            if (p.perTrade) setPerTrade(p.perTrade)
            if (p.daily) setDaily(p.daily)
          }}
        />
        <Field label="Max per trade (USDC)" value={perTrade} onChangeText={setPerTrade} keyboardType="decimal-pad" />
        <Field label="Daily budget (USDC)" value={daily} onChangeText={setDaily} keyboardType="decimal-pad" />
        <Field
          label="Price collar (basis points)"
          value={collar}
          onChangeText={setCollar}
          keyboardType="number-pad"
          hint="500 = ±5% around the attested price"
        />
        <Field
          label="Agent public key (bot)"
          value={bot}
          onChangeText={setBot}
          placeholder="Base58 address of the agent"
          hint="Printed by the agent at startup. Only this key can place orders."
        />
        <Field
          label="Risk oracle public key"
          value={oracle}
          onChangeText={setOracle}
          placeholder="Base58 address of the oracle"
          hint={health.data?.oracle ? 'Read from the risk server /health' : 'Not exposed by the risk server: paste it.'}
        />
        <ActionButton
          title="Sign & create vault"
          tone="green"
          onPress={() => {
            const pt = toAtoms(perTrade, QUOTE_DECIMALS)
            const db = toAtoms(daily, QUOTE_DECIMALS)
            if (pt > db) throw new Error('Max per trade cannot exceed the daily budget')
            const bps = Number(collar)
            if (!Number.isInteger(bps) || bps < 0 || bps > 10000)
              throw new Error('Collar must be an integer between 0 and 10000')
            return createVault({
              bot,
              oracle,
              collarBps: bps,
              maxBaseAtoms: U64_MAX,
              maxQuotePerTrade: pt,
              dailyBudget: db,
              refMantissa: 1,
              refExponent: 0,
            })
          }}
        />
      </Card>
    </>
  )
}

function SettingsWrapper() {
  const s = useSettings()
  return <SettingsCard key={`${s.loaded}|${s.apiUrl}|${s.market}`} />
}

function SettingsCard() {
  const s = useSettings()
  const health = useHealth()
  // Monté avec key = réglages enregistrés : les champs repartent des valeurs stockées quand elles changent.
  const [api, setApi] = useState(s.apiUrl)
  const [market, setMarket] = useState(s.market)
  return (
    <>
      <SectionTitle>Settings</SectionTitle>
      <Card>
        <Field label="Risk server URL" value={api} onChangeText={setApi} keyboardType="url" />
        <Text style={appStyles.muted}>
          {health.isLoading
            ? 'Checking server…'
            : health.data
              ? `Server OK (${health.data.service ?? 'sift-risk'} ${health.data.version ?? ''})`
              : `Server unreachable: ${health.error?.message ?? ''}`}
        </Text>
        <Field
          label="Manifest market for KILL (optional)"
          value={market}
          onChangeText={setMarket}
          placeholder="Market where the vault has a seat"
          hint="Empty = ask the server, then look up markets of the coins the agent traded."
        />
        <View style={appStyles.row}>
          <View style={{ flex: 1 }}>
            <ActionButton
              title="Save"
              tone="muted"
              onPress={async () => {
                s.update({ apiUrl: api, market: market.trim() })
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <ActionButton title="Reset" tone="muted" onPress={async () => s.reset()} />
          </View>
        </View>
        <Text style={appStyles.muted}>Cluster: devnet · {AppConfig.networks[0].url}</Text>
      </Card>
    </>
  )
}

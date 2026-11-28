// Écran « Vault » : Inspiré de Stocks.ai (Écran 1 Onboarding + Écran 2 Hero Portfolio Value) & Sooth Blueprint.
// Chiffre géant centré avec décimales grisées, 2 gros boutons Pill côte à côte, grille 2×2 Blueprint.
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import {
  ActionButton,
  Banner,
  Card,
  ExplorerLink,
  Field,
  Kicker,
  KV,
  Loading,
  ProgressBar,
  SectionTitle,
  SplitAmount,
} from '@/components/sift-ui'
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
  const [showTry, setShowTry] = useState(true)

  return (
    <ScrollView style={appStyles.screen} contentContainerStyle={appStyles.scroll} keyboardShouldPersistTaps="handled">
      {!owner ? (
        <OnboardingHero />
      ) : vault.isLoading ? (
        <Loading label="Reading vault on devnet…" />
      ) : vault.error ? (
        <>
          <WalletCard />
          <Banner tone="amber">Could not read the vault on devnet: {vault.error.message}</Banner>
        </>
      ) : vault.data ? (
        <>
          <VaultHeroPanel killed={vault.data.killed} onToggleTry={() => setShowTry((s) => !s)} />
          {!vault.data.killed && showTry ? <TryAgentCard /> : null}
          <VaultBlueprintCard />
          <WalletCard />
        </>
      ) : (
        <>
          <WalletCard />
          <CreateVault />
        </>
      )}
      <SettingsWrapper />
    </ScrollView>
  )
}

/**
 * Écran 1 du Figma Stocks.ai (Frame 1:20065) adapté à l'état "Wallet non connecté" :
 * aperçu des cartes de protection en haut, grand titre éditorial, et bouton Pill blanc Connect Wallet.
 */
function OnboardingHero() {
  return (
    <View style={{ gap: 16 }}>
      <View
        style={{
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderRadius: 22,
          borderWidth: 1,
          gap: 14,
          overflow: 'hidden',
          padding: 20,
        }}
      >
        <Kicker>00 · SOVEREIGN AGENT CUSTODY ON SOLANA</Kicker>
        {/* Aperçu incliné inspiré de Frame 1:20072 */}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View
            style={{
              backgroundColor: '#142217',
              borderColor: colors.green + '66',
              borderRadius: 14,
              borderWidth: 1,
              flex: 1,
              gap: 6,
              padding: 12,
            }}
          >
            <Text style={{ color: colors.green, fontFamily: 'monospace', fontSize: 10 }}>✓ DCTY · GREEN</Text>
            <Text style={{ color: colors.white, fontSize: 17, fontFamily: 'Archivo_500Medium' }}>Bought $10</Text>
            <Text style={{ color: colors.muted, fontSize: 11 }}>Filled IOC on Manifest</Text>
          </View>
          <View
            style={{
              backgroundColor: '#251214',
              borderColor: colors.red + '77',
              borderRadius: 14,
              borderWidth: 1,
              flex: 1,
              gap: 6,
              padding: 12,
            }}
          >
            <Text style={{ color: colors.red, fontFamily: 'monospace', fontSize: 10 }}>✕ LMAO · STAGED TRAP</Text>
            <Text style={{ color: colors.white, fontSize: 17, fontFamily: 'Archivo_500Medium' }}>Refused</Text>
            <Text style={{ color: colors.muted, fontSize: 11 }}>MintAuthorityActive</Text>
          </View>
        </View>

        <Text
          style={{
            color: colors.white,
            fontSize: 34,
            fontFamily: 'Archivo_300Light',
            letterSpacing: -1.6,
            lineHeight: 34,
          }}
        >
          Your trading agent can&apos;t buy a rug.
        </Text>
        <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>
          The money sits in a Solana program that checks every buy on-chain and refuses flagged memecoins — even when
          the agent is fooled.
        </Text>
      </View>
      <WalletCard />
    </View>
  )
}

/**
 * Hero centré inspiré de Stocks.ai Frame 1:81 ("Portfolio Value $67,031.12" + 2 boutons Pill 57px).
 */
function VaultHeroPanel({ killed, onToggleTry }: { killed: boolean; onToggleTry: () => void }) {
  const { data: c } = useVault()
  const { kill, unkill } = useGuardActions()
  if (!c) return null

  const dailyUsd = Number(c.dailyBudget) / 10 ** QUOTE_DECIMALS
  const spentUsd = Number(c.spentToday) / 10 ** QUOTE_DECIMALS
  const remainingUsd = Math.max(0, dailyUsd - spentUsd)
  const perTradeUsd = Number(c.maxQuotePerTrade ?? c.dailyBudget) / 10 ** QUOTE_DECIMALS
  const collarPct = (c.collarBps / 100).toFixed(1)

  return (
    <View
      style={{
        alignItems: 'center',
        backgroundColor: colors.card,
        borderColor: killed ? colors.red : colors.border,
        borderRadius: 22,
        borderWidth: 1,
        gap: 14,
        paddingHorizontal: 18,
        paddingVertical: 22,
      }}
    >
      <Text style={{ color: colors.muted, fontSize: 15, fontFamily: 'Archivo_400Regular' }}>
        Daily Mandate Remaining
      </Text>
      <SplitAmount amount={remainingUsd} size={48} suffix={`/ $${dailyUsd.toFixed(0)}`} center />

      <View
        style={{
          alignItems: 'center',
          backgroundColor: (killed ? colors.red : colors.green) + '1A',
          borderColor: (killed ? colors.red : colors.green) + '66',
          borderRadius: 999,
          borderWidth: 1,
          flexDirection: 'row',
          gap: 7,
          paddingHorizontal: 14,
          paddingVertical: 6,
        }}
      >
        <View
          style={{
            backgroundColor: killed ? colors.red : colors.green,
            borderRadius: 4,
            height: 8,
            width: 8,
          }}
        />
        <Text
          style={{
            color: killed ? colors.red : colors.green,
            fontSize: 13,
            fontFamily: 'Archivo_500Medium',
          }}
        >
          {killed
            ? 'Agent is KILLED · all orders blocked'
            : `Guard Active · $${perTradeUsd}/trade · ±${collarPct}% collar`}
        </Text>
      </View>

      {/* Deux boutons Pill côte à côte (Stocks.ai Frame 1:91 Deposit / Withdraw) */}
      <View style={{ flexDirection: 'row', gap: 11, marginTop: 6, width: '100%' }}>
        <View style={{ flex: 1 }}>
          <ActionButton title="Try the agent" tone="muted" onPress={async () => onToggleTry()} />
        </View>
        <View style={{ flex: 1 }}>
          {killed ? (
            <ActionButton title="Unkill" tone="accent" iconGlyph="✓" onPress={unkill} />
          ) : (
            <ActionButton title="KILL Agent" tone="red" iconGlyph="✕" onPress={kill} />
          )}
        </View>
      </View>
    </View>
  )
}

function VaultBlueprintCard() {
  const owner = useOwner()!
  const { data: c, dataUpdatedAt } = useVault()
  if (!c) return null
  const vault = vaultPda(owner).toBase58()
  const config = configPda(owner).toBase58()
  const perTrade = c.maxQuotePerTrade ?? c.dailyBudget
  const spentPct = c.dailyBudget > BigInt(0) ? Number((c.spentToday * BigInt(10000)) / c.dailyBudget) / 100 : 0

  return (
    <>
      <SectionTitle
        kicker="01 · ON-CHAIN CONFIG PDA"
        right={<Text style={appStyles.muted}>read {clock(Math.floor(dataUpdatedAt / 1000))}</Text>}
      >
        Mandate &amp; Limits
      </SectionTitle>

      {/* Grille Blueprint 2x2 inspirée de Sooth */}
      <View
        style={{
          backgroundColor: colors.border,
          borderColor: colors.border,
          borderRadius: 16,
          borderWidth: 1,
          gap: 1,
          overflow: 'hidden',
        }}
      >
        <View style={{ flexDirection: 'row', gap: 1 }}>
          <View style={{ backgroundColor: colors.card, flex: 1, gap: 4, padding: 14 }}>
            <Kicker>MAX PER TRADE</Kicker>
            <Text style={{ color: colors.white, fontSize: 22, fontFamily: 'Archivo_500Medium' }}>
              ${atoms(perTrade, QUOTE_DECIMALS)}
            </Text>
            <Text style={appStyles.muted}>USDC cap per order</Text>
          </View>
          <View style={{ backgroundColor: colors.card, flex: 1, gap: 4, padding: 14 }}>
            <Kicker>DAILY BUDGET</Kicker>
            <Text style={{ color: colors.white, fontSize: 22, fontFamily: 'Archivo_500Medium' }}>
              ${atoms(c.dailyBudget, QUOTE_DECIMALS)}
            </Text>
            <Text style={appStyles.muted}>Reset 00:00 UTC</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 1 }}>
          <View style={{ backgroundColor: colors.card, flex: 1, gap: 4, padding: 14 }}>
            <Kicker>PRICE COLLAR</Kicker>
            <Text style={{ color: colors.white, fontSize: 22, fontFamily: 'Archivo_500Medium' }}>
              ±{(c.collarBps / 100).toFixed(2)}%
            </Text>
            <Text style={appStyles.muted}>Around oracle price</Text>
          </View>
          <View style={{ backgroundColor: colors.card, flex: 1, gap: 4, padding: 14 }}>
            <Kicker>BUY REQUESTS</Kicker>
            <Text style={{ color: colors.white, fontSize: 22, fontFamily: 'Archivo_500Medium' }}>
              {String(c.requestNonce)}
            </Text>
            <Text style={appStyles.muted}>Filed by agent</Text>
          </View>
        </View>
      </View>

      <Card>
        <KV k="Spent today" v={`${atoms(c.spentToday, QUOTE_DECIMALS)} USDC (${spentPct.toFixed(1)}%)`} />
        <ProgressBar value01={spentPct / 100} color={spentPct >= 100 ? colors.red : colors.accent} height={6} />
        <KV k="Max size (base atoms)" v={c.maxBaseAtoms === U64_MAX ? 'no cap' : c.maxBaseAtoms.toString()} />
        <KV k="Reference price" v={price(c.refMantissa, c.refExponent)} />
      </Card>

      <SectionTitle kicker="02 · SOVEREIGN ADDRESSES">Program Keys</SectionTitle>
      <Card>
        <KV
          k="Vault PDA (Manifest trader)"
          v={<ExplorerLink url={explorerAddress(vault)} label={`${short(vault, 6)} ↗`} />}
        />
        <KV k="Config PDA" v={<ExplorerLink url={explorerAddress(config)} label={`${short(config, 6)} ↗`} />} />
        <KV
          k="Agent key (bot)"
          v={<ExplorerLink url={explorerAddress(c.bot.toBase58())} label={`${short(c.bot.toBase58(), 6)} ↗`} />}
        />
        <KV
          k="Risk oracle key"
          v={<ExplorerLink url={explorerAddress(c.oracle.toBase58())} label={`${short(c.oracle.toBase58(), 6)} ↗`} />}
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
  const [botInput, setBot] = useState<string | null>(null)
  const [oracleInput, setOracle] = useState<string | null>(null)
  const bot = botInput ?? (AppConfig.defaultBot || health.data?.bot || health.data?.agent || '')
  const oracle = oracleInput ?? (AppConfig.defaultOracle || health.data?.oracle || '')
  const [perTrade, setPerTrade] = useState('25')
  const [daily, setDaily] = useState('100')
  const [collar, setCollar] = useState('500')

  return (
    <>
      <SectionTitle kicker="01 · INITIALIZE ON-CHAIN GUARD">Create your vault</SectionTitle>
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
          title="Propose limits from mandate"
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
          tone="accent"
          big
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
  const [api, setApi] = useState(s.apiUrl)
  const [market, setMarket] = useState(s.market)
  return (
    <>
      <SectionTitle kicker="03 · NETWORK & ORACLE">Settings</SectionTitle>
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

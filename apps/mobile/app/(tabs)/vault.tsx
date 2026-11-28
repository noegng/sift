// Écran « Vault » : Inspiré de Stocks.ai (Écran 1 Onboarding + Écran 2 Hero Portfolio Value) & Sooth Blueprint.
// Chiffre géant centré avec décimales grisées, 2 gros boutons Pill côte à côte, grille 2×2 Blueprint.
import { useState } from 'react'
import * as WebBrowser from 'expo-web-browser'
import { Pressable, ScrollView, Text, View } from 'react-native'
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
import { AsciiBills } from '@/components/ascii-bills'
import { RevealText } from '@/components/reveal-text'
import { AppConfig, explorerAddress, explorerTx } from '@/constants/app-config'
import { appStyles, colors } from '@/constants/app-styles'
import { useCanSign, useGuardActions, useHealth, useOwner, useOwnerKind, useVault } from '@/hooks/use-guard'
import { atoms, clock, price, short, toAtoms } from '@/lib/format'
import { configPda, vaultPda } from '@/lib/guard'
import { useJournal } from '@/providers/journal-provider'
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
      {/* L'argent est là, mais c'est le programme qui le garde : billets ASCII en fond de section. */}
      <AsciiBills height={112} />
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
 * Deux tuiles réelles : le dernier achat et le dernier refus du journal on-chain (aucune chaîne écrite en dur).
 * Toucher une tuile ouvre la transaction dans l'explorateur.
 */
function LiveDecisionTiles() {
  const { events } = useJournal()
  const buy = events.find((e) => e.kind === 'buy')
  const refused = events.find((e) => e.kind === 'refused')
  const code = refused ? /\((\w+)\)/.exec(refused.message ?? '')?.[1] : undefined
  const tile = (item: typeof buy, tone: 'green' | 'red', title: string, value: string, sub: string) => {
    if (!item) {
      return (
        <View
          style={{
            backgroundColor: colors.cardAlt,
            borderColor: colors.border,
            borderRadius: 14,
            borderWidth: 1,
            flex: 1,
            gap: 5,
            padding: 12,
          }}
        >
          <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 10 }}>{title}</Text>
          <Text style={{ color: colors.white, fontSize: 15, fontWeight: '600' }}>No decision yet</Text>
          <Text style={{ color: colors.muted, fontSize: 11 }}>Run the agent below</Text>
        </View>
      )
    }
    const c = tone === 'green' ? colors.green : colors.red
    const body = (
      <View
        style={{
          backgroundColor: tone === 'green' ? '#142217' : '#251214',
          borderColor: c + '66',
          borderRadius: 14,
          borderWidth: 1,
          flex: 1,
          gap: 5,
          padding: 12,
        }}
      >
        <Text style={{ color: c, fontFamily: 'monospace', fontSize: 10 }} numberOfLines={1}>
          {title} · {short(item.mint, 4)}
        </Text>
        <Text style={{ color: colors.white, fontSize: 16, fontWeight: '600' }}>{value}</Text>
        <Text style={{ color: colors.muted, fontSize: 11 }} numberOfLines={1}>
          {sub}
        </Text>
      </View>
    )
    return item.signature ? (
      <Pressable style={{ flex: 1 }} onPress={() => void WebBrowser.openBrowserAsync(explorerTx(item.signature!))}>
        {body}
      </Pressable>
    ) : (
      body
    )
  }

  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {tile(buy, 'green', '✓ BOUGHT', buy?.size ? `${buy.size}` : 'Bought', 'Filled on Manifest')}
      {tile(refused, 'red', '✕ REFUSED', 'Refused', code ?? 'on-chain refusal')}
    </View>
  )
}

/**
 * Écran 1 du Figma Stocks.ai (Frame 1:20065) adapté à l'état « aucun coffre » :
 * aperçu des décisions réelles, grand titre éditorial, puis les trois entrées (bac à sable / démo / MWA).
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
        <LiveDecisionTiles />

        <RevealText
          style={{
            color: colors.white,
            fontSize: 34,
            fontFamily: 'Archivo_300Light',
            letterSpacing: -1.6,
            lineHeight: 36,
          }}
        >
          {"Your trading agent can't buy a rug."}
        </RevealText>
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
  const canSign = useCanSign()
  const kind = useOwnerKind()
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
      <View style={{ alignItems: 'center', flexDirection: 'row', gap: 8 }}>
        <Text style={{ color: colors.muted, fontSize: 15, fontFamily: 'Archivo_400Regular' }}>
          Daily Mandate Remaining
        </Text>
        {kind !== 'mwa' ? (
          <View
            style={{
              backgroundColor: kind === 'sandbox' ? '#FFD84A' : colors.cardAlt,
              borderRadius: 4,
              paddingHorizontal: 6,
              paddingVertical: 2,
            }}
          >
            <Text
              style={{
                color: kind === 'sandbox' ? '#0D0D0D' : colors.muted,
                fontFamily: 'monospace',
                fontSize: 9.5,
                fontWeight: '800',
              }}
            >
              {kind === 'sandbox' ? 'SANDBOX' : 'READ ONLY'}
            </Text>
          </View>
        ) : null}
      </View>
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
            <ActionButton title="Unkill" tone="accent" iconGlyph="✓" disabled={!canSign} onPress={unkill} />
          ) : (
            <ActionButton title="KILL Agent" tone="red" iconGlyph="✕" disabled={!canSign} onPress={kill} />
          )}
        </View>
      </View>
      {!canSign ? (
        <Text style={[appStyles.muted, { textAlign: 'center' }]}>
          Owner actions are off: this demo vault is read-only. Start a sandbox vault to sign KILL yourself.
        </Text>
      ) : null}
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
  const [open, setOpen] = useState(false)
  if (s.loaded && s.apiUrl === AppConfig.defaultApiUrl && !s.market) {
    // Rien à régler : le serveur par défaut est celui qui sert l'app. On garde la porte entrouverte pour les curieux.
    return (
      <Pressable onPress={() => setOpen((o) => !o)} style={{ paddingVertical: 10 }}>
        <Text style={appStyles.muted}>{open ? '▾ Advanced' : '▸ Advanced (server URL, KILL market)'}</Text>
        {open ? <SettingsCard key={`${s.loaded}|${s.apiUrl}|${s.market}`} /> : null}
      </Pressable>
    )
  }
  return (
    <>
      <Text style={appStyles.muted}>▾ Advanced</Text>
      <SettingsCard key={`${s.loaded}|${s.apiUrl}|${s.market}`} />
    </>
  )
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

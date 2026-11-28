// Écran « Vault » : Inspiré de Stocks.ai (Écran 1 Onboarding + Écran 2 Hero Portfolio Value) & Sooth Blueprint.
// Chiffre géant centré avec décimales grisées, 2 gros boutons Pill côte à côte, grille 2×2 Blueprint.
import { useEffect, useState } from 'react'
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
  SectionTitle,
  SplitAmount,
} from '@/components/sift-ui'
import { WalletCard } from '@/components/wallet-card'
import { SandboxCard } from '@/components/sandbox-card'
import { TryAgentCard } from '@/components/try-agent'
import { AsciiBills } from '@/components/ascii-bills'
import { RevealText } from '@/components/reveal-text'
import { AppConfig, explorerAddress, explorerTx } from '@/constants/app-config'
import { appStyles, colors } from '@/constants/app-styles'
import { useCanSign, useGuardActions, useHealth, useOwner, useOwnerKind, useVault } from '@/hooks/use-guard'
import { atoms, short } from '@/lib/format'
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
        <NoVaultYet />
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
        <Kicker>00 · DEVNET</Kicker>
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
          The money sits in a program that refuses rugs.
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
        <Text style={{ color: colors.muted, fontSize: 15, fontFamily: 'Archivo_400Regular' }}>Budget left today</Text>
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
          {killed ? 'Agent is KILLED · all orders blocked' : `$${perTradeUsd}/trade · ±${collarPct}%`}
        </Text>
      </View>

      {/* Deux boutons Pill côte à côte (Stocks.ai Frame 1:91 Deposit / Withdraw) */}
      <View style={{ flexDirection: 'row', gap: 11, marginTop: 6, width: '100%' }}>
        <View style={{ flex: 1 }}>
          <ActionButton title="Try the agent" tone="muted" onPress={async () => onToggleTry()} quietSuccess />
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
        <Text style={[appStyles.muted, { textAlign: 'center' }]}>Read-only demo. Start a sandbox to sign.</Text>
      ) : null}
    </View>
  )
}

function VaultBlueprintCard() {
  const owner = useOwner()!
  const { data: c } = useVault()
  if (!c) return null
  const vault = vaultPda(owner).toBase58()
  const config = configPda(owner).toBase58()
  const perTrade = c.maxQuotePerTrade ?? c.dailyBudget
  const spentPct = c.dailyBudget > BigInt(0) ? Number((c.spentToday * BigInt(10000)) / c.dailyBudget) / 100 : 0

  return (
    <>
      <SectionTitle kicker="01 · LIMITS">Mandate &amp; Limits</SectionTitle>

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
            <Kicker>SPENT TODAY</Kicker>
            <Text
              style={{
                color: spentPct >= 100 ? colors.red : colors.white,
                fontSize: 22,
                fontFamily: 'Archivo_500Medium',
              }}
            >
              {spentPct.toFixed(0)}%
            </Text>
            <Text style={appStyles.muted}>of the daily budget</Text>
          </View>
        </View>
      </View>

      <SectionTitle kicker="02 · KEYS">Addresses</SectionTitle>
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
      </Card>
    </>
  )
}

/** Lecture simple du mandat écrit en anglais (sur le téléphone, sans LLM) pour pré-remplir les limites. */
/**
 * Aucun coffre lisible pour ce propriétaire : on laisse 2,5 s au RPC (le nœud peut être en retard juste après
 * la création) avant d'afficher « Create your vault ». Évite le flash du formulaire après le bac à sable.
 */
function NoVaultYet() {
  const kind = useOwnerKind()
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setSettled(true), 2500)
    return () => clearTimeout(t)
  }, [])
  if (!settled) return <Loading label="Reading vault on devnet…" />
  // Clé de bac à sable déjà générée (rechargement en cours de route) : on reprend le parcours, pas de formulaire.
  if (kind === 'sandbox') return <SandboxCard />
  return (
    <>
      <WalletCard />
      <CreateVaultCard />
    </>
  )
}

/**
 * Un wallet connecté sans coffre : un seul bouton, limites par défaut ($25/ordre, $100/jour, ±5 %).
 * Le formulaire détaillé (mandat, clés bot/oracle) a été retiré : il apparaissait à tort après la création
 * du coffre bac à sable et n'apportait rien au juré.
 */
function CreateVaultCard() {
  const { createVault } = useGuardActions()
  const health = useHealth()
  const bot = AppConfig.defaultBot || health.data?.bot || health.data?.agent || ''
  const oracle = AppConfig.defaultOracle || health.data?.oracle || ''

  return (
    <>
      <SectionTitle kicker="01 · VAULT">Create your vault</SectionTitle>
      <Card>
        <Text style={appStyles.muted}>$25 per trade, $100 per day, ±5 % around the attested price.</Text>
        <ActionButton
          title="Create my vault"
          tone="accent"
          big
          iconGlyph="⚡"
          onPress={() =>
            createVault({
              bot,
              oracle,
              collarBps: 500,
              maxBaseAtoms: U64_MAX,
              maxQuotePerTrade: BigInt(25) * BigInt(10 ** QUOTE_DECIMALS),
              dailyBudget: BigInt(100) * BigInt(10 ** QUOTE_DECIMALS),
              refMantissa: 1,
              refExponent: 0,
            })
          }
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
      <SectionTitle kicker="03 · NETWORK">Settings</SectionTitle>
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

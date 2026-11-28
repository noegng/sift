// « Start a sandbox vault » : clé devnet générée dans l'appareil, 0,05 SOL envoyés par le serveur, coffre créé et
// signé par le visiteur, puis l'agent trade pour lui. Tout est réel sur devnet ; le serveur ne détient aucune clé
// de propriétaire et chaque visiteur n'arrête que son propre coffre.
import type { Keypair } from '@solana/web3.js'
import { useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { ActionButton, ExplorerLink, Kicker } from '@/components/sift-ui'
import { Slider } from '@/components/slider'
import { appStyles, colors } from '@/constants/app-styles'
import { useHealth } from '@/hooks/use-guard'
import { api } from '@/lib/api'
import { configPda } from '@/lib/guard'
import { createSandboxVault } from '@/lib/sandbox'
import { formatError } from '@/utils/format-error'
import { useSandbox } from '@/providers/sandbox-provider'
import { useSettings } from '@/providers/settings-provider'
import { AppConfig } from '@/constants/app-config'

type StepState = 'idle' | 'run' | 'ok' | 'err'
type Step = { key: string; label: string; state: StepState; sig?: string | null; detail?: string }

const INITIAL: Step[] = [
  { key: 'keys', label: 'Key created here', state: 'idle' },
  { key: 'fund', label: '0.05 SOL received', state: 'idle' },
  { key: 'vault', label: 'Your vault created', state: 'idle' },
  { key: 'agent', label: 'The agent trades', state: 'idle' },
]

const MIN_LAMPORTS = 30_000_000 // 0,03 SOL : de quoi payer le rent du coffre et les frais

export function SandboxCard() {
  const { keypair, create, generate, commit, reset } = useSandbox()
  const { connection } = useMobileWallet()
  const { apiUrl, update } = useSettings()
  const health = useHealth()
  const qc = useQueryClient()
  const [steps, setSteps] = useState<Step[]>(INITIAL)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [blocked, setBlocked] = useState(false)
  const starting = useRef(false)
  // Clé générée par un essai précédent qui a échoué en route : on la réutilise (déjà financée, coffre peut-être
  // créé). Sans ça, chaque relance créait une nouvelle clé, coûtait 0,05 SOL et menait au plafond par IP (429).
  const pending = useRef<Keypair | null>(null)
  // Limites du coffre, réglées au curseur avant la création.
  const [perTrade, setPerTrade] = useState(25)
  const [daily, setDaily] = useState(100)
  const [collar, setCollar] = useState(5)

  function mark(key: string, state: StepState, patch: Partial<Step> = {}) {
    setSteps((prev) => prev.map((s) => (s.key === key ? { ...s, state, ...patch } : s)))
  }

  async function start() {
    if (busy || starting.current) return
    starting.current = true
    setBusy(true)
    setError(null)
    setBlocked(false)
    setSteps(INITIAL)
    let stage = 'keys'
    try {
      const kp = keypair ?? pending.current ?? (await generate())
      pending.current = kp
      mark('keys', 'ok', { detail: kp.publicKey.toBase58() })
      stage = 'fund'

      const lamports = await connection.getBalance(kp.publicKey)
      if (lamports < MIN_LAMPORTS) {
        mark('fund', 'run')
        const funded = await api.sandboxFund(apiUrl, kp.publicKey.toBase58())
        mark('fund', 'ok', { sig: funded.signature })
      } else {
        mark('fund', 'ok', { detail: 'already funded on devnet' })
      }

      stage = 'vault'
      const bot = health.data?.bot
      const oracle = health.data?.oracle
      if (!bot || !oracle) throw new Error('The risk server did not expose the demo agent or oracle key.')
      const existing = await connection.getAccountInfo(configPda(kp.publicKey))
      if (!existing) {
        mark('vault', 'run')
        const sig = await createSandboxVault({
          connection,
          keypair: kp,
          bot,
          oracle,
          collarBps: Math.round(collar * 100),
          perTradeUsd: perTrade,
          dailyUsd: daily,
        })
        mark('vault', 'ok', { sig })
      } else {
        mark('vault', 'ok', { detail: 'already on devnet' })
      }

      stage = 'agent'
      mark('agent', 'run')
      const res = await fetch(`${apiUrl}/demo/try`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ owner: kp.publicKey.toBase58() }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`)
      mark('agent', 'ok', { detail: `${(body.steps ?? []).length} agent decisions` })

      // Le parcours est fini : on publie la clé, l'app passe sur le coffre sans démonter cette carte en route.
      commit(kp)
      pending.current = null
      await qc.invalidateQueries({ queryKey: ['vault'] })
      await qc.invalidateQueries({ queryKey: ['requests'] })
      await qc.invalidateQueries({ queryKey: ['journal'] })
    } catch (e) {
      const msg = formatError(e)
      setError(msg)
      // Plafond du funder (429) ou funder à sec (503) au financement : proposer le coffre de démo en lecture seule.
      // Jamais après la création du coffre : « Inspect » efface la clé, on perdrait le coffre du visiteur.
      setBlocked(stage === 'fund' && /too many|429|daily sandbox|temporarily exhausted|retry in/i.test(msg))
      setSteps((prev) => prev.map((s) => (s.state === 'run' ? { ...s, state: 'err', detail: msg } : s)))
    } finally {
      setBusy(false)
      starting.current = false
    }
  }

  const started = steps.some((s) => s.state === 'ok')

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderColor: '#FFD84A66',
        borderRadius: 18,
        borderWidth: 1,
        gap: 12,
        padding: 16,
      }}
    >
      <View style={{ gap: 2 }}>
        <Kicker>01 · SANDBOX</Kicker>
        <Text style={{ color: colors.white, fontSize: 20, fontWeight: '700', letterSpacing: -0.4 }}>
          Try it yourself
        </Text>
      </View>
      <Text style={appStyles.muted}>0.05 SOL from the server. You sign everything.</Text>

      {steps.map((s) => (
        <View key={s.key} style={{ alignItems: 'flex-start', flexDirection: 'row', gap: 10 }}>
          <View
            style={{
              alignItems: 'center',
              backgroundColor:
                s.state === 'ok' ? colors.green + '22' : s.state === 'err' ? colors.red + '22' : colors.cardAlt,
              borderColor: s.state === 'ok' ? colors.green : s.state === 'err' ? colors.red : colors.border,
              borderRadius: 11,
              borderWidth: 1,
              height: 22,
              justifyContent: 'center',
              marginTop: 1,
              width: 22,
            }}
          >
            <Text
              style={{
                color: s.state === 'ok' ? colors.green : s.state === 'err' ? colors.red : colors.muted,
                fontSize: 11,
                fontWeight: '800',
              }}
            >
              {s.state === 'ok' ? '✓' : s.state === 'err' ? '✕' : s.state === 'run' ? '…' : '·'}
            </Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ color: s.state === 'idle' ? colors.muted : colors.text, fontSize: 13.5, fontWeight: '600' }}>
              {s.label}
            </Text>
            {s.detail && s.state !== 'err' ? (
              <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 10.5 }} numberOfLines={1}>
                {s.detail}
              </Text>
            ) : null}
            {s.sig ? (
              <ExplorerLink url={`https://explorer.solana.com/tx/${s.sig}?cluster=devnet`} label="Transaction ↗" />
            ) : null}
          </View>
        </View>
      ))}

      {error ? (
        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.red, fontSize: 12.5, lineHeight: 18 }} numberOfLines={4}>
            {error}
          </Text>
          {blocked ? (
            <ActionButton
              title="Inspect the demo vault instead"
              tone="muted"
              iconGlyph="→"
              onPress={async () => {
                let owner = AppConfig.defaultDemoOwner
                try {
                  const w = await api.world(apiUrl)
                  if (w.owner) owner = w.owner
                } catch {
                  // serveur sans /world : on garde la clé de démo déployée
                }
                pending.current = null
                await reset()
                update({ demoOwner: owner })
              }}
            />
          ) : null}
        </View>
      ) : null}

      {!started ? (
        <>
          <View style={{ gap: 14, marginTop: 2 }}>
            <Slider
              label="MAX PER TRADE"
              value={perTrade}
              min={5}
              max={Math.min(50, daily)}
              step={1}
              onChange={setPerTrade}
              format={(v) => `$${v}`}
            />
            <Slider
              label="DAILY BUDGET"
              value={daily}
              min={25}
              max={200}
              step={5}
              onChange={(v) => {
                setDaily(v)
                setPerTrade((p) => Math.min(p, v))
              }}
              format={(v) => `$${v}`}
            />
            <Slider
              label="PRICE COLLAR"
              value={collar}
              min={1}
              max={10}
              step={0.5}
              onChange={setCollar}
              format={(v) => `±${v}%`}
            />
          </View>
          <ActionButton
            title={busy ? 'Starting…' : 'Start my vault'}
            tone="accent"
            iconGlyph="⚡"
            big
            onPress={start}
          />
        </>
      ) : (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <ActionButton title="Run again" tone="muted" onPress={start} disabled={busy} />
          </View>
          <View style={{ flex: 1 }}>
            <ActionButton
              title="Reset sandbox"
              tone="muted"
              onPress={async () => {
                setSteps(INITIAL)
                setError(null)
                pending.current = null
                await reset()
              }}
            />
          </View>
        </View>
      )}
      <Text style={appStyles.muted}>Devnet only. The key never leaves this device.</Text>
    </View>
  )
}

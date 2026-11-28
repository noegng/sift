// Trois façons d'entrer : bac à sable devnet (clé générée ici, tout est signable), coffre de démo en lecture seule,
// ou wallet MWA (Android / Seeker) pour signer avec le téléphone.
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { PublicKey } from '@solana/web3.js'
import { Platform, Text, View } from 'react-native'
import { ActionButton, Card, ExplorerLink, Kicker, KV } from '@/components/sift-ui'
import { SandboxCard } from '@/components/sandbox-card'
import { AppConfig, explorerAddress } from '@/constants/app-config'
import { appStyles, colors } from '@/constants/app-styles'
import { useAccountGetBalance } from '@/features/account/use-account-get-balance'
import { lamportsToSol } from '@/utils/lamports-to-sol'
import { short } from '@/lib/format'
import { accountKey } from '@/lib/account-key'
import { api } from '@/lib/api'
import { isPubkey } from '@/lib/guard'
import { useSandbox } from '@/providers/sandbox-provider'
import { useSettings } from '@/providers/settings-provider'

export function WalletCard() {
  const { account, connect, disconnect } = useMobileWallet()
  const { keypair, reset } = useSandbox()
  const { apiUrl, demoOwner, update } = useSettings()
  const walletKey = accountKey(account)

  async function loadDemoVault() {
    let target = AppConfig.defaultDemoOwner
    try {
      const w = await api.world(apiUrl)
      if (w.owner && isPubkey(w.owner)) target = w.owner
    } catch {
      // /world indisponible sur un serveur risk seul : on utilise la clé de démo déployée sur devnet.
    }
    update({ demoOwner: target })
  }

  const connectMwa =
    Platform.OS !== 'web'
      ? async () => {
          update({ demoOwner: '' })
          await connect()
        }
      : undefined

  if (walletKey) {
    return <ConnectedWallet address={walletKey.toBase58()} kind="mwa" onDisconnect={disconnect} />
  }

  if (keypair) {
    return (
      <ConnectedWallet
        address={keypair.publicKey.toBase58()}
        kind="sandbox"
        onDisconnect={reset}
        onConnectMwa={connectMwa}
      />
    )
  }

  if (demoOwner && isPubkey(demoOwner)) {
    return (
      <ConnectedWallet
        address={demoOwner}
        kind="demo"
        onDisconnect={async () => {
          update({ demoOwner: '' })
        }}
        onConnectMwa={connectMwa}
        onStartSandbox={async () => {
          update({ demoOwner: '' })
        }}
      />
    )
  }

  return (
    <View style={{ gap: 14 }}>
      <SandboxCard />
      <Card style={{ gap: 12 }}>
        <View style={{ gap: 2 }}>
          <Kicker>02 · NO FUNDING NEEDED</Kicker>
          <Text style={appStyles.subtitle}>Or inspect the live demo vault</Text>
        </View>
        <Text style={appStyles.muted}>
          Read the deployed devnet vault on-chain (mandate, limits, pending amber requests) and run real agent
          scenarios. Owner-only signatures stay disabled: the key belongs to the demo, not to you.
        </Text>
        <ActionButton title="Inspect Live Demo Vault" tone="muted" onPress={loadDemoVault} />
        {Platform.OS !== 'web' ? (
          <>
            <Text style={appStyles.muted}>
              On a Solana Mobile Seeker or Android with an MWA wallet (Seed Vault / Fake Wallet): connect it to sign
              with your own key.
            </Text>
            <ActionButton
              title="Connect MWA Wallet"
              tone="muted"
              onPress={async () => {
                await connectMwa?.()
              }}
            />
          </>
        ) : null}
      </Card>
    </View>
  )
}

function ConnectedWallet({
  address,
  kind,
  onDisconnect,
  onConnectMwa,
  onStartSandbox,
}: {
  address: string
  kind: 'mwa' | 'sandbox' | 'demo'
  onDisconnect: () => Promise<void>
  onConnectMwa?: () => Promise<void>
  onStartSandbox?: () => Promise<void>
}) {
  const balance = useAccountGetBalance({ address: new PublicKey(address) })
  const title =
    kind === 'mwa' ? 'Owner wallet (MWA)' : kind === 'sandbox' ? 'Sandbox owner key' : 'Demo owner (read-only)'
  const tag = kind === 'mwa' ? null : kind === 'sandbox' ? 'SANDBOX' : 'READ ONLY'

  return (
    <Card style={{ gap: 10 }}>
      <View style={appStyles.between}>
        <View style={appStyles.row}>
          <Text style={appStyles.subtitle}>{title}</Text>
          {tag ? (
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
                {tag}
              </Text>
            </View>
          ) : null}
        </View>
        <ExplorerLink url={explorerAddress(address)} label={`${short(address, 6)} ↗`} />
      </View>
      <KV k="Balance (devnet)" v={balance.data !== undefined ? `${lamportsToSol(balance.data)} SOL` : '…'} />
      {kind === 'sandbox' ? (
        <Text style={appStyles.muted}>
          This key was generated on this device and never sent to the server. You sign KILL, Approve and Reject
          yourself.
        </Text>
      ) : kind === 'demo' ? (
        <Text style={appStyles.muted}>
          Read-only: the demo vault belongs to the project. Owner actions are disabled here; start a sandbox vault to
          sign them yourself.
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {onStartSandbox ? (
          <View style={{ flex: 1 }}>
            <ActionButton title="Start sandbox" tone="accent" onPress={onStartSandbox} />
          </View>
        ) : null}
        {onConnectMwa ? (
          <View style={{ flex: 1 }}>
            <ActionButton title="Use MWA" tone="muted" onPress={onConnectMwa} />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <ActionButton
            title={kind === 'mwa' ? 'Disconnect' : kind === 'sandbox' ? 'Reset sandbox' : 'Exit demo'}
            tone="muted"
            onPress={onDisconnect}
          />
        </View>
      </View>
    </Card>
  )
}

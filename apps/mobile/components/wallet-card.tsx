// Connexion du wallet (Mobile Wallet Adapter) + Mode Démo 1-tap pour les jurés sans wallet Android/Seeker.
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { PublicKey } from '@solana/web3.js'
import { Platform, Text, View } from 'react-native'
import { ActionButton, Card, ExplorerLink, Kicker, KV } from '@/components/sift-ui'
import { AppConfig, explorerAddress } from '@/constants/app-config'
import { appStyles, colors } from '@/constants/app-styles'
import { useAccountGetBalance } from '@/features/account/use-account-get-balance'
import { lamportsToSol } from '@/utils/lamports-to-sol'
import { short } from '@/lib/format'
import { accountKey } from '@/lib/account-key'
import { api } from '@/lib/api'
import { isPubkey } from '@/lib/guard'
import { useSettings } from '@/providers/settings-provider'

export function WalletCard() {
  const { account, connect, disconnect } = useMobileWallet()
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

  if (!account && demoOwner && isPubkey(demoOwner)) {
    return (
      <ConnectedWallet
        address={demoOwner}
        isDemo
        onDisconnect={async () => {
          update({ demoOwner: '' })
        }}
        onConnectMwa={
          Platform.OS !== 'web'
            ? async () => {
                update({ demoOwner: '' })
                await connect()
              }
            : undefined
        }
      />
    )
  }

  if (!account) {
    return (
      <Card style={{ gap: 12 }}>
        <View style={{ gap: 2 }}>
          <Kicker>01 · OWNER CUSTODY OR JURY PREVIEW</Kicker>
          <Text style={appStyles.subtitle}>Inspect or connect a vault</Text>
        </View>
        <Text style={appStyles.muted}>
          No wallet or devnet SOL on hand? Load the live devnet demo vault in one tap to inspect the on-chain mandate,
          pending amber approvals, and run live agent scenarios.
        </Text>
        <ActionButton title="Inspect the live demo vault" tone="accent" big onPress={loadDemoVault} />
        {Platform.OS !== 'web' ? (
          <>
            <Text style={appStyles.muted}>
              On a Solana Mobile Seeker or Android with an MWA wallet (Seed Vault / Fake Wallet): connect your own
              wallet to sign vault creation, amber approvals, and the kill switch.
            </Text>
            <ActionButton
              title="Connect MWA Wallet"
              tone="muted"
              onPress={async () => {
                await connect()
              }}
            />
          </>
        ) : null}
      </Card>
    )
  }

  if (!walletKey) {
    return (
      <Card>
        <Text style={appStyles.subtitle}>Owner wallet</Text>
        <Text style={appStyles.muted}>The saved wallet session could not be read. Disconnect and connect again.</Text>
        <ActionButton title="Disconnect" tone="muted" onPress={disconnect} />
      </Card>
    )
  }
  return <ConnectedWallet address={walletKey.toBase58()} onDisconnect={disconnect} />
}

function ConnectedWallet({
  address,
  isDemo,
  onDisconnect,
  onConnectMwa,
}: {
  address: string
  isDemo?: boolean
  onDisconnect: () => Promise<void>
  onConnectMwa?: () => Promise<void>
}) {
  const balance = useAccountGetBalance({ address: new PublicKey(address) })
  return (
    <Card style={{ gap: 10 }}>
      <View style={appStyles.between}>
        <View style={appStyles.row}>
          <Text style={appStyles.subtitle}>{isDemo ? 'Demo owner (read-only key)' : 'Owner wallet (MWA)'}</Text>
          {isDemo ? (
            <View
              style={{
                borderColor: colors.text,
                borderWidth: 1,
                borderRadius: 2,
                paddingHorizontal: 6,
                paddingVertical: 2,
              }}
            >
              <Text style={{ color: colors.text, fontFamily: 'monospace', fontSize: 9.5 }}>JURY DEMO</Text>
            </View>
          ) : null}
        </View>
        <ExplorerLink url={explorerAddress(address)} label={`${short(address, 6)} ↗`} />
      </View>
      <KV k="Balance (devnet)" v={balance.data !== undefined ? `${lamportsToSol(balance.data)} SOL` : '…'} />
      {isDemo ? (
        <Text style={appStyles.muted}>
          Reading the real devnet vault on-chain. Agent scenarios above send real transactions; owner-only signatures
          (KILL / Approve) require an MWA wallet on Android.
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {onConnectMwa ? (
          <View style={{ flex: 1 }}>
            <ActionButton title="Switch to MWA" tone="accent" onPress={onConnectMwa} />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <ActionButton title={isDemo ? 'Exit Demo Vault' : 'Disconnect'} tone="muted" onPress={onDisconnect} />
        </View>
      </View>
    </Card>
  )
}

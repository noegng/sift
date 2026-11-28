// Connexion du wallet (Mobile Wallet Adapter, via le provider du template Solana Mobile).
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { PublicKey } from '@solana/web3.js'
import { Text, View } from 'react-native'
import { ActionButton, Card, ExplorerLink, KV } from '@/components/sift-ui'
import { explorerAddress } from '@/constants/app-config'
import { appStyles } from '@/constants/app-styles'
import { useAccountGetBalance } from '@/features/account/use-account-get-balance'
import { lamportsToSol } from '@/utils/lamports-to-sol'
import { short } from '@/lib/format'
import { accountKey } from '@/lib/account-key'

export function WalletCard() {
  const { account, connect, disconnect } = useMobileWallet()

  if (!account) {
    return (
      <Card>
        <Text style={appStyles.subtitle}>Owner wallet</Text>
        <Text style={appStyles.muted}>
          Connect the wallet that owns the vault. It signs the vault creation, amber approvals and the kill switch.
          Devnet only.
        </Text>
        <ActionButton
          title="Connect wallet"
          onPress={async () => {
            await connect()
          }}
        />
      </Card>
    )
  }
  const key = accountKey(account)
  if (!key) {
    return (
      <Card>
        <Text style={appStyles.subtitle}>Owner wallet</Text>
        <Text style={appStyles.muted}>The saved wallet session could not be read. Disconnect and connect again.</Text>
        <ActionButton title="Disconnect" tone="muted" onPress={disconnect} />
      </Card>
    )
  }
  return <ConnectedWallet address={key.toBase58()} onDisconnect={disconnect} />
}

function ConnectedWallet({ address, onDisconnect }: { address: string; onDisconnect: () => Promise<void> }) {
  const balance = useAccountGetBalance({ address: new PublicKey(address) })
  return (
    <Card>
      <View style={appStyles.between}>
        <Text style={appStyles.subtitle}>Owner wallet</Text>
        <ExplorerLink url={explorerAddress(address)} label={short(address, 6)} />
      </View>
      <KV k="Balance (devnet)" v={balance.data !== undefined ? `${lamportsToSol(balance.data)} SOL` : '…'} />
      <ActionButton title="Disconnect" tone="muted" onPress={onDisconnect} />
    </Card>
  )
}

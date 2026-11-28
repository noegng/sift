import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PropsWithChildren } from 'react'
import { NetworkProvider } from '@/features/network/network-provider'
import { MobileWalletProvider } from '@wallet-ui/react-native-web3js'
import { useNetwork } from '@/features/network/use-network'
import { SettingsProvider } from '@/providers/settings-provider'
import { SandboxProvider } from '@/providers/sandbox-provider'
import { JournalProvider } from '@/providers/journal-provider'
import { AppConfig } from '@/constants/app-config'

// Nom affiché par le wallet (Fake Wallet, Seed Vault…) au moment de l'autorisation MWA.
const identity = { name: AppConfig.name }
const queryClient = new QueryClient()
export function AppProviders({ children }: PropsWithChildren) {
  return (
    <QueryClientProvider client={queryClient}>
      <SettingsProvider>
        <SandboxProvider>
          <NetworkProvider>
            <SolanaNetworkProvider>
              <JournalProvider>{children}</JournalProvider>
            </SolanaNetworkProvider>
          </NetworkProvider>
        </SandboxProvider>
      </SettingsProvider>
    </QueryClientProvider>
  )
}

// Provider du template : un seul réseau ici (devnet), cf. AppConfig.networks.
function SolanaNetworkProvider({ children }: PropsWithChildren) {
  const { selectedNetwork } = useNetwork()
  return (
    <MobileWalletProvider chain={selectedNetwork.id} endpoint={selectedNetwork.url} identity={identity}>
      {children}
    </MobileWalletProvider>
  )
}

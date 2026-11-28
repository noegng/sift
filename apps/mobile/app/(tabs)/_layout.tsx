import { Ionicons } from '@expo/vector-icons'
import type React from 'react'
import { Tabs, useRouter } from 'expo-router'
import { ColorValue, Pressable, Text } from 'react-native'
import { colors } from '@/constants/app-styles'
import { useBuyRequests, useVault } from '@/hooks/use-guard'

// Icônes en caractères simples : le template n'embarque pas de police d'icônes.
// Icônes de la barre d'onglets : Ionicons (même jeu partout, pas d'emoji).
const icon = (name: React.ComponentProps<typeof Ionicons>['name']) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Ionicons name={name} size={22} color={color as string} />
  }

function KillShortcut() {
  const router = useRouter()
  const vault = useVault()
  const killed = vault.data?.killed
  return (
    <Pressable
      onPress={() => router.navigate('/vault')}
      style={{
        backgroundColor: killed ? colors.cardAlt : colors.killBg,
        borderRadius: 999,
        marginRight: 12,
        paddingHorizontal: 12,
        paddingVertical: 5,
      }}
    >
      <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800', letterSpacing: 1 }}>
        {killed ? 'KILLED' : 'KILL'}
      </Text>
    </Pressable>
  )
}

export default function TabsLayout() {
  const requests = useBuyRequests()
  // Une demande reste ouverte (même expirée) tant que le propriétaire ne l'a pas fermée.
  const pending = requests.data?.length ?? 0
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.text,
        headerRight: () => <KillShortcut />,
        sceneStyle: { backgroundColor: colors.bg },
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Trending', headerTitle: 'Sift', tabBarIcon: icon('pulse-outline') }} />
      <Tabs.Screen name="vault" options={{ title: 'Vault', tabBarIcon: icon('wallet-outline') }} />
      <Tabs.Screen
        name="approvals"
        options={{ title: 'Approvals', tabBarIcon: icon('checkmark-done-outline'), tabBarBadge: pending > 0 ? pending : undefined }}
      />
      <Tabs.Screen name="journal" options={{ title: 'Journal', tabBarIcon: icon('list-outline') }} />
    </Tabs>
  )
}

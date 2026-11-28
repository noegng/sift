import { SceneBackdrop } from '@/components/atmosphere'
import { Ionicons } from '@expo/vector-icons'
import type React from 'react'
import { useEffect, useState } from 'react'
import { Tabs, useRouter } from 'expo-router'
import { ColorValue, Pressable, Text, View } from 'react-native'
import { colors } from '@/constants/app-styles'
import { useBuyRequests, useCanSign, useIsDemoOwner, useOwner, useVault } from '@/hooks/use-guard'
import { short } from '@/lib/format'

const icon = (name: React.ComponentProps<typeof Ionicons>['name']) =>
  function TabIcon({ color, focused }: { color: ColorValue; focused: boolean }) {
    return (
      <View
        style={{
          alignItems: 'center',
          backgroundColor: focused ? colors.cardAlt : 'transparent',
          borderRadius: 12,
          height: 32,
          justifyContent: 'center',
          width: 44,
        }}
      >
        <Ionicons name={name} size={20} color={color as string} />
      </View>
    )
  }

function HeaderRight() {
  const router = useRouter()
  const owner = useOwner()
  const isDemo = useIsDemoOwner()
  const canSign = useCanSign()
  const vault = useVault()
  const killed = vault.data?.killed
  return (
    <View style={{ alignItems: 'center', flexDirection: 'row', gap: 8, marginRight: 14 }}>
      {owner ? (
        <Pressable
          onPress={() => router.navigate('/vault')}
          style={{
            alignItems: 'center',
            backgroundColor: colors.card,
            borderColor: isDemo ? colors.text : colors.border,
            borderRadius: 999,
            borderWidth: 1,
            flexDirection: 'row',
            gap: 5,
            paddingHorizontal: 10,
            paddingVertical: 6,
          }}
        >
          {isDemo ? <Text style={{ color: colors.text, fontFamily: 'monospace', fontSize: 10 }}>DEMO</Text> : null}
          <Text style={{ color: colors.muted, fontFamily: 'monospace', fontSize: 11 }}>
            {short(owner.toBase58(), 4)}
          </Text>
        </Pressable>
      ) : null}
      <Pressable
        onPress={() => router.navigate('/vault')}
        style={{
          alignItems: 'center',
          backgroundColor: killed ? colors.cardAlt : canSign ? colors.killBg : 'transparent',
          borderColor: killed ? colors.border : canSign ? colors.killBg : colors.muted + '77',
          borderRadius: 999,
          borderWidth: 1,
          flexDirection: 'row',
          gap: 5,
          paddingHorizontal: 13,
          paddingVertical: 6,
        }}
      >
        {canSign ? (
          <View
            style={{
              backgroundColor: killed ? colors.muted : colors.white,
              borderRadius: 3,
              height: 6,
              width: 6,
            }}
          />
        ) : (
          <Text style={{ color: colors.muted, fontSize: 10 }}>🔒</Text>
        )}
        <Text
          style={{
            color: canSign ? '#fff' : colors.muted,
            fontSize: 11.5,
            fontFamily: 'Archivo_500Medium',
            letterSpacing: 1,
          }}
        >
          {killed ? 'KILLED' : 'KILL'}
        </Text>
      </Pressable>
    </View>
  )
}

export default function TabsLayout() {
  const requests = useBuyRequests()
  // Date.now() n'est pas appelé pendant le rendu (règle de pureté du compilateur React) : on rafraîchit le badge
  // toutes les 5 s, ce qui suffit pour retirer les demandes expirées (fenêtre de 10 min).
  const [nowSec, setNowSec] = useState(0)
  useEffect(() => {
    const tick = () => setNowSec(Date.now() / 1000)
    tick()
    const id = setInterval(tick, 5000)
    return () => clearInterval(id)
  }, [])
  const pending = nowSec ? (requests.data ?? []).filter((r) => r.createdAt + 600 > nowSec).length : 0
  return (
    <Tabs
      screenLayout={({ children }) => <SceneBackdrop>{children}</SceneBackdrop>}
      screenOptions={{
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
        headerTintColor: colors.text,
        headerTitleStyle: { fontSize: 18, fontFamily: 'Archivo_500Medium' },
        headerRight: () => <HeaderRight />,
        sceneStyle: { backgroundColor: colors.bg },
        animation: 'fade',
        tabBarActiveTintColor: colors.white,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontSize: 11, fontFamily: 'Archivo_500Medium', marginTop: 2 },
        tabBarStyle: {
          backgroundColor: 'rgba(12,12,11,0.94)',
          borderTopColor: colors.border,
          borderTopWidth: 1,
          height: 68,
          paddingBottom: 10,
          paddingTop: 6,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: 'Markets', headerTitle: 'sift', tabBarIcon: icon('pulse-outline') }}
      />
      <Tabs.Screen name="vault" options={{ title: 'Vault', tabBarIcon: icon('shield-checkmark-outline') }} />
      <Tabs.Screen
        name="approvals"
        options={{
          title: 'Approvals',
          tabBarIcon: icon('finger-print-outline'),
          tabBarBadge: pending > 0 ? pending : undefined,
          tabBarBadgeStyle: {
            backgroundColor: colors.amber,
            color: colors.darkInk,
            fontSize: 11,
            fontFamily: 'Archivo_500Medium',
          },
        }}
      />
      <Tabs.Screen name="journal" options={{ title: 'Journal', tabBarIcon: icon('terminal-outline') }} />
    </Tabs>
  )
}

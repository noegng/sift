// Fond commun : encre #0C0C0B, points fixes (tuile 24 pt), vignette ; grain par-dessus tout. Décoratif.
import type { ReactNode } from 'react'
import { ImageBackground, Platform, StyleSheet, View } from 'react-native'
import { colors } from '@/constants/app-styles'

// Sur le web : même fond que le site, en CSS injecté une fois (points fixes + grain), sans couche native.
const WEB_CSS = `
html,body{background:#0c0c0b}
body{background-image:radial-gradient(rgba(236,234,228,.18) 1px,transparent 1.2px);background-size:24px 24px;background-attachment:fixed}
[data-sift-scene]{background-image:radial-gradient(rgba(236,234,228,.18) 1px,transparent 1.2px);background-size:24px 24px;background-attachment:fixed}
body::after{content:"";position:fixed;inset:0;pointer-events:none;z-index:9999;opacity:.06;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E")}
`
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('sift-atmo')) {
  const el = document.createElement('style')
  el.id = 'sift-atmo'
  el.textContent = WEB_CSS
  document.head.appendChild(el)
}

export function Atmosphere() {
  if (Platform.OS === 'web') return null
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>
      <ImageBackground
        source={require('@/assets/images/dots.png')}
        resizeMode="repeat"
        style={StyleSheet.absoluteFill}
        imageStyle={{ width: undefined, height: undefined }}
      />
    </View>
  )
}

export function Grain() {
  if (Platform.OS === 'web') return null
  // ImageBackground passe pointerEvents à l'image, pas à son conteneur : la vue englobante laisse passer les touchers.
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: 0.55 }]}>
      <ImageBackground
        source={require('@/assets/images/grain.png')}
        resizeMode="repeat"
        style={StyleSheet.absoluteFill}
      />
    </View>
  )
}

// Fond opaque de chaque écran (onglets et pile) : sans lui, l'écran précédent reste visible sous le nouveau.
// Sur le web, les points viennent du CSS du body : l'écran reste transparent.
export function SceneBackdrop({ children }: { children: ReactNode }) {
  if (Platform.OS === 'web') {
    // Opaque aussi sur le web (sinon l'onglet précédent transparaît) ; les points viennent du CSS [data-sift-scene].
    return (
      <View {...({ dataSet: { siftScene: '1' } } as object)} style={{ flex: 1, backgroundColor: colors.bg }}>
        {children}
      </View>
    )
  }
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <ImageBackground
          source={require('@/assets/images/dots.png')}
          resizeMode="repeat"
          style={StyleSheet.absoluteFill}
        />
      </View>
      {children}
    </View>
  )
}

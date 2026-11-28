// Billets « USDC » ASCII (décoratif) sur natif : une seule <Text> monospace, recalculée à ~9 images/s.
// Version web : ascii-bills.web.tsx (canvas, comme le site). Le calcul vient de lib/vault-ascii.ts.
import { useEffect, useState } from 'react'
import { Platform, Text, View } from 'react-native'
import { asciiFrame } from '@/lib/vault-ascii'

const FONT_SIZE = 9
const LINE_HEIGHT = 10
const CHAR_WIDTH = 5.4 // avance approximative du monospace à 9 px

export function AsciiBills({ height = 132 }: { height?: number }) {
  const [width, setWidth] = useState(0)
  const [frame, setFrame] = useState('')
  const cols = Math.max(24, Math.floor(width / CHAR_WIDTH))
  const rows = Math.max(6, Math.floor(height / LINE_HEIGHT))

  useEffect(() => {
    if (!width) return
    // 9 images/s : assez pour l'œil, assez léger pour l'émulateur (une seule Text mise à jour).
    const id = setInterval(() => {
      setFrame(asciiFrame(cols, rows, Date.now() / 1000).join('\n'))
    }, 110)
    return () => clearInterval(id)
  }, [cols, rows, width])

  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      pointerEvents="none"
      style={{ height, overflow: 'hidden' }}
    >
      <Text
        style={{
          color: '#7ee0a6',
          fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
          fontSize: FONT_SIZE,
          letterSpacing: 0,
          lineHeight: LINE_HEIGHT,
          opacity: 0.5,
        }}
      >
        {frame}
      </Text>
    </View>
  )
}

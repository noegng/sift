// Billets « USDC » ASCII sur le web : le même canvas que la page publique, avec les 4 bandes d'opacité.
// Le calcul vient de lib/vault-ascii.ts (partagé avec la version native).
import { useEffect, useRef } from 'react'
import { View } from 'react-native'
import { asciiBands } from '@/lib/vault-ascii'

const CHAR_W = 7.8
const CHAR_H = 14
const COLOR = '#7ee0a6'

export function AsciiBills({ height = 132 }: { height?: number }) {
  const hostRef = useRef<React.ComponentRef<typeof View> | null>(null)

  useEffect(() => {
    const host = hostRef.current as unknown as HTMLElement | null
    if (!host || typeof document === 'undefined') return
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    canvas.style.display = 'block'
    canvas.style.height = `${height}px`
    canvas.style.width = '100%'
    host.appendChild(canvas)
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      canvas.remove()
      return
    }
    const context = ctx

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    let cols = 1
    let rows = 1
    let dpr = 1
    let raf = 0
    let running = true

    function resize() {
      const box = canvas.getBoundingClientRect()
      dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(box.width * dpr)
      canvas.height = Math.round(box.height * dpr)
      cols = Math.max(1, Math.ceil(box.width / CHAR_W))
      rows = Math.max(1, Math.ceil(box.height / CHAR_H))
      draw(performance.now() / 1000)
    }

    function draw(t: number) {
      context.setTransform(dpr, 0, 0, dpr, 0, 0)
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.font = '13px "JetBrains Mono", ui-monospace, monospace'
      context.textBaseline = 'top'
      context.fillStyle = COLOR
      for (const band of asciiBands(cols, rows, t)) {
        context.globalAlpha = band.alpha
        for (let r = 0; r < band.line.length; r++)
          if (band.line[r].trim()) context.fillText(band.line[r], 0, r * CHAR_H)
      }
      context.globalAlpha = 1
    }

    function loop(now: number) {
      if (!running) return
      draw(now / 1000)
      raf = requestAnimationFrame(loop)
    }

    const observer = new ResizeObserver(() => resize())
    observer.observe(canvas)
    resize()
    if (!reduce) raf = requestAnimationFrame(loop)

    return () => {
      running = false
      cancelAnimationFrame(raf)
      observer.disconnect()
      canvas.remove()
    }
  }, [height])

  return <View ref={hostRef} style={{ height }} />
}

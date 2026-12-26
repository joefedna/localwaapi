'use client'

import { useEffect, useRef } from 'react'

const RAMP = ' .:-=+*#%@'
const LAST = RAMP.length - 1

type Props = {
  variant: 'globe' | 'field' | 'word'
  color?: string
  size?: number
  text?: string
  className?: string
}

// Draws moving ASCII art on a canvas. It pauses while off screen and
// shows a single still frame when the visitor prefers reduced motion.
export default function Ascii({ variant, color = '#ff6400', size = 12, text = 'localwaapi', className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const light = { x: -0.45, y: -0.55, tx: -0.45, ty: -0.55, moved: false }
    let w = 0
    let h = 0
    let cols = 0
    let rows = 0
    let cw = 0
    let ch = 0
    let mask: Float32Array | null = null
    let visible = false
    let frame = 0
    let last = 0

    const layout = () => {
      const box = canvas.getBoundingClientRect()
      if (!box.width || !box.height) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const family = getComputedStyle(canvas).fontFamily
      const fs = variant === 'word' ? Math.max(5.5, box.width / 150) : variant === 'globe' ? Math.max(6, Math.min(size, box.width / 48)) : size
      w = box.width
      h = box.height
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.font = `${variant === 'word' ? 600 : 400} ${fs}px ${family}`
      ctx.textBaseline = 'top'
      cw = ctx.measureText('M').width
      ch = fs * 1.18
      cols = Math.ceil(w / cw)
      rows = Math.ceil(h / ch)
      mask = variant === 'word' ? wordMask(text, cols, rows, cw, ch, w, h) : null
      draw(still ? 4200 : performance.now())
    }

    const globe = (i: number, j: number, t: number): number => {
      const r = Math.min(w, h) * 0.31
      const x = ((i + 0.5) * cw - w / 2) / r
      const y = ((j + 0.5) * ch - h / 2) / r
      const d = x * x + y * y

      // A tilted orbit with one bright message travelling around it.
      const tilt = -0.38
      const ox = x * Math.cos(tilt) - y * Math.sin(tilt)
      const oy = (x * Math.sin(tilt) + y * Math.cos(tilt)) / 0.3
      const ring = Math.abs(Math.hypot(ox / 1.36, oy / 1.36) - 1)
      let orbit = 0
      if (ring < 0.055 && (d > 1 || oy > 0)) {
        const at = Math.atan2(oy, ox)
        let gap = (at - t * 0.9) % (Math.PI * 2)
        if (gap < 0) gap += Math.PI * 2
        orbit = 0.34 + 0.66 * Math.exp(-gap * 1.4)
      }
      if (d > 1) return orbit

      const z = Math.sqrt(1 - d)
      const ll = Math.hypot(light.x, light.y, 0.75)
      const lit = Math.max(0, (x * light.x + y * light.y + z * 0.75) / ll)
      const lon = Math.atan2(x, z) + t * 0.35
      const lat = Math.asin(y)
      const lines = Math.abs(Math.sin(lon * 6)) < 0.16 || Math.abs(Math.sin(lat * 6)) < 0.13
      let v = 0.1 + 0.8 * Math.pow(lit, 1.25)
      if (lines) v += 0.3
      v += 0.07 * noise(i, j, Math.floor(t * 7))
      return Math.max(orbit, Math.min(1, v))
    }

    const field = (i: number, j: number, t: number): number => {
      const a = 0.5 + 0.5 * Math.sin(i * 0.085 + t * 0.55 + Math.sin(j * 0.23 - t * 0.35) * 1.7)
      const b = 0.5 + 0.5 * Math.sin(i * 0.04 - j * 0.19 + t * 0.3)
      return a * b
    }

    const word = (i: number, j: number, t: number): number => {
      const m = mask ? mask[j * cols + i] : 0
      if (m < 0.12) return 0
      return m * (0.62 + 0.38 * (0.5 + 0.5 * Math.sin(i * 0.06 + j * 0.16 - t * 1.6)))
    }

    const draw = (now: number) => {
      const t = now / 1000
      if (!light.moved) {
        light.tx = Math.cos(t * 0.3) * 0.6
        light.ty = -0.5 + Math.sin(t * 0.3) * 0.25
      }
      light.x += (light.tx - light.x) * 0.08
      light.y += (light.ty - light.y) * 0.08

      const shade = variant === 'globe' ? globe : variant === 'field' ? field : word
      ctx.clearRect(0, 0, w, h)
      ctx.fillStyle = color
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const v = shade(i, j, t)
          const k = variant === 'word' ? (v > 0 ? 4 + Math.round(v * 5) : 0) : Math.round(v * LAST)
          if (k <= 0) continue
          ctx.globalAlpha = variant === 'field' ? 0.12 + v * 0.5 : 0.3 + v * 0.7
          ctx.fillText(RAMP[k], i * cw, j * ch)
        }
      }
      ctx.globalAlpha = 1
    }

    const tick = (now: number) => {
      frame = 0
      if (!visible) return
      if (now - last > 41) {
        last = now
        draw(now)
      }
      frame = requestAnimationFrame(tick)
    }

    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible && !still && !frame) frame = requestAnimationFrame(tick)
    })
    seen.observe(canvas)

    const sized = new ResizeObserver(layout)
    sized.observe(canvas)
    document.fonts.ready.then(layout)

    const point = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect()
      light.moved = true
      light.tx = Math.max(-1, Math.min(1, (e.clientX - (box.left + box.width / 2)) / (box.width / 2)))
      light.ty = Math.max(-1, Math.min(1, (e.clientY - (box.top + box.height / 2)) / (box.height / 2)))
    }
    if (variant === 'globe' && !still) window.addEventListener('pointermove', point, { passive: true })

    return () => {
      cancelAnimationFrame(frame)
      seen.disconnect()
      sized.disconnect()
      window.removeEventListener('pointermove', point)
    }
  }, [variant, color, size, text])

  return <canvas ref={ref} className={className} aria-hidden="true" />
}

function noise(i: number, j: number, k: number): number {
  const s = Math.sin(i * 12.9898 + j * 78.233 + k * 37.719) * 43758.5453
  return s - Math.floor(s)
}

// Renders the word once at full size and records how much of each character cell it covers.
function wordMask(text: string, cols: number, rows: number, cw: number, ch: number, w: number, h: number): Float32Array {
  const off = document.createElement('canvas')
  off.width = cols
  off.height = rows
  const mask = new Float32Array(cols * rows)
  const o = off.getContext('2d', { willReadFrequently: true })
  if (!o) return mask
  o.scale(1 / cw, 1 / ch)
  const family = getComputedStyle(document.body).fontFamily
  o.font = `700 100px ${family}`
  const px = Math.min((100 * w * 0.98) / o.measureText(text).width, h * 1.15)
  o.font = `700 ${px}px ${family}`
  o.textAlign = 'center'
  o.textBaseline = 'middle'
  o.fillStyle = '#000'
  o.fillText(text, w / 2, h / 2)
  const data = o.getImageData(0, 0, cols, rows).data
  for (let n = 0; n < mask.length; n++) mask[n] = data[n * 4 + 3] / 255
  return mask
}

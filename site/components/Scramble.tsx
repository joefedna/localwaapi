'use client'

import { useEffect, useState } from 'react'

const GLYPHS = '#%@*+=-:/\\[]<>01'

// Shows each line settling out of random ASCII characters, once, on load.
export default function Scramble({ lines }: { lines: string[] }) {
  const [shown, setShown] = useState(lines)

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const total = lines.join('').length
    const start = performance.now()
    let frame = 0
    let last = 0
    const tick = (now: number) => {
      const done = (now - start) / 1000
      if (done >= 1) return setShown(lines)
      if (now - last > 40) {
        last = now
        let n = 0
        setShown(
          lines.map((line) =>
            Array.from(line, (c) => {
              const settled = n++ / total < done
              return c === ' ' || settled ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]
            }).join(''),
          ),
        )
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [lines])

  return (
    <>
      {shown.map((line, i) => (
        <span key={i} className="line" aria-hidden="true">
          {line}
        </span>
      ))}
    </>
  )
}

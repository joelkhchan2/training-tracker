import type { CSSProperties } from 'react'
import { Sprite } from './Sprite'

/** A one-shot burst of sparkles flying outward from the centre of the parent (which must be
 *  `relative`). Remount it (change `key`) to play it again. Hidden for reduced motion. */
export function Burst({ count = 10, distance = 56, icon = 'icons/fx-star', size = 17 }: { count?: number; distance?: number; icon?: string; size?: number }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-visible">
      {Array.from({ length: count }, (_, i) => {
        const a = (i / count) * Math.PI * 2
        const d = distance * (0.75 + 0.25 * ((i * 7) % 4) / 3)
        const style = { '--dx': `${Math.round(Math.cos(a) * d)}px`, '--dy': `${Math.round(Math.sin(a) * d)}px`, animationDelay: `${(i % 3) * 40}ms` } as CSSProperties
        return <div key={i} className="game-burst absolute" style={style}><Sprite id={icon} size={size} /></div>
      })}
    </div>
  )
}

/** Slowly rotating light rays behind a reward, in a rarity colour (a CSS colour value). */
export function Rays({ color, size = 220 }: { color: string; size?: number }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -z-0" style={{ width: size, height: size, marginLeft: -size / 2, marginTop: -size / 2 }}>
      <div className="game-rays h-full w-full rounded-full opacity-40"
        style={{ background: `repeating-conic-gradient(${color} 0deg 12deg, transparent 12deg 30deg)`, maskImage: 'radial-gradient(circle, #000 30%, transparent 70%)', WebkitMaskImage: 'radial-gradient(circle, #000 30%, transparent 70%)' }} />
    </div>
  )
}

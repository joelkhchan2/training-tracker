import type { CSSProperties } from 'react'
import { cn } from '../../lib/cn'
import { spriteUrl } from './sprites'

/** A 16x16 pixel sprite scaled up crisply. `flip` mirrors it to face left. */
export function Sprite({ id, size = 64, flip, hue = 0, className, style, label }: {
  id: string; size?: number; flip?: boolean; hue?: number; className?: string; style?: CSSProperties; label?: string
}) {
  return (
    <img src={spriteUrl(id)} width={size} height={size} alt={label ?? ''} aria-hidden={label ? undefined : true} draggable={false}
      className={cn('pointer-events-none max-w-none shrink-0 select-none', className)}
      style={{ imageRendering: 'pixelated', transform: flip ? 'scaleX(-1)' : undefined, filter: hue ? `hue-rotate(${hue}deg)` : undefined, ...style }} />
  )
}

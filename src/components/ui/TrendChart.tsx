import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import { formatDay } from '../../domain'

export interface TrendPoint { date: string; value: number; /** Extra text for the readout, e.g. the set. */ detail?: string; /** Height of the line here, when it is not the value itself (a rolling best). */ line?: number }

const W = 320, H = 150, LEFT = 38, RIGHT = 10, TOP = 10, BOTTOM = 20

function niceTicks(min: number, max: number): number[] {
  const span = max - min || Math.max(1, Math.abs(max) * 0.1)
  const raw = span / 3
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) as number
  const lo = Math.floor(min / step) * step
  const ticks = [lo]
  while (ticks[ticks.length - 1] < max || ticks.length < 2) ticks.push(Number((ticks[ticks.length - 1] + step).toFixed(6)))
  return ticks
}

/** One series over time on a real time axis. Tap, drag or use the arrow keys to read a point; the
 *  latest is shown at rest. Filled dots are new bests. When points carry their own `line`, that is the
 *  trend and the points are drawn faintly around it. */
export function TrendChart({ points, format, tick = v => String(v), label, bests = true, scale = 1 }: {
  points: TrendPoint[]; format: (v: number) => string; tick?: (v: number) => string; label: string; bests?: boolean
  /** Multiplies values into the unit shown, so the axis lands on round numbers of that unit. */
  scale?: number
}) {
  const [picked, setPicked] = useState<number | null>(null)
  if (points.length < 2) return null
  const sel = Math.min(picked ?? points.length - 1, points.length - 1)
  const values = points.map(p => p.value)
  const ticks = niceTicks(Math.min(...values) * scale, Math.max(...values) * scale).map(v => v / scale)
  const lo = ticks[0], hi = ticks[ticks.length - 1]
  const t = points.map(p => Date.parse(`${p.date}T00:00:00Z`))
  const t0 = t[0], t1 = t[t.length - 1]
  const x = (i: number) => LEFT + (t1 === t0 ? i / (points.length - 1) : (t[i] - t0) / (t1 - t0)) * (W - LEFT - RIGHT)
  const y = (v: number) => TOP + (1 - (v - lo) / (hi - lo)) * (H - TOP - BOTTOM)
  const isBest = values.map((v, i) => i > 0 && values.slice(0, i).every(u => u < v))
  const trend = points.some(p => p.line != null)
  const dots = trend || points.length <= 40

  const pick = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    if (box.width === 0) return
    const px = ((e.clientX - box.left) / box.width) * W
    let near = 0
    for (let i = 1; i < points.length; i++) if (Math.abs(x(i) - px) <= Math.abs(x(near) - px)) near = i
    setPicked(near)
  }
  const onKey = (e: KeyboardEvent) => {
    const to = { ArrowLeft: sel - 1, ArrowRight: sel + 1, Home: 0, End: points.length - 1 }[e.key]
    if (to == null) return
    e.preventDefault()
    setPicked(Math.max(0, Math.min(points.length - 1, to)))
  }
  const p = points[sel]
  const text = `${format(p.value)}${p.detail && p.detail !== format(p.value) ? ` · ${p.detail}` : ''}`

  return (
    <div className="space-y-1">
      <p className="text-sm" aria-hidden="true">
        <span className="font-semibold text-text">{text}</span>
        <span className="text-muted"> · {formatDay(p.date)}{bests && isBest[sel] ? ' · new best' : ''}</span>
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full touch-pan-y rounded-lg" role="slider" tabIndex={0} aria-label={label}
        aria-valuemin={0} aria-valuemax={points.length - 1} aria-valuenow={sel} aria-valuetext={`${text}, ${formatDay(p.date)}`}
        onPointerDown={pick} onPointerMove={e => { if (e.pointerType === 'mouse' || e.buttons > 0) pick(e) }} onKeyDown={onKey}>
        {ticks.map(v => (
          <g key={v}>
            <line x1={LEFT} x2={W - RIGHT} y1={y(v)} y2={y(v)} stroke="var(--border)" strokeWidth="1" />
            <text x={LEFT - 6} y={y(v) + 3.5} textAnchor="end" fontSize="10" fill="var(--muted)">{tick(v)}</text>
          </g>
        ))}
        <text x={LEFT} y={H - 5} fontSize="10" fill="var(--muted)">{shortDate(points[0].date)}</text>
        <text x={W - RIGHT} y={H - 5} textAnchor="end" fontSize="10" fill="var(--muted)">{shortDate(points[points.length - 1].date)}</text>
        <line x1={x(sel)} x2={x(sel)} y1={TOP} y2={H - BOTTOM} stroke="var(--muted)" strokeWidth="1" opacity="0.6" />
        <polyline points={points.map((q, i) => `${x(i).toFixed(1)},${y(q.line ?? q.value).toFixed(1)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((q, i) => (dots || (bests && isBest[i])) && i !== sel ? (
          <circle key={i} cx={x(i)} cy={y(q.value)} r={bests && isBest[i] ? 3.5 : trend ? 2 : 2.5} fill={bests && isBest[i] ? 'var(--accent)' : 'var(--surface)'} stroke={bests && isBest[i] ? 'var(--surface)' : trend ? 'var(--muted)' : 'var(--accent)'} strokeWidth="1.5" />
        ) : null)}
        <circle cx={x(sel)} cy={y(p.value)} r="5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />
      </svg>
    </div>
  )
}

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' })
}

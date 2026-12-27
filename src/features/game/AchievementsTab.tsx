import { useMemo, useState } from 'react'
import { Card } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import { ACHIEVEMENT_CATEGORIES, achievementReward, type AchievementCategory, type AchievementStatus, type GameSnapshot, type Ruleset } from '../../domain/game'
import { ProgressBar, RarityName } from './GameBits'
import { CATEGORY_ICON } from './icons'
import { Sprite } from './Sprite'
import { RARITY_BG, RARITY_BORDER, formatDate, rarityLabel } from './gameUi'

const NEAR = 5
const RECENT = 4

/** Achievements that measure the same thing, easiest first. */
interface Ladder { metric: string; tiers: AchievementStatus[]; next: AchievementStatus | null; value: number }

function ladders(list: AchievementStatus[]): Ladder[] {
  const by = new Map<string, AchievementStatus[]>()
  for (const a of list) {
    // Secrets give nothing away, not even that two of them are related.
    const k = a.def.metric
    by.set(k, [...(by.get(k) ?? []), a])
  }
  return [...by].map(([metric, tiers]) => {
    const sorted = [...tiers].sort((a, b) => a.def.threshold - b.def.threshold)
    return { metric, tiers: sorted, next: sorted.find(a => !a.unlockedAt) ?? null, value: sorted[0].value }
  })
}

function reward(a: AchievementStatus, rules: Ruleset): string {
  const r = achievementReward(a.def, rules)
  return [r.xp ? `${r.xp} XP` : null, `${r.gp} GP`, r.chestFloor ? `${r.chestFloor}+ chest` : null].filter(Boolean).join(' · ')
}

const fmt = (n: number) => (Number.isInteger(n) ? n.toLocaleString() : n.toFixed(1))
const LEVELS = ['Beginner', 'Novice', 'Intermediate', 'Advanced', 'Elite']

/** A metric's value in the words its goal uses: grades and strength levels are stored as numbers. */
function amount(metric: string, n: number): string {
  if (metric.endsWith('Plus1')) return n > 0 ? `V${n - 1}` : 'none'
  if (metric.startsWith('tier.')) return LEVELS[n - 1] ?? 'none'
  if (metric.startsWith('hold.max.')) return `${fmt(n)} s`
  return fmt(n)
}

function AchievementRow({ a, rules }: { a: AchievementStatus; rules: Ruleset }) {
  const { def, unlockedAt, value } = a
  const secret = def.hidden && !unlockedAt
  return (
    <li className={cn('flex gap-3 rounded-xl border p-3', unlockedAt ? RARITY_BORDER[def.rarity] : 'border-border')}>
      <div className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 bg-bg', unlockedAt ? RARITY_BORDER[def.rarity] : 'border-border grayscale')}
        style={unlockedAt && def.rarity !== 'common' ? { boxShadow: `0 0 10px -2px var(--rarity-${def.rarity})` } : undefined}>
        <Sprite id={secret ? CATEGORY_ICON.Secret : CATEGORY_ICON[def.category]} size={34} className={unlockedAt ? undefined : 'opacity-40'} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          {secret ? <span className="font-semibold text-muted">???</span> : <RarityName rarity={def.rarity}>{def.name}</RarityName>}
          <span className="shrink-0 text-xs text-muted">{rarityLabel(def.rarity)}</span>
        </div>
        <p className="text-sm text-muted">{secret ? 'Secret achievement. Keep training.' : def.desc}</p>
        {unlockedAt ? (
          <p className="text-xs text-muted">Unlocked {formatDate(unlockedAt)} · {reward(a, rules)}</p>
        ) : secret ? null : (
          <div className="mt-1 space-y-0.5">
            <ProgressBar fraction={value / def.threshold} barClassName={RARITY_BG[def.rarity]} label={def.name} />
            <p className="text-xs text-muted">{amount(def.metric, value)} / {amount(def.metric, def.threshold)} · {reward(a, rules)}</p>
          </div>
        )}
      </div>
    </li>
  )
}

/** One ladder on one line: the next step and how far it is, with a pip per step. Opens to all steps. */
function LadderRow({ l, rules, allTime }: { l: Ladder; rules: Ruleset; allTime: number | null }) {
  const [open, setOpen] = useState(false)
  const show = l.next ?? l.tiers[l.tiers.length - 1]
  const { def } = show
  const secret = def.hidden && !show.unlockedAt
  const got = l.tiers.filter(a => a.unlockedAt).length
  return (
    <li className="py-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="block w-full space-y-1 text-left">
        <span className="flex items-baseline justify-between gap-2">
          {secret ? <span className="font-semibold text-muted">???</span> : <span className="min-w-0"><RarityName rarity={def.rarity}>{def.name}</RarityName></span>}
          <span className="flex shrink-0 items-center gap-1" role="img" aria-label={`${got} of ${l.tiers.length} steps done`}>
            {l.tiers.map(a => <span key={a.def.key} className={cn('h-2.5 w-2.5 rounded-full border', a.unlockedAt ? cn(RARITY_BG[a.def.rarity], RARITY_BORDER[a.def.rarity]) : 'border-muted')} />)}
          </span>
        </span>
        <span className="block text-sm text-muted">{secret ? 'Secret achievement. Keep training.' : def.desc}</span>
        {l.next && !secret ? (
          <>
            <ProgressBar fraction={l.value / def.threshold} barClassName={RARITY_BG[def.rarity]} label={def.name} />
            <span className="block text-xs text-muted">{amount(l.metric, l.value)} / {amount(l.metric, def.threshold)}{allTime != null ? ` · all-time ${amount(l.metric, allTime)}` : ''}</span>
          </>
        ) : l.next ? null : <span className="block text-xs font-semibold text-accent">All {l.tiers.length === 1 ? 'done' : `${l.tiers.length} steps done`}</span>}
      </button>
      {open ? <ul className="mt-2 space-y-2">{l.tiers.map(a => <AchievementRow key={a.def.key} a={a} rules={rules} />)}</ul> : null}
    </li>
  )
}

export function AchievementsTab({ snapshot }: { snapshot: GameSnapshot }) {
  const [open, setOpen] = useState<AchievementCategory | null>(null)
  const [showEarned, setShowEarned] = useState(false)
  const { achievements, rules, lifetime, gameStart } = snapshot
  const total = achievements.length
  const cats = useMemo(() => ACHIEVEMENT_CATEGORIES.map(cat => {
    const all = achievements.filter(a => a.def.category === cat)
    return { cat, all, got: all.filter(a => a.unlockedAt).length, started: all.some(a => a.value > 0 || a.unlockedAt) || all.some(a => (lifetime[a.def.metric] ?? 0) > 0) }
  }), [achievements, lifetime])
  // Training goals only, and only the next step of each: five steps of one ladder are one goal.
  const near = useMemo(() => ladders(achievements.filter(a => !a.def.hidden && !a.def.meta))
    .flatMap(l => (l.next && l.value > 0 ? [l.next] : []))
    .sort((a, b) => b.value / b.def.threshold - a.value / a.def.threshold).slice(0, NEAR), [achievements])
  const earned = useMemo(() => achievements.filter(a => a.unlockedAt).sort((a, b) => ((a.unlockedAt as string) < (b.unlockedAt as string) ? 1 : -1)), [achievements])

  const card = ({ cat, all, got }: (typeof cats)[number]) => {
    const isOpen = open === cat
    return (
      <Card key={cat} className="space-y-2">
        <button type="button" className="flex min-h-11 w-full items-center justify-between" onClick={() => setOpen(isOpen ? null : cat)} aria-expanded={isOpen}>
          <span className="flex items-center gap-2"><Sprite id={CATEGORY_ICON[cat]} size={34} className={got ? undefined : 'opacity-50 grayscale'} /><h4 className="font-semibold text-text">{cat}</h4></span>
          <span className="text-sm text-muted">{got}/{all.length} {isOpen ? '▾' : '▸'}</span>
        </button>
        {isOpen ? (
          <ul className="divide-y divide-border">
            {ladders(all).map(l => {
              const life = Math.round((lifetime[l.metric] ?? 0) * 10) / 10
              return <LadderRow key={l.metric} l={l} rules={rules} allTime={gameStart && life > l.value ? life : null} />
            })}
          </ul>
        ) : null}
      </Card>
    )
  }

  return (
    <div className="space-y-6">
      <Card className="space-y-2">
        <p className="text-sm text-text"><span className="text-2xl font-bold">{snapshot.unlockedCount}</span> / {total} unlocked</p>
        <ProgressBar fraction={snapshot.unlockedCount / total} label="Achievements unlocked" />
      </Card>

      {near.length > 0 ? (
        <section className="space-y-2">
          <h3 className="font-semibold text-text">Closest</h3>
          <ul className="space-y-2">{near.map(a => <AchievementRow key={a.def.key} a={a} rules={rules} />)}</ul>
        </section>
      ) : null}

      {earned.length > 0 ? (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-text">{showEarned ? 'All unlocked' : 'Latest unlocked'}</h3>
            {earned.length > RECENT ? <button type="button" className="min-h-11 px-2 text-sm font-semibold text-accent" onClick={() => setShowEarned(!showEarned)}>{showEarned ? 'Show fewer' : `Show all ${earned.length}`}</button> : null}
          </div>
          <ul className="space-y-2">{(showEarned ? earned : earned.slice(0, RECENT)).map(a => <AchievementRow key={a.def.key} a={a} rules={rules} />)}</ul>
        </section>
      ) : null}

      <section className="space-y-3">
        <h3 className="font-semibold text-text">Everything you can earn</h3>
        <p className="text-xs text-muted">Each line is one goal and its next step; the dots are its steps. Tap a line to see them all.</p>
        {cats.filter(c => c.started).map(card)}
      </section>
      {cats.some(c => !c.started) ? (
        <section className="space-y-3">
          <h3 className="font-semibold text-muted">Not started</h3>
          {cats.filter(c => !c.started).map(card)}
        </section>
      ) : null}
    </div>
  )
}

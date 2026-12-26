import { useMemo, useState } from 'react'
import { Card } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import { ACHIEVEMENT_CATEGORIES, achievementReward, type AchievementStatus, type GameSnapshot, type Ruleset } from '../../domain/game'
import { ProgressBar, RarityName } from './GameBits'
import { CATEGORY_ICON } from './icons'
import { Sprite } from './Sprite'
import { RARITY_BG, RARITY_BORDER, formatDate, rarityLabel } from './gameUi'

type Filter = 'all' | 'unlocked' | 'locked'

function AchievementRow({ a, rules }: { a: AchievementStatus; rules: Ruleset }) {
  const { def, unlockedAt, value } = a
  const secret = def.hidden && !unlockedAt
  const r = achievementReward(def, rules)
  const reward = [r.xp ? `${r.xp} XP` : null, `${r.gp} GP`, r.chestFloor ? `${r.chestFloor}+ chest` : null].filter(Boolean).join(' · ')
  return (
    <li className={cn('flex gap-3 rounded-xl border p-3', unlockedAt ? RARITY_BORDER[def.rarity] : 'border-border opacity-80')}>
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
        <p className="text-xs text-muted">Unlocked {formatDate(unlockedAt)} · {reward}</p>
      ) : secret ? null : (
        <div className="mt-1 space-y-0.5">
          <ProgressBar fraction={value / def.threshold} barClassName={RARITY_BG[def.rarity]} label={def.name} />
          <p className="text-xs text-muted">{fmt(value)} / {fmt(def.threshold)} · {reward}</p>
        </div>
      )}
      </div>
    </li>
  )
}

const fmt = (n: number) => (Number.isInteger(n) ? n.toLocaleString() : n.toFixed(1))

export function AchievementsTab({ snapshot }: { snapshot: GameSnapshot }) {
  const [filter, setFilter] = useState<Filter>('all')
  const [open, setOpen] = useState<string | null>(null)
  const byCat = useMemo(() => {
    const m = new Map<string, AchievementStatus[]>()
    for (const a of snapshot.achievements) {
      if (filter === 'unlocked' && !a.unlockedAt) continue
      if (filter === 'locked' && a.unlockedAt) continue
      const arr = m.get(a.def.category) ?? []
      arr.push(a)
      m.set(a.def.category, arr)
    }
    return m
  }, [snapshot.achievements, filter])
  const total = snapshot.achievements.length

  return (
    <div className="space-y-4">
      <Card className="space-y-2">
        <p className="text-sm text-text"><span className="text-2xl font-bold">{snapshot.unlockedCount}</span> / {total} unlocked</p>
        <ProgressBar fraction={snapshot.unlockedCount / total} label="Achievements unlocked" />
        <div className="flex gap-2">
          {(['all', 'unlocked', 'locked'] as Filter[]).map(f => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}
              className={cn('min-h-11 rounded-full border px-3 text-sm capitalize', filter === f ? 'border-accent font-semibold text-accent' : 'border-border text-muted')}>{f}</button>
          ))}
        </div>
      </Card>
      {ACHIEVEMENT_CATEGORIES.filter(c => byCat.has(c)).map(cat => {
        const list = byCat.get(cat) ?? []
        const all = snapshot.achievements.filter(a => a.def.category === cat)
        const got = all.filter(a => a.unlockedAt).length
        const isOpen = open === cat
        return (
          <Card key={cat} className="space-y-2">
            <button type="button" className="flex min-h-11 w-full items-center justify-between" onClick={() => setOpen(isOpen ? null : cat)} aria-expanded={isOpen}>
              <span className="flex items-center gap-2"><Sprite id={CATEGORY_ICON[cat]} size={34} className={got ? undefined : 'opacity-50 grayscale'} /><h3 className="font-semibold text-text">{cat}</h3></span>
              <span className="text-sm text-muted">{got}/{all.length} {isOpen ? '▾' : '▸'}</span>
            </button>
            {isOpen ? <ul className="space-y-2">{list.map(a => <AchievementRow key={a.def.key} a={a} rules={snapshot.rules} />)}</ul> : null}
          </Card>
        )
      })}
    </div>
  )
}

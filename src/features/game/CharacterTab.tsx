import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { EQUIP_SLOTS, gearSlotOf, heroLook, rarityRank, type GameSnapshot, type GearItem, type Stat as BonusStat } from '../../domain/game'
import { ConfirmRow, IconStat, ItemIcon, ProgressBar, RarityName, Stat } from './GameBits'
import { CURRENCY_ICON, SLOT_ICON } from './icons'
import { RARITY_BG, SLOT_LABEL, formatAffix, formatDate } from './gameUi'
import { Sprite } from './Sprite'
import { heroSprite } from './sprites'

export function CharacterTab({ snapshot, onGoToBag, onNewGame, busy }: { snapshot: GameSnapshot; onGoToBag: () => void; onNewGame: () => void; busy: boolean }) {
  const [confirmNew, setConfirmNew] = useState(false)
  const { level, stats } = snapshot
  const bonusList = (Object.entries(snapshot.bonuses) as [BonusStat, number][]).filter(([, v]) => v > 0)
  return (
    <div className="space-y-4">
      <Card className="space-y-2">
        <div className="flex items-center gap-3">
          <HeroPortrait snapshot={snapshot} />
          <div className="min-w-0 flex-1">
            <h2 className="text-2xl font-bold text-text">Level {level.level}</h2>
            <p className="text-sm font-medium text-accent">{stats.className}{level.paragon ? ' · Paragon (every level now costs the same)' : ''}</p>
            <p className="text-xs text-muted">{heroLook(level.level).name}{heroLook(level.level).next ? ` · new look at level ${heroLook(level.level).next?.from}` : ''}</p>
          </div>
        </div>
        <ProgressBar fraction={level.fraction} label={`Level ${level.level} progress`} />
        <p className="text-xs text-muted">
          {level.intoLevel.toLocaleString()} / {level.needed.toLocaleString()} XP to level {level.level + 1} · {snapshot.totalXp.toLocaleString()} XP total
          {snapshot.gameStart ? ` · new game since ${formatDate(snapshot.gameStart)}` : ''}
        </p>
      </Card>

      {snapshot.totalXp === 0 ? (
        <Card className="space-y-1">
          <h3 className="font-semibold text-text">Day 1</h3>
          <p className="text-sm text-muted">
            Your adventure starts now. Log a workout, a climb or some cardio, or finish a daily quest, to earn your first XP. Early levels come fast:
            level 2 at 100 XP, level 3 at 300. Your first session also earns a new-game bonus.
          </p>
        </Card>
      ) : null}

      {snapshot.nextGoals.length > 0 ? (
        <Card className="space-y-2">
          <h3 className="font-semibold text-text">Almost there</h3>
          <ul className="space-y-2">
            {snapshot.nextGoals.map(a => (
              <li key={a.def.key} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <RarityName rarity={a.def.rarity}>{a.def.name}</RarityName>
                  <span className="shrink-0 text-xs text-muted">{Math.round((a.value / a.def.threshold) * 100)}%</span>
                </div>
                <p className="text-xs text-muted">{a.def.desc}</p>
                <ProgressBar fraction={a.value / a.def.threshold} barClassName={RARITY_BG[a.def.rarity]} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card className="space-y-3">
        <h3 className="font-semibold text-text">Ability scores</h3>
        <div className="grid grid-cols-3 gap-2">
          {([['STR', stats.str], ['DEX', stats.dex], ['CON', stats.con]] as const).map(([k, a]) => (
            <Stat key={k} label={k} value={a.score} sub={`${a.modifier >= 0 ? '+' : ''}${a.modifier}${a.tested ? '' : ' · untested'}`} />
          ))}
        </div>
        <ul className="space-y-0.5 text-xs text-muted">
          <li>STR: {stats.str.basis}</li>
          <li>DEX: {stats.dex.basis}</li>
          <li>CON: {stats.con.basis}</li>
        </ul>
        <p className="text-xs text-muted">Scores come only from real training data. Gear never changes them.</p>
      </Card>

      <Card className="space-y-2">
        <h3 className="font-semibold text-text">Purse</h3>
        <div className="grid grid-cols-4 gap-2">
          <IconStat icon={CURRENCY_ICON.gp} label="Gold" value={snapshot.gp.toLocaleString()} />
          <IconStat icon={CURRENCY_ICON.reroll} label="Rerolls" value={Math.max(0, snapshot.rerollTokens)} />
          <IconStat icon={CURRENCY_ICON.scroll} label="Scrolls" value={Math.max(0, snapshot.enchantScrolls)} />
          <IconStat icon={CURRENCY_ICON.freeze} label="Freezes" value={snapshot.streakFreezes} />
        </div>
      </Card>

      <Card className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h3 className="font-semibold text-text">Equipment</h3>
          <button type="button" className="min-h-11 text-sm text-accent underline" onClick={onGoToBag}>Manage gear</button>
        </div>
        <ul className="space-y-1">
          {EQUIP_SLOTS.map(slot => {
            const it = snapshot.equipped[slot]
            return (
              <li key={slot} className="flex items-center gap-3 text-sm">
                {it ? <ItemIcon item={it} size={34} /> : (
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-border bg-bg opacity-40 grayscale">
                    <Sprite id={SLOT_ICON[gearSlotOf(slot)]} size={34} />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-muted">{SLOT_LABEL[slot]}</p>
                  {it ? <RarityName rarity={it.rarity} className="block truncate">{it.name}</RarityName> : <span className="text-muted">Empty</span>}
                </div>
              </li>
            )
          })}
        </ul>
        {bonusList.length > 0 ? (
          <p className="text-xs text-muted">Active bonuses: {bonusList.map(([stat, value]) => formatAffix({ stat, value })).join(' · ')}</p>
        ) : <p className="text-xs text-muted">No gear bonuses yet. Open chests in the Bag.</p>}
      </Card>

      {snapshot.totalXp > 0 ? <Card className="space-y-2">
        <h3 className="font-semibold text-text">XP by source</h3>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-sm">
          {(Object.entries(snapshot.xpByCategory) as [string, number][]).filter(([, v]) => v > 0).map(([k, v]) => (
            <li key={k} className="flex justify-between"><span className="capitalize text-muted">{k}</span><span className="text-text">{v.toLocaleString()}</span></li>
          ))}
        </ul>
      </Card> : null}

      <Card className="space-y-2">
        <h3 className="font-semibold text-text">Recent rewards</h3>
        {snapshot.feed.length === 0 ? <p className="text-sm text-muted">Log a workout to start earning XP.</p> : (
          <ul className="space-y-1">
            {snapshot.feed.slice(0, 20).map((e, i) => (
              <li key={`${e.at}-${i}`} className="flex items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 truncate text-text">{e.label}</span>
                <span className="shrink-0 text-xs text-muted">
                  {e.xp > 0 ? `+${e.xp} XP ` : ''}{e.gp > 0 ? `+${e.gp} GP ` : ''}· {formatDate(e.at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card className="space-y-2">
        <h3 className="font-semibold text-text">New game</h3>
        <p className="text-xs text-muted">
          Start over at level 1 from today: XP, gold, gear, chests, achievements, quests, streak and the arena reset. Your training history
          is untouched and still sets your ability scores and PR baselines; your goal settings carry over.
        </p>
        {confirmNew ? (
          <ConfirmRow busy={busy} label="Start a new game" onCancel={() => setConfirmNew(false)} onConfirm={() => { setConfirmNew(false); onNewGame() }} />
        ) : (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => setConfirmNew(true)}>Start a new game…</Button>
        )}
      </Card>
    </div>
  )
}

/** The hero sprite for the current level, glowing in the colour of the best equipped rarity. */
function HeroPortrait({ snapshot }: { snapshot: GameSnapshot }) {
  const items = Object.values(snapshot.equipped).filter((x): x is GearItem => !!x)
  const best = items.reduce<GearItem | null>((b, it) => (!b || rarityRank(it.rarity) > rarityRank(b.rarity) ? it : b), null)
  const glow = best && rarityRank(best.rarity) >= 1 ? `drop-shadow(0 0 6px var(--rarity-${best.rarity}))` : undefined
  return (
    <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-border bg-bg">
      <Sprite id={heroSprite(snapshot.level.level)} size={64} className="game-bob" style={glow ? { filter: glow } : undefined} label={`${heroLook(snapshot.level.level).name} hero`} />
    </div>
  )
}

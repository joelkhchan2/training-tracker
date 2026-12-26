import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Button } from '../../components/ui/Button'
import { cn } from '../../lib/cn'
import { ARENA, zoneFor, type ArenaClaim, type ArenaFightLog, type HeroCombat } from '../../domain/game'
import { GameDialog } from './ChestRoll'
import { Sprite } from './Sprite'
import { CURRENCY_ICON } from './icons'
import { heroSprite, monsterSprite, spriteUrl, zoneScene, type ZoneScene } from './sprites'

/** Zone backdrop with the hero on the left and a monster on the right. */
export function ArenaScene({ stage, heroId, monster, heroClass, monsterClass, heroHp, monsterHp, overlay, shake, height = 168 }: {
  stage: number; heroId: string; monster: string
  heroClass?: string; monsterClass?: string
  heroHp?: { now: number; max: number }; monsterHp?: { now: number; max: number }
  overlay?: ReactNode; shake?: boolean; height?: number
}) {
  const scene = zoneScene(zoneFor(stage).name)
  const ms = monsterSprite(monster)
  return (
    <div className={cn('relative overflow-hidden rounded-2xl border border-border', shake && 'game-shake')} style={{ height, background: scene.sky }}>
      <SceneLayers scene={scene} />
      <div className="absolute bottom-8 left-[14%] flex flex-col items-center">
        {heroHp ? <HpBar {...heroHp} tone="hero" /> : null}
        <div className={heroClass}><Sprite id={heroId} size={72} /></div>
      </div>
      <div className="absolute bottom-8 right-[14%] flex flex-col items-center">
        {monsterHp ? <HpBar {...monsterHp} tone="monster" /> : null}
        <div className={monsterClass}><Sprite id={ms.id} hue={ms.hue} size={72} flip /></div>
      </div>
      {overlay}
    </div>
  )
}

function SceneLayers({ scene }: { scene: ZoneScene }) {
  const layer = (id: string, filter: string, extra?: string, size = 'auto 100%', repeat = 'repeat-x') => (
    <div aria-hidden="true" className={cn('game-pixel absolute inset-0', extra)}
      style={{ backgroundImage: `url(${spriteUrl(id)})`, backgroundRepeat: repeat, backgroundSize: size, backgroundPosition: 'left bottom', filter: filter === 'none' ? undefined : filter }} />
  )
  return (
    <>
      {scene.skyImg ? layer(scene.skyImg, 'none') : null}
      {scene.wall ? layer('wall-brick', 'brightness(0.5)', undefined, '32px 32px', 'repeat') : null}
      {scene.clouds ? layer(scene.clouds.id, scene.clouds.filter, 'game-drift') : null}
      {scene.mountains ? <div className="absolute inset-x-0 bottom-6 top-0">{layer('scenes/mountains-far', scene.mountains)}</div> : null}
      {scene.mountains ? <div className="absolute inset-x-0 bottom-3 top-6">{layer('scenes/mountains-near', scene.mountains)}</div> : null}
      <div className="game-pixel absolute inset-x-0 bottom-0 h-12" aria-hidden="true"
        style={{ backgroundImage: `url(${spriteUrl(scene.floor)})`, backgroundSize: '32px 32px', filter: scene.floorFilter === 'none' ? undefined : scene.floorFilter }} />
    </>
  )
}

function HpBar({ now, max, tone }: { now: number; max: number; tone: 'hero' | 'monster' }) {
  const f = max > 0 ? Math.max(0, Math.min(1, now / max)) : 0
  return (
    <div className="mb-1 w-20">
      <div className="h-2 overflow-hidden rounded-full border border-black/40 bg-black/40">
        <div className={cn('h-full transition-[width] duration-300', tone === 'hero' ? 'bg-emerald-400' : 'bg-red-500')} style={{ width: `${f * 100}%` }} />
      </div>
      <p className="text-center text-[10px] font-bold text-white [text-shadow:0_1px_2px_#000]">{now}/{max}</p>
    </div>
  )
}

const BASE_TURN_MS = 560

/** Plays back fights that were already resolved (seeded and stored), blow by blow.
 *  Presentation only: skipping or closing changes nothing. */
export function BattleView({ fights, claim, hero, level, onClose }: {
  fights: ArenaFightLog[]; claim: ArenaClaim; hero: HeroCombat; level: number; onClose: () => void
}) {
  const [idx, setIdx] = useState(0)
  /** -1 = intro, 0..turns-1 = blows, turns.length = outcome. */
  const [step, setStep] = useState(-1)
  const [speed, setSpeed] = useState<1 | 2 | 4>(1)
  const [auto, setAuto] = useState(true)
  const [done, setDone] = useState(fights.length === 0)
  const f = fights[idx]
  const turnMs = BASE_TURN_MS / speed
  const heroId = heroSprite(level)

  useEffect(() => {
    if (done || !f) return
    let ms: number
    if (step === -1) ms = (f.boss ? 1600 : 650) / speed
    else if (step < f.turns.length) ms = turnMs
    else if (!auto) return
    else ms = (f.cleared ? 1500 : 1000) / speed
    const t = setTimeout(() => {
      if (step < f.turns.length) setStep(step + 1)
      else if (idx + 1 < fights.length) { setIdx(idx + 1); setStep(-1) }
      else setDone(true)
    }, ms)
    return () => clearTimeout(t)
  }, [done, f, step, speed, auto, idx, fights.length, turnMs])

  const next = () => {
    if (idx + 1 < fights.length) { setIdx(idx + 1); setStep(-1) } else setDone(true)
  }

  if (done || !f) return <BattleSummary claim={claim} onClose={onClose} />

  const turn = step >= 0 && step < f.turns.length ? f.turns[step] : null
  const shown = turn ?? (step >= f.turns.length ? f.turns[f.turns.length - 1] : null)
  const heroNow = shown ? shown.heroHp : hero.hp
  const monNow = shown ? shown.monsterHp : f.monsterHp
  const outcome = step >= f.turns.length
  const need = f.boss ? 1 : ARENA.winsPerStage
  const pips = outcome || !f.win ? f.progressAfter : f.progressAfter - 1
  const key = `${idx}:${step}`
  const style = { '--game-step': `${Math.round(turnMs * 0.9)}ms`, '--game-float': `${Math.round(turnMs * 1.6)}ms` } as CSSProperties

  const heroClass = outcome ? (f.win ? 'game-bob' : 'game-die') : turn?.by === 'hero' ? 'game-lunge-r' : turn?.by === 'monster' && !turn.miss ? 'game-hit' : step === -1 ? 'game-bob' : undefined
  const monClass = outcome ? (f.win ? 'game-die' : 'game-bob') : turn?.by === 'monster' && !turn.miss ? 'game-lunge-l' : turn?.by === 'hero' ? 'game-hit' : step === -1 ? 'game-bob' : undefined

  const overlay = (
    <>
      {turn ? (
        <div key={key} className={cn('absolute top-6', turn.by === 'hero' ? 'right-[18%]' : 'left-[18%]')}>
          <div className={cn('game-float font-black [text-shadow:0_2px_0_#000]', turn.miss ? 'text-base text-sky-200' : turn.crit ? 'text-3xl text-yellow-300' : 'text-xl text-white')}>
            {turn.miss ? 'Dodged!' : turn.crit ? `${turn.dmg}! CRIT` : turn.dmg}
          </div>
        </div>
      ) : null}
      {step === -1 && f.boss ? (
        <div className="game-pop absolute inset-x-0 top-3 text-center">
          <p className="text-xs font-bold uppercase tracking-widest text-yellow-300 [text-shadow:0_1px_2px_#000]">Boss</p>
          <p className="text-lg font-black text-white [text-shadow:0_2px_0_#000]">{f.monster}</p>
        </div>
      ) : null}
      {outcome ? (
        <div className="game-pop absolute inset-x-0 top-3 text-center">
          <p className={cn('text-2xl font-black [text-shadow:0_2px_0_#000]', f.win ? 'text-yellow-300' : 'text-red-300')}>{f.win ? 'Victory!' : 'Defeated'}</p>
          <p className="text-xs font-semibold text-white [text-shadow:0_1px_2px_#000]">
            {f.win ? <span className="inline-flex items-center gap-1"><Sprite id={CURRENCY_ICON.gp} size={17} />+{f.gp} GP</span> : 'Train to grow stronger'}
            {f.firstClear ? ' · first clear bonus' : ''}
          </p>
        </div>
      ) : null}
    </>
  )

  return (
    <GameDialog label="Arena battle" closable onClose={() => setDone(true)}>
      <div style={style} className="space-y-3 text-left">
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-semibold text-text">{zoneFor(f.stage).name} · Stage {f.stage}</span>
          <span className="text-xs text-muted">Fight {idx + 1} of {fights.length}</span>
        </div>
        <ArenaScene stage={f.stage} heroId={heroId} monster={f.monster} heroClass={heroClass} monsterClass={monClass}
          heroHp={{ now: heroNow, max: hero.hp }} monsterHp={{ now: monNow, max: f.monsterHp }} overlay={overlay} shake={!!turn?.crit} height={200} />
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-text">{f.boss ? 'Boss: ' : ''}{f.monster}</p>
          <div className="flex gap-1" role="img" aria-label={`Stage progress ${pips} of ${need} wins`}>
            {Array.from({ length: need }, (_, i) => (
              <span key={i} className={cn('h-2.5 w-2.5 rounded-full border border-border', i < pips ? 'bg-accent' : 'bg-bg')} />
            ))}
          </div>
        </div>
        {outcome && f.cleared ? (
          <p className="game-pop text-center text-sm font-bold text-[var(--rarity-legendary)]">
            {f.boss ? `Boss defeated! A boss chest is in your Bag.` : `Stage ${f.stage} cleared!`}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setSpeed(speed === 1 ? 2 : speed === 2 ? 4 : 1)} aria-label={`Speed ${speed}x, tap to change`}>{speed}x</Button>
          <Button size="sm" variant="secondary" aria-pressed={auto} onClick={() => setAuto(!auto)}>{auto ? 'Auto: on' : 'Auto: off'}</Button>
          {outcome && !auto ? <Button size="sm" onClick={next}>{idx + 1 < fights.length ? 'Next fight' : 'Results'}</Button> : null}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setDone(true)}>Skip</Button>
        </div>
      </div>
    </GameDialog>
  )
}

function BattleSummary({ claim, onClose }: { claim: ArenaClaim; onClose: () => void }) {
  const zoneChanged = useMemo(() => zoneFor(claim.stageBefore).name !== zoneFor(claim.stageAfter).name, [claim])
  return (
    <GameDialog label="Battle results" closable onClose={onClose}>
      <h2 className="text-xl font-black text-text">Battle results</h2>
      <div className="grid grid-cols-3 gap-2">
        <Box label="Won" value={claim.wins} />
        <Box label="Lost" value={claim.losses} />
        <Box label="Gold" value={<span className="inline-flex items-center gap-1"><Sprite id={CURRENCY_ICON.gp} size={17} />+{claim.gp}</span>} />
      </div>
      <p className="text-sm text-text">
        {claim.stageAfter > claim.stageBefore ? `Advanced from stage ${claim.stageBefore} to ${claim.stageAfter}.` : `Still on stage ${claim.stageAfter}.`}
      </p>
      {zoneChanged ? <p className="game-pop text-sm font-bold text-accent">New zone: {zoneFor(claim.stageAfter).name}!</p> : null}
      {claim.bosses.length > 0 ? <p className="text-sm font-semibold text-[var(--rarity-legendary)]">Boss chest{claim.bosses.length > 1 ? 's' : ''} earned (stage {claim.bosses.join(', ')}). Open {claim.bosses.length > 1 ? 'them' : 'it'} in the Bag.</p> : null}
      {claim.losses > 0 && claim.stageAfter === claim.stageBefore ? (
        <p className="text-xs text-muted">This monster is tough right now. Stronger lifts (STR), harder sends (DEX) and more cardio (CON) are the fastest way past it.</p>
      ) : null}
      <Button fullWidth onClick={onClose}>Done</Button>
    </GameDialog>
  )
}

function Box({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-bg p-2">
      <p className="text-xs uppercase text-muted">{label}</p>
      <p className="text-xl font-bold text-text">{value}</p>
    </div>
  )
}

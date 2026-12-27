import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Button } from '../../components/ui/Button'
import { cn } from '../../lib/cn'
import { ARENA, isBossStage, zoneFor, type ArenaClaim, type ArenaFightLog, type HeroCombat } from '../../domain/game'
import { GameDialog } from './ChestRoll'
import { playSfx } from './sfx'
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
  const boss = isBossStage(stage)
  return (
    <div className={cn('relative overflow-hidden rounded-2xl border border-border', shake && 'game-shake')} style={{ height, background: scene.sky }}>
      <SceneLayers scene={scene} />
      <div className="absolute bottom-7 left-[10%] flex flex-col items-center">
        {heroHp ? <HpBar {...heroHp} tone="hero" /> : null}
        <div className={heroClass}><Sprite id={heroId} size={80} /></div>
      </div>
      <div className="absolute bottom-7 right-[10%] flex flex-col items-center">
        {monsterHp ? <HpBar {...monsterHp} tone="monster" /> : null}
        <div className={monsterClass}><Sprite id={ms.id} hue={ms.hue} size={boss ? 112 : 80} flip /></div>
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
      {scene.clouds ? layer(scene.clouds.id, scene.clouds.filter, 'game-drift opacity-50') : null}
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
      <p className="mx-auto mt-0.5 w-fit rounded bg-black/60 px-1 text-center text-[11px] font-bold leading-tight text-white">{now}/{max}</p>
    </div>
  )
}

const BASE_TURN_MS = 620
/** Share of a blow spent winding up; the hit, the number and the HP drop all land after it. */
const WINDUP = 0.4
const SPEED_KEY = 'tt-battle-speed'
type Speed = 1 | 2 | 4

function readSpeed(): Speed {
  try { const v = Number(localStorage.getItem(SPEED_KEY)); return v === 2 || v === 4 ? v : 1 } catch { return 1 }
}

/** Plays back fights that were already resolved (seeded and stored), blow by blow.
 *  Presentation only: skipping or closing changes nothing. */
export function BattleView({ fights, claim, hero, level, onClose }: {
  fights: ArenaFightLog[]; claim: ArenaClaim; hero: HeroCombat; level: number; onClose: () => void
}) {
  const [idx, setIdx] = useState(0)
  /** -1 = intro; then two ticks per blow (even = wind-up, odd = impact); 2 x turns = outcome. */
  const [tick, setTick] = useState(-1)
  const [speed, setSpeed] = useState<Speed>(readSpeed)
  const [auto, setAuto] = useState(true)
  const [done, setDone] = useState(fights.length === 0)
  const f = fights[idx]
  const turnMs = BASE_TURN_MS / speed
  const heroId = heroSprite(level)

  useEffect(() => {
    if (done || !f) return
    const end = f.turns.length * 2
    let ms: number
    if (tick === -1) ms = (f.boss ? 1600 : 650) / speed
    else if (tick < end) ms = turnMs * (tick % 2 === 0 ? WINDUP : 1 - WINDUP)
    else if (!auto) return
    else ms = (f.cleared || f.fell ? 1700 : 1000) / speed
    const t = setTimeout(() => {
      if (tick < end) setTick(tick + 1)
      else if (idx + 1 < fights.length) { setIdx(idx + 1); setTick(-1) }
      else setDone(true)
    }, ms)
    return () => clearTimeout(t)
  }, [done, f, tick, speed, auto, idx, fights.length, turnMs])

  useEffect(() => {
    if (done || !f || tick < 0) return
    if (tick === f.turns.length * 2) playSfx(f.win ? 'win' : 'lose')
    else if (tick % 2 === 1 && !f.turns[(tick - 1) / 2].miss) playSfx(f.turns[(tick - 1) / 2].crit ? 'crit' : 'hit')
  }, [done, f, tick])

  const next = () => {
    if (idx + 1 < fights.length) { setIdx(idx + 1); setTick(-1) } else setDone(true)
  }
  const changeSpeed = () => {
    const s: Speed = speed === 1 ? 2 : speed === 2 ? 4 : 1
    setSpeed(s)
    try { localStorage.setItem(SPEED_KEY, String(s)) } catch { /* not remembered: fine */ }
  }

  if (done || !f) return <BattleSummary claim={claim} onClose={onClose} />

  const outcome = tick >= f.turns.length * 2
  const step = Math.floor(tick / 2)
  const turn = tick >= 0 && !outcome ? f.turns[step] : null
  const impact = tick % 2 === 1
  // HP shown is what is left after the last blow that has LANDED.
  const landed = outcome ? f.turns[f.turns.length - 1] : tick < 0 ? undefined : impact ? f.turns[step] : f.turns[step - 1]
  const heroNow = landed ? landed.heroHp : hero.hp
  const monNow = landed ? landed.monsterHp : f.monsterHp
  const need = f.boss ? 1 : ARENA.winsPerStage
  const pips = f.fell ? 0 : outcome || !f.win ? f.progressAfter : f.progressAfter - 1
  const style = { '--game-step': `${Math.round(turnMs * 0.95)}ms`, '--game-land': `${Math.round(turnMs * (1 - WINDUP))}ms`, '--game-float': `${Math.round(turnMs * 1.5)}ms` } as CSSProperties

  const heroClass = outcome ? (f.win ? 'game-bob' : 'game-die') : !turn ? 'game-bob' : turn.by === 'hero' ? 'game-lunge-r' : !impact ? undefined : turn.miss ? 'game-dodge' : 'game-hit'
  const monClass = outcome ? (f.win ? 'game-die' : 'game-bob') : !turn ? 'game-bob' : turn.by === 'monster' ? 'game-lunge-l' : !impact ? undefined : turn.miss ? 'game-dodge' : 'game-hit'

  const overlay = (
    <>
      {turn && impact ? (
        <div key={`${idx}:${step}`} className={cn('absolute top-8', turn.by === 'hero' ? 'right-[16%]' : 'left-[16%]')}>
          <div className={cn('game-float game-outline font-black', turn.miss ? 'text-lg text-sky-200' : turn.crit ? 'text-4xl text-yellow-300' : 'text-2xl text-white')}>
            {turn.miss ? 'Dodged!' : turn.crit ? `${turn.dmg}!` : turn.dmg}
          </div>
        </div>
      ) : null}
      {tick === -1 && f.boss ? (
        <div className="game-pop absolute inset-x-0 top-3 flex justify-center">
          <div className="rounded-xl bg-black/70 px-4 py-1 text-center">
            <p className="text-xs font-bold uppercase tracking-widest text-yellow-300">Boss</p>
            <p className="text-lg font-black text-white">{f.monster}</p>
          </div>
        </div>
      ) : null}
      {outcome ? (
        <div className="game-pop absolute inset-x-0 top-3 flex justify-center">
          <div className="rounded-xl bg-black/70 px-4 py-1 text-center">
            <p className={cn('text-2xl font-black', f.win ? 'text-yellow-300' : 'text-red-300')}>{f.win ? 'Victory!' : 'Defeated'}</p>
            <p className="flex items-center justify-center gap-1 text-xs font-semibold text-white">
              {f.win ? <span className="inline-flex items-center gap-1"><Sprite id={CURRENCY_ICON.gp} size={17} />+{f.gp} GP</span> : 'Train to grow stronger'}
              {f.firstClear ? <span>(first clear bonus)</span> : null}
            </p>
          </div>
        </div>
      ) : null}
    </>
  )

  return (
    <GameDialog label="Arena battle" closable backdropCloses={false} onClose={() => setDone(true)}>
      <div style={style} className="space-y-3 text-left">
        <div className="flex items-baseline justify-between text-sm">
          <span className="font-semibold text-text">{zoneFor(f.stage).name} · Stage {f.stage}</span>
          <span className="text-xs text-muted">Fight {idx + 1} of {fights.length}</span>
        </div>
        <ArenaScene stage={f.stage} heroId={heroId} monster={f.monster} heroClass={heroClass} monsterClass={monClass}
          heroHp={{ now: heroNow, max: hero.hp }} monsterHp={{ now: monNow, max: f.monsterHp }} overlay={overlay} shake={impact && !!turn?.crit} height={f.boss ? 248 : 216} />
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-text">{f.boss ? 'Boss: ' : ''}{f.monster}</p>
          <div className="flex gap-1" role="img" aria-label={`Stage progress ${pips} of ${need} wins`}>
            {Array.from({ length: need }, (_, i) => (
              <span key={i} className={cn('h-2.5 w-2.5 rounded-full border border-border', i < pips ? 'bg-accent' : 'bg-bg')} />
            ))}
          </div>
        </div>
        {/* Always takes its space, so the buttons never move under a finger. */}
        <p className={cn('min-h-10 text-center text-sm font-bold', outcome && 'game-pop', f.fell ? 'text-muted' : 'text-[var(--rarity-legendary)]')}>
          {!outcome ? '' : f.cleared ? (f.boss ? 'Boss defeated! A boss chest is in your Bag.' : `Stage ${f.stage} cleared!`)
            : f.fell ? `Pushed back to stage ${f.stage - 1}. ${f.boss ? ARENA.winsToRetryBoss : ARENA.winsToRetry} wins there earn a rematch.` : ''}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={changeSpeed} aria-label={`Speed ${speed}x, tap to change`}>{speed}x</Button>
          <Button size="sm" variant="secondary" aria-pressed={auto} onClick={() => setAuto(!auto)}>{auto ? 'Auto: on' : 'Auto: off'}</Button>
          {outcome && !auto ? <Button size="sm" onClick={next}>{idx + 1 < fights.length ? 'Next fight' : 'Results'}</Button> : null}
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setDone(true)}>Skip</Button>
        </div>
      </div>
    </GameDialog>
  )
}

function BattleSummary({ claim, onClose }: { claim: ArenaClaim; onClose: () => void }) {
  const zoneChanged = useMemo(() => claim.stageAfter > claim.stageBefore && zoneFor(claim.stageBefore).name !== zoneFor(claim.stageAfter).name, [claim])
  return (
    <GameDialog label="Battle results" closable onClose={onClose}>
      <h2 className="text-xl font-black text-text">Battle results</h2>
      <div className="grid grid-cols-3 gap-2">
        <Box label="Won" value={claim.wins} />
        <Box label="Lost" value={claim.losses} />
        <Box label="Gold" value={<span className="inline-flex items-center gap-1"><Sprite id={CURRENCY_ICON.gp} size={17} />+{claim.gp}</span>} />
      </div>
      <p className="text-sm text-text">
        {claim.stageAfter > claim.stageBefore ? `Advanced from stage ${claim.stageBefore} to ${claim.stageAfter}.`
          : claim.stageAfter < claim.stageBefore ? `Pushed back from stage ${claim.stageBefore} to ${claim.stageAfter}. A few wins there earn a rematch.` : `Still on stage ${claim.stageAfter}.`}
      </p>
      {zoneChanged ? <p className="game-pop text-sm font-bold text-accent">New zone: {zoneFor(claim.stageAfter).name}!</p> : null}
      {claim.bosses.length > 0 ? <p className="text-sm font-semibold text-[var(--rarity-legendary)]">Boss chest{claim.bosses.length > 1 ? 's' : ''} earned (stage {claim.bosses.join(', ')}). Open {claim.bosses.length > 1 ? 'them' : 'it'} in the Bag.</p> : null}
      {claim.losses > claim.wins ? (
        <p className="text-xs text-muted">Close to your limit. Every session you log makes the hero stronger, so train and come back with fresh energy.</p>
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

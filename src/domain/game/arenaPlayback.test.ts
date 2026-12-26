import { describe, expect, it } from 'vitest'
import { ARENA, HERO_LOOKS, heroCombat, heroLook, monsterFor, nextBossStage, runArena, simulateFight, upgradeOdds, winChance } from './arena'
import { seededRng } from './rng'
import { emptyGameState } from './types'

const hero = heroCombat({ str: 15, dex: 13, con: 14, level: 1, gear: 0 })

describe('arena playback and odds', () => {
  it('turn record matches the fight result and HP only goes down', () => {
    for (let st = 1; st < 60; st += 7) {
      const m = monsterFor(st)
      const r = simulateFight(hero, m, seededRng(`t:${st}`))
      const last = r.turns[r.turns.length - 1]
      expect(r.win ? last.monsterHp : last.heroHp).toBe(0)
      if (!r.win && r.rounds < ARENA.maxRounds) expect(last.by).toBe('monster')
      let h = hero.hp, mh = m.hp
      for (const t of r.turns) { expect(t.heroHp).toBeLessThanOrEqual(h); expect(t.monsterHp).toBeLessThanOrEqual(mh); h = t.heroHp; mh = t.monsterHp }
      expect(r.heroHpLeft).toBe(last.heroHp)
    }
  })

  it('replaying a claim from the state before it gives the same fights', () => {
    const arena = emptyGameState().arena
    const run = runArena({ userId: 'u', arena, hero, energy: 30, at: 't' })
    const again = runArena({ userId: 'u', arena, hero: run.claim.hero!, energy: run.claim.fights, at: 't' })
    expect(again.log).toEqual(run.log)
    expect(again.claim).toEqual(run.claim)
    expect(run.log.reduce((s, f) => s + f.gp, 0)).toBe(run.claim.gp)
  })

  it('first clear of a stage pays a one-off bonus', () => {
    const run = runArena({ userId: 'u', arena: emptyGameState().arena, hero, energy: 12, at: 't' })
    const clears = run.log.filter(f => f.cleared)
    expect(clears.length).toBeGreaterThan(0)
    expect(clears.every(f => f.firstClear && f.gp >= ARENA.firstClearGpBase + f.stage)).toBe(true)
    // Coming back to an already-cleared stage (e.g. after a reset of position) pays no bonus again.
    const replayStage = runArena({ userId: 'u', arena: { ...emptyGameState().arena, maxStage: 50 }, hero, energy: 12, at: 't' })
    expect(replayStage.log.some(f => f.firstClear)).toBe(false)
  })

  it('win chance is deterministic and rises with real stats', () => {
    const boss = monsterFor(nextBossStage(18))
    expect(winChance(hero, boss)).toBe(winChance(hero, boss))
    const p = { str: 15, dex: 13, con: 14, level: 3, gear: 0 }
    const base = winChance(heroCombat(p), boss)
    for (const u of upgradeOdds(p, boss)) expect(u.chance).toBeGreaterThanOrEqual(base)
    expect(nextBossStage(1)).toBe(10)
    expect(nextBossStage(10)).toBe(10)
    expect(nextBossStage(11)).toBe(20)
  })

  it('hero look upgrades at milestones', () => {
    expect(heroLook(1).id).toBe('villager')
    expect(heroLook(5).id).toBe('fighter')
    expect(heroLook(29).id).toBe('knight')
    expect(heroLook(999).next).toBeNull()
    expect(new Set(HERO_LOOKS.map(l => l.id)).size).toBe(HERO_LOOKS.length)
  })
})

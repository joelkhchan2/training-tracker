import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HERO_LOOKS, ZONES, zoneFor } from '../../domain/game'
import { chestSprite, monsterSprite, zoneScene } from './sprites'

const file = (id: string) => join(__dirname, '../../../public/game/sprites', `${id}.png`)

describe('game sprites', () => {
  it('every authored monster and boss has its own bundled sprite', () => {
    for (const z of ZONES) for (const name of [...z.monsters, z.boss]) {
      const s = monsterSprite(name)
      expect(s.id, name).toMatch(/^m-/)
      expect(existsSync(file(s.id)), `${name} -> ${s.id}`).toBe(true)
    }
    const asc = zoneFor(75)
    expect(existsSync(file(monsterSprite(asc.boss).id))).toBe(true)
    expect(monsterSprite(zoneFor(65).boss).hue).not.toBe(monsterSprite(asc.boss).hue)
  })
  it('hero looks, chests and zone floors exist', () => {
    for (const l of HERO_LOOKS) expect(existsSync(file(`hero-${l.id}`)), l.id).toBe(true)
    for (const r of [null, 'uncommon', 'rare', 'epic'] as const) expect(existsSync(file(chestSprite(r)))).toBe(true)
    for (const z of [...ZONES.map(z => z.name), 'Ascension III']) expect(existsSync(file(zoneScene(z).floor))).toBe(true)
  })
})


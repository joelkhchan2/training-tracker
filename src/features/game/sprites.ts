import { heroLook, type Rarity } from '../../domain/game'

/** Bundled CC0 pixel sprites (public/game/sprites, see public/game/LICENSE.md). */
export const spriteUrl = (id: string) => `${import.meta.env.BASE_URL}game/sprites/${id}.png`

const MONSTER: Record<string, string> = {
  'Boulder Imp': 'm-crab', 'Scree Rat': 'm-rat', 'Chalk Wisp': 'm-ghost', 'The Sandbagger': 'm-cyclops',
  'Crimp Goblin': 'm-goblin', 'Sloper Slime': 'm-slime', 'Pinch Harpy': 'm-harpy', 'Overhang Ogre': 'm-ogre',
  'Barbell Golem': 'm-golem', 'Plate Spider': 'm-spider', 'Rack Wraith': 'm-wraith', 'The Plateau King': 'm-skeleton-king',
  'Frost Pumper': 'm-ice2', 'Ice Dyno': 'm-ice', 'Rime Wolf': 'm-wolf', 'Glacier Wyrm': 'm-white-dragon',
  'Thunder Ram': 'm-ram', 'Gale Hawk': 'm-hawk', 'Squall Shade': 'm-shade', 'Tempest Titan': 'm-yeti',
  'Summit Sentinel': 'm-sentinel', 'Cloud Lich': 'm-lich', 'Altitude Hydra': 'm-hydra', 'The Final Rep': 'm-demon',
}

/** Sprite for a monster; Ascension bosses ("The Final Rep (Ascension II)") are a dragon, and each
 *  Ascension tints its monsters (hue in degrees) so generated zones still look different. */
export function monsterSprite(name: string): { id: string; hue: number } {
  const m = /^(.*) \(Ascension ([IVXLCDM]+)\)$/.exec(name)
  if (m) return { id: 'm-blue-dragon', hue: (romanValue(m[2]) * 47) % 360 }
  return { id: MONSTER[name] ?? 'm-slime', hue: 0 }
}

function romanValue(s: string): number {
  const v: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 }
  let n = 0
  for (let i = 0; i < s.length; i++) { const a = v[s[i]], b = v[s[i + 1]] ?? 0; n += a < b ? -a : a }
  return n
}

export const heroSprite = (level: number) => `hero-${heroLook(level).id}`

export function chestSprite(floor: Rarity | null): string {
  if (floor === 'epic' || floor === 'legendary') return 'chest-mimic'
  if (floor === 'rare') return 'chest-rare'
  if (floor === 'uncommon') return 'chest-uncommon'
  return 'chest-common'
}

/** Arena backdrop per zone: sky gradient, floor tile and an Ascension hue shift. */
export function zoneScene(zone: string): { sky: string; floor: string; hue: number } {
  const asc = /^Ascension ([IVXLCDM]+)$/.exec(zone)
  if (asc) return { sky: 'linear-gradient(#1b1035, #3b1d5c)', floor: 'floor-brick', hue: (romanValue(asc[1]) * 47) % 360 }
  switch (zone) {
    case 'The Crag': return { sky: 'linear-gradient(#3a6ea5, #a3c4dc)', floor: 'floor-sand', hue: 0 }
    case 'Iron Caverns': return { sky: 'linear-gradient(#101418, #2b313a)', floor: 'floor-brick', hue: 0 }
    case 'Glacier': return { sky: 'linear-gradient(#9fd3f0, #e8f6ff)', floor: 'floor-sand', hue: 170 }
    case 'Storm Ridge': return { sky: 'linear-gradient(#20263a, #50597a)', floor: 'floor-sand', hue: 200 }
    case 'The Summit': return { sky: 'linear-gradient(#f39c6b, #ffd9a8)', floor: 'floor-sand', hue: 330 }
    default: return { sky: 'linear-gradient(#6fb3e0, #cfe8f5)', floor: 'floor-sand', hue: 60 }
  }
}

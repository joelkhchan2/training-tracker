import { heroLook, type Rarity } from '../../domain/game'

/** Bundled CC0 pixel sprites (public/game/sprites, see public/game/LICENSE.md). */
/** `id` is a sprite name, or `folder/name` for other game art (icons/, scenes/). */
export const spriteUrl = (id: string) => `${import.meta.env.BASE_URL}game/${id.includes('/') ? id : `sprites/${id}`}.png`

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

/** Arena backdrop per zone, built from layers (back to front): sky, mountains, drifting clouds,
 *  or a cave wall, then the floor. Filters recolour the CC0 layers per zone. */
export interface ZoneScene {
  sky: string
  skyImg: string | null
  mountains: string | null
  clouds: { id: string; filter: string } | null
  wall: boolean
  floor: string
  floorFilter: string
}

export function zoneScene(zone: string): ZoneScene {
  const asc = /^Ascension ([IVXLCDM]+)$/.exec(zone)
  const base: ZoneScene = { sky: 'linear-gradient(#6fb3e0, #cfe8f5)', skyImg: null, mountains: 'none', clouds: { id: 'scenes/clouds-white', filter: 'none' }, wall: false, floor: 'floor-sand', floorFilter: 'hue-rotate(60deg)' }
  if (asc) {
    const h = (romanValue(asc[1]) * 47) % 360
    return { ...base, sky: 'linear-gradient(#1b1035, #3b1d5c)', mountains: `hue-rotate(${h}deg) brightness(0.55)`, clouds: { id: 'scenes/clouds-white', filter: `brightness(0.5) sepia(1) hue-rotate(${h}deg)` }, floor: 'floor-brick', floorFilter: `hue-rotate(${h}deg)` }
  }
  switch (zone) {
    case 'The Crag': return { ...base, sky: 'linear-gradient(#3a6ea5, #a3c4dc)', mountains: 'hue-rotate(185deg) saturate(0.45) brightness(0.95)', floorFilter: 'none' }
    case 'Iron Caverns': return { ...base, sky: 'linear-gradient(#101418, #2b313a)', mountains: null, clouds: null, wall: true, floor: 'floor-brick', floorFilter: 'brightness(0.8)' }
    case 'Glacier': return { ...base, sky: 'linear-gradient(#9fd3f0, #e8f6ff)', mountains: 'hue-rotate(40deg) saturate(0.35) brightness(1.45)', floorFilter: 'hue-rotate(170deg) saturate(0.4) brightness(1.3)' }
    case 'Storm Ridge': return { ...base, sky: 'linear-gradient(#20263a, #50597a)', mountains: 'hue-rotate(60deg) saturate(0.5) brightness(0.55)', clouds: { id: 'scenes/clouds-white', filter: 'brightness(0.55)' }, floorFilter: 'hue-rotate(200deg) brightness(0.7)' }
    case 'The Summit': return { ...base, sky: 'linear-gradient(#5b3a8c, #f39c6b 70%, #ffd9a8)', mountains: 'hue-rotate(250deg) brightness(0.8)', clouds: { id: 'scenes/clouds-sunset', filter: 'none' }, floorFilter: 'hue-rotate(330deg)' }
    default: return base
  }
}

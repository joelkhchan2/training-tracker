import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ACHIEVEMENT_CATEGORIES, BONUS_QUESTS, DAILY_QUEST_KEYS, ITEM_BASES, UNIQUES, type GearSlot } from '../../domain/game'
import { CATEGORY_ICON, CURRENCY_ICON, PURCHASE_ICON, SLOT_ICON, itemIcon, questIcon } from './icons'
import { zoneScene } from './sprites'

const exists = (id: string) => existsSync(join(__dirname, '../../../public/game', `${id}.png`))

describe('game icons', () => {
  it('every item base gets its own icon, and every unique too', () => {
    for (const [slot, bases] of Object.entries(ITEM_BASES) as [GearSlot, readonly string[]][]) for (const base of bases) {
      const id = itemIcon({ slot, name: `Sturdy ${base} of the Bear`, unique: undefined })
      expect(id, base).toMatch(/^icons\/g-/)
      expect(exists(id), `${base} -> ${id}`).toBe(true)
    }
    for (const u of UNIQUES) expect(exists(itemIcon({ slot: u.slot, name: u.name, unique: { key: u.key, flavor: '' } })), u.key).toBe(true)
    // "Climbing Shoes" is not mistaken for something shorter.
    expect(itemIcon({ slot: 'feet', name: 'Fine Climbing Shoes of the Gecko', unique: undefined })).toBe('icons/g-climbing-shoes')
    expect(itemIcon({ slot: 'legs', name: 'Plain Climbing Pants of Greed', unique: undefined })).toBe('icons/g-climbing-pants')
  })
  it('quests, categories, currencies, slots and scenes all have art', () => {
    for (const k of [...DAILY_QUEST_KEYS, 'w_sessions', 'w_daily', 'w_variety', 'w_rest', 'w_clears', 'w_steps', 'w_pr', 'w_cardio', 'w_climb', 'w_beat', 'w_plan', 'w_core', 'w_balance', 'w_newsends', 'w_grades', ...BONUS_QUESTS.map(b => b.key)]) expect(exists(questIcon(k)), k).toBe(true)
    for (const c of ACHIEVEMENT_CATEGORIES) expect(exists(CATEGORY_ICON[c]), c).toBe(true)
    for (const id of [...Object.values(CURRENCY_ICON), ...Object.values(PURCHASE_ICON), ...Object.values(SLOT_ICON), 'icons/c-chest-open', 'icons/fx-star']) expect(exists(id), id).toBe(true)
    for (const z of ['Foothills', 'The Crag', 'Iron Caverns', 'Glacier', 'Storm Ridge', 'The Summit', 'Ascension IV']) {
      const s = zoneScene(z)
      for (const id of [s.skyImg, s.clouds?.id, s.mountains ? 'scenes/mountains-far' : null, s.mountains ? 'scenes/mountains-near' : null, `sprites/${s.floor}`].filter(Boolean) as string[]) expect(exists(id), `${z}: ${id}`).toBe(true)
    }
  })
})

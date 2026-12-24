import type { Affix, EquipSlot, GearSlot, Rarity } from '../../domain/game'

export const RARITY_TEXT: Record<Rarity, string> = {
  common: 'text-zinc-400',
  uncommon: 'text-green-500',
  rare: 'text-blue-500',
  epic: 'text-purple-500',
  legendary: 'text-orange-500',
}
export const RARITY_BORDER: Record<Rarity, string> = {
  common: 'border-zinc-400/50',
  uncommon: 'border-green-500/60',
  rare: 'border-blue-500/60',
  epic: 'border-purple-500/70',
  legendary: 'border-orange-500/80',
}
export const RARITY_BG: Record<Rarity, string> = {
  common: 'bg-zinc-400',
  uncommon: 'bg-green-500',
  rare: 'bg-blue-500',
  epic: 'bg-purple-500',
  legendary: 'bg-orange-500',
}
export function rarityLabel(r: Rarity): string { return r.charAt(0).toUpperCase() + r.slice(1) }

export function formatAffix(a: Affix): string {
  switch (a.stat) {
    case 'xp_strength': return `+${a.value}% strength XP`
    case 'xp_climbing': return `+${a.value}% climbing XP`
    case 'xp_cardio': return `+${a.value}% cardio XP`
    case 'xp_quest': return `+${a.value}% quest XP`
    case 'xp_all': return `+${a.value}% all XP`
    case 'gp': return `+${a.value}% GP`
    case 'luck': return `+${a.value} chest luck`
    case 'shop_discount': return `-${a.value}% shop prices`
  }
}

export const SLOT_LABEL: Record<EquipSlot | GearSlot, string> = {
  head: 'Head', chest: 'Chest', hands: 'Hands', legs: 'Legs', feet: 'Feet', trinket: 'Trinket', trinket1: 'Trinket', trinket2: 'Trinket',
}

export function formatDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong.'
}

export type HeroTab = 'character' | 'quests' | 'arena' | 'achievements' | 'bag' | 'shop'
export const HERO_TABS: { id: HeroTab; label: string }[] = [
  { id: 'character', label: 'Hero' },
  { id: 'quests', label: 'Quests' },
  { id: 'arena', label: 'Arena' },
  { id: 'achievements', label: 'Feats' },
  { id: 'bag', label: 'Bag' },
  { id: 'shop', label: 'Shop' },
]

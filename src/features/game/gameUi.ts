import type { Affix, EquipSlot, GearSlot, Rarity } from '../../domain/game'

// Colours come from CSS variables (index.css) so light themes get darker, readable shades.
export const RARITY_TEXT: Record<Rarity, string> = {
  common: 'text-[var(--rarity-common)]',
  uncommon: 'text-[var(--rarity-uncommon)]',
  rare: 'text-[var(--rarity-rare)]',
  epic: 'text-[var(--rarity-epic)]',
  legendary: 'text-[var(--rarity-legendary)]',
}
export const RARITY_BORDER: Record<Rarity, string> = {
  common: 'border-[var(--rarity-common)]',
  uncommon: 'border-[var(--rarity-uncommon)]',
  rare: 'border-[var(--rarity-rare)]',
  epic: 'border-[var(--rarity-epic)]',
  legendary: 'border-[var(--rarity-legendary)]',
}
export const RARITY_BG: Record<Rarity, string> = {
  common: 'bg-[var(--rarity-common)]',
  uncommon: 'bg-[var(--rarity-uncommon)]',
  rare: 'bg-[var(--rarity-rare)]',
  epic: 'bg-[var(--rarity-epic)]',
  legendary: 'bg-[var(--rarity-legendary)]',
}
/** Text colour for warnings/highlights in the game UI (orange on dark, dark orange on light). */
export const HIGHLIGHT_TEXT = 'text-[var(--rarity-legendary)]'
export const HIGHLIGHT_BORDER = 'border-[var(--rarity-legendary)]'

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
  head: 'Head', chest: 'Chest', hands: 'Hands', legs: 'Legs', feet: 'Feet', trinket: 'Trinket', trinket1: 'Trinket (left)', trinket2: 'Trinket (right)',
}

export function formatMonth(month: string): string {
  const d = new Date(`${month}-01T12:00:00`)
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long' })
}

/** How long to ignore taps after a dialog closes or a button changes in place, so a fast double
 *  tap cannot land on whatever is underneath. */
export const TAP_GUARD_MS = 450

export function formatDate(iso: string): string {
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function errorMessage(e: unknown): string {
  // Supabase errors are plain objects with a message, not Error instances.
  const msg = e instanceof Error ? e.message : (e as { message?: unknown } | null)?.message
  if (typeof msg !== 'string' || msg === '') return 'Something went wrong. Try again.'
  return /failed to fetch|networkerror|load failed/i.test(msg) ? 'No connection. Nothing was changed; try again when you have signal.' : msg
}

export const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export type HeroTab = 'character' | 'quests' | 'arena' | 'achievements' | 'bag' | 'shop'
export const HERO_TABS: { id: HeroTab; label: string }[] = [
  { id: 'character', label: 'Hero' },
  { id: 'quests', label: 'Quests' },
  { id: 'arena', label: 'Arena' },
  { id: 'achievements', label: 'Feats' },
  { id: 'bag', label: 'Bag' },
  { id: 'shop', label: 'Shop' },
]

import { useAuth } from '../../lib/useAuth'
import { useGame } from '../../data/game'
import type { GameSnapshot } from '../../domain/game'

/** What a logging page hands to the victory screen: the game before the save, and when it was saved. */
export interface SavedMark { before: GameSnapshot | null; savedAt: number }

/** The game as it is now. Read inside a save handler, it is the "before" half of the comparison. */
export function useGameBefore(): GameSnapshot | null {
  const { user } = useAuth()
  return useGame(user?.id).snapshot
}

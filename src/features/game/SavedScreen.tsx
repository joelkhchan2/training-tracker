import { usePrefs } from '../settings/usePrefs'
import { Rays } from './Effects'
import { SessionRewards } from './SessionRewards'
import { Sprite } from './Sprite'
import type { SavedMark } from './useGameBefore'

/** Full-screen confirmation after a climbing, cardio or home session: saved, and what it earned. */
export function SavedScreen({ title, detail, saved, doneTo }: { title: string; detail?: string; saved: SavedMark; doneTo: string }) {
  const gameOn = usePrefs(s => s.gameEnabled)
  return (
    <main className="min-h-dvh bg-bg text-text" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="mx-auto w-full max-w-md space-y-4 p-5">
        <div className="relative flex flex-col items-center gap-2 overflow-hidden pt-4 text-center">
          {gameOn ? (
            <div className="relative flex h-24 items-center justify-center">
              <Rays color="var(--accent)" size={180} />
              <Sprite id="icons/q-clears" size={68} className="game-pop relative" />
            </div>
          ) : <div aria-hidden="true" className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-accent text-3xl font-bold text-accent">✓</div>}
          <h1 className="text-2xl font-black" role="status">{title}</h1>
          {detail ? <p className="text-sm text-muted">{detail}</p> : null}
        </div>
        <SessionRewards saved={saved} doneTo={doneTo} />
      </div>
    </main>
  )
}

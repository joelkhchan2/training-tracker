import { Rays } from './Effects'
import { SessionRewards } from './SessionRewards'
import { Sprite } from './Sprite'
import type { SavedMark } from './useGameBefore'

/** Full-screen confirmation after a climbing, cardio or home session: saved, and what it earned. */
export function SavedScreen({ title, detail, saved, doneTo }: { title: string; detail?: string; saved: SavedMark; doneTo: string }) {
  return (
    <main className="min-h-dvh bg-bg text-text" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="mx-auto w-full max-w-md space-y-4 p-5">
        <div className="relative flex flex-col items-center gap-2 overflow-hidden pt-4 text-center">
          <div className="relative flex h-24 items-center justify-center">
            <Rays color="var(--accent)" size={180} />
            <Sprite id="icons/q-clears" size={68} className="game-pop relative" />
          </div>
          <h1 className="text-2xl font-black" role="status">{title}</h1>
          {detail ? <p className="text-sm text-muted">{detail}</p> : null}
        </div>
        <SessionRewards saved={saved} doneTo={doneTo} />
      </div>
    </main>
  )
}

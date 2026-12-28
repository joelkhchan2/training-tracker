import { NavLink } from 'react-router-dom'
import { cn } from '../../lib/cn'
import { usePrefs } from '../settings/usePrefs'
import { NavIcon, type NavIconName } from './NavIcon'

const LEFT: Tab[] = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { to: '/hero', label: 'Hero', icon: 'hero', end: false },
  { to: '/history', label: 'History', icon: 'history', end: false },
]
const RIGHT: Tab[] = [
  { to: '/progress', label: 'Progress', icon: 'progress', end: false },
  { to: '/programs', label: 'Programs', icon: 'programs', end: false },
  { to: '/settings', label: 'Settings', icon: 'settings', end: false },
]
interface Tab { to: string; label: string; icon: NavIconName; end: boolean }

/** Fixed bottom tab bar with the Log button docked in the middle, where it never covers page content.
 *  Sits in the bottom space `components/ui/AppShell` reserves; rendered once by `AppLayout`. Label
 *  size is fixed in px so a large text setting cannot make seven slots overflow a small phone. */
export function BottomNav({ onLog }: { onLog?: () => void }) {
  const gameOn = usePrefs(s => s.gameEnabled)
  const tab = (t: Tab) => (
    <NavLink key={t.to} to={t.to} end={t.end}
      className={({ isActive }) => cn('flex min-w-0 flex-1 flex-col items-center gap-0.5 pb-1.5 pt-2 text-[9px] min-[360px]:text-[11px]', isActive ? 'font-semibold text-accent' : 'text-muted')}>
      <NavIcon name={t.icon} />
      {t.label}
    </NavLink>
  )
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-bg/95 backdrop-blur-sm" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="mx-auto flex max-w-md items-end">
        {/* Each side takes half, so Log stays in the middle when the Hero tab is hidden. */}
        <div className="flex min-w-0 flex-1 basis-0">{LEFT.filter(t => gameOn || t.to !== '/hero').map(tab)}</div>
        {onLog ? (
          <div className="flex shrink-0 justify-center px-1 pb-1">
            <button type="button" aria-label="Log" onClick={onLog}
              className="flex h-[48px] w-[48px] items-center justify-center rounded-full bg-accent text-[30px] font-bold leading-none text-accent-fg shadow-lg">
              +
            </button>
          </div>
        ) : null}
        <div className="flex min-w-0 flex-1 basis-0">{RIGHT.map(tab)}</div>
      </div>
    </nav>
  )
}

import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import { BottomNav } from './BottomNav'
import { LogMenuSheet } from './LogMenuSheet'

/** Routing shell for the tab-bar pages. Renders the matched page via <Outlet/> and a persistent
 *  BottomNav whose "+ Log" button opens a chooser gated by the viewer's enabled disciplines. Distinct
 *  from components/ui/AppShell (the per-page header). */
export function AppLayout() {
  const [chooserOpen, setChooserOpen] = useState(false)

  return (
    <div className="relative">
      <Outlet />

      <LogMenuSheet open={chooserOpen} onClose={() => setChooserOpen(false)} />

      <BottomNav onLog={() => setChooserOpen(true)} />
    </div>
  )
}

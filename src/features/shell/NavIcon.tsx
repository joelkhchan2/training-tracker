const PATHS: Record<NavIconName, string> = {
  home: 'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M10 20v-6h4v6',
  hero: 'M14.5 4H20v5.5L10.5 19 5 13.5zM4 15l5 5M6.5 17.5 3.5 20.5',
  history: 'M12 7v5l3.5 2M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4v4h4',
  progress: 'M4 20V4M4 20h16M7.5 15.5l4-5 3 2.5 5-6.5',
  programs: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 4.5v5M9 14.5v5',
  strength: 'M3 9.5v5M6 7v10M18 7v10M21 9.5v5M6 12h12',
  climbing: 'M3 20 10 7l4 7 2.5-4L21 20zM10 7V3l4 1.5-4 1.5',
  cardio: 'M3 12h4l2.5-6 4 12 2.5-6h5',
  quickSet: 'M13 3 5 13.5h6L10 21l9-11h-6.5z',
  homeWorkout: 'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5M8.5 15h7M8.5 13v4M15.5 13v4',
}
export type NavIconName = 'home' | 'hero' | 'history' | 'progress' | 'programs' | 'settings' | 'strength' | 'climbing' | 'cardio' | 'homeWorkout' | 'quickSet'

/** Line icons for the tab bar, the Log menu and History. Decorative: always next to a text label. */
export function NavIcon({ name, size = 22, className }: { name: NavIconName; size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={PATHS[name]} />
    </svg>
  )
}

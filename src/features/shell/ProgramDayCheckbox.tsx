/** Offered when a session logged from the + menu matches the program's current day. */
export function ProgramDayCheckbox({ dayName, checked, onChange }: { dayName: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-center gap-3 rounded-xl border border-border bg-bg p-3">
      <input type="checkbox" className="h-5 w-5 shrink-0 accent-accent" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="text-sm text-text">Counts as today&apos;s program day ({dayName})</span>
    </label>
  )
}

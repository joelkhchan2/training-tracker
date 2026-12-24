import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AppShell } from '../../components/ui/AppShell'
import { Card } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import { useAuth } from '../../lib/useAuth'
import { todayLocal, useGame, useGameAction, useToggleQuest } from '../../data/game'
import { questTargetsFor, type ChestGrant, type GameAction, type GearItem, type OpenedChest } from '../../domain/game'
import { AchievementsTab } from './AchievementsTab'
import { ArenaTab } from './ArenaTab'
import { BagTab } from './BagTab'
import { CharacterTab } from './CharacterTab'
import { ChestRoll } from './ChestRoll'
import { QuestsTab } from './QuestsTab'
import { ShopTab } from './ShopTab'
import { HERO_TABS, errorMessage, type HeroTab } from './gameUi'

export function HeroPage() {
  const { user } = useAuth()
  const userId = user?.id
  const [params, setParams] = useSearchParams()
  const tab = (HERO_TABS.find(t => t.id === params.get('tab'))?.id ?? 'character') as HeroTab
  const setTab = (t: HeroTab) => setParams(t === 'character' ? {} : { tab: t }, { replace: true })
  const { data, snapshot, isLoading, isError } = useGame(userId)
  const action = useGameAction(userId)
  const toggle = useToggleQuest(userId)
  const [error, setError] = useState<string | null>(null)
  const [roll, setRoll] = useState<{ opened: OpenedChest; item: GearItem | undefined } | null>(null)

  const run = (a: GameAction) => {
    setError(null)
    action.mutate(a, { onError: e => setError(errorMessage(e)) })
  }
  const openChest = (c: ChestGrant) => {
    setError(null)
    action.mutate({ type: 'openChest', chestKey: c.key }, {
      onSuccess: ({ after }) => {
        const opened = after.opened[c.key]
        if (opened) setRoll({ opened, item: after.items.find(i => i.id === opened.itemId) })
      },
      onError: e => setError(errorMessage(e)),
    })
  }
  const busy = action.isPending || toggle.isPending

  return (
    <AppShell title="Hero">
      <div className="space-y-4">
        <div className="flex gap-1 rounded-xl border border-border bg-surface p-1" role="tablist">
          {HERO_TABS.map(t => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              className={cn('flex-1 rounded-lg py-2 text-xs sm:text-sm', tab === t.id ? 'bg-accent font-semibold text-accent-fg' : 'text-muted')}>
              {t.label}
              {t.id === 'bag' && snapshot && snapshot.unopenedChests.length > 0 ? <span className="ml-1 text-xs">({snapshot.unopenedChests.length})</span> : null}
            </button>
          ))}
        </div>

        {error ? <Card className="border-danger text-sm text-danger">{error}</Card> : null}
        {data?.gameTablesMissing ? (
          <Card className="text-sm text-muted">Game saving is not set up on the server yet. Your level and achievements are shown from your history; chests, gear, quests and the arena unlock once the database update is applied.</Card>
        ) : null}
        {isLoading ? <p className="text-muted">Loading your hero…</p> : null}
        {isError ? <p className="text-danger">Could not load game data.</p> : null}

        {snapshot && data && userId ? (
          <>
            {tab === 'character' ? <CharacterTab snapshot={snapshot} onGoToBag={() => setTab('bag')} /> : null}
            {tab === 'quests' ? (
              <QuestsTab snapshot={snapshot} questTargets={questTargetsFor(data.state.questTargetLog, todayLocal())} busy={busy}
                onToggle={(key, done) => { setError(null); toggle.mutate({ key, done }, { onError: e => setError(errorMessage(e)) }) }}
                onSaveTargets={t => run({ type: 'setQuestTargets', pushups: t.pushups, pullups: t.pullups, weeklySessions: t.weeklySessions, steps: t.steps })}
                onWager={stake => run({ type: 'placeWager', stake })} />
            ) : null}
            {tab === 'arena' ? (
              <ArenaTab snapshot={snapshot} lastClaim={data.state.arena.claims[data.state.arena.claims.length - 1]} progress={data.state.arena.progress} busy={busy}
                onFight={() => run({ type: 'arenaFight' })} />
            ) : null}
            {tab === 'achievements' ? <AchievementsTab snapshot={snapshot} /> : null}
            {tab === 'bag' ? <BagTab snapshot={snapshot} busy={busy} run={run} onOpenChest={openChest} /> : null}
            {tab === 'shop' ? <ShopTab snapshot={snapshot} state={data.state} userId={userId} today={todayLocal()} now={new Date().toISOString()} busy={busy} run={run} /> : null}
          </>
        ) : null}
      </div>
      {roll ? <ChestRoll opened={roll.opened} item={roll.item} onClose={() => setRoll(null)} /> : null}
    </AppShell>
  )
}

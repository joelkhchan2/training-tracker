import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AppShell } from '../../components/ui/AppShell'
import { Card } from '../../components/ui/Card'
import { cn } from '../../lib/cn'
import { useAuth } from '../../lib/useAuth'
import { todayLocal, useGame, useGameAction, useToggleQuest } from '../../data/game'
import { questTargetsFor, runArena, type ArenaClaim, type ArenaFightLog, type ChestGrant, type GameAction, type GearItem, type HeroCombat, type OpenedChest, type Rarity } from '../../domain/game'
import { AchievementsTab } from './AchievementsTab'
import { ArenaTab } from './ArenaTab'
import { BattleView } from './BattleView'
import { markCelebratedLevel, markHeroSeen, powerUpSince, readCelebratedLevel, readHeroSeen } from './heroSeen'
import { LevelUp } from './LevelUp'
import { BagTab } from './BagTab'
import { CharacterTab } from './CharacterTab'
import { ChestRoll, ChestSummary } from './ChestRoll'
import { GameErrorBoundary } from './GameErrorBoundary'
import { QuestsTab } from './QuestsTab'
import { ShopTab } from './ShopTab'
import { HERO_TABS, TAP_GUARD_MS, errorMessage, type HeroTab } from './gameUi'

type Opened = { opened: OpenedChest; item: GearItem | undefined }

export function HeroPage() {
  return (
    <AppShell title="Hero">
      <GameErrorBoundary>
        <HeroContent />
      </GameErrorBoundary>
    </AppShell>
  )
}

function HeroContent() {
  const { user } = useAuth()
  const userId = user?.id
  const [params, setParams] = useSearchParams()
  const tab = (HERO_TABS.find(t => t.id === params.get('tab'))?.id ?? 'character') as HeroTab
  const setTab = (t: HeroTab) => setParams(t === 'character' ? {} : { tab: t }, { replace: true })
  const { data, snapshot, isLoading, isError } = useGame(userId)
  const action = useGameAction(userId)
  const toggle = useToggleQuest(userId)
  const [error, setError] = useState<string | null>(null)
  const [roll, setRoll] = useState<(Opened & { floor: Rarity | null }) | null>(null)
  const [summary, setSummary] = useState<Opened[] | null>(null)
  const [battle, setBattle] = useState<{ fights: ArenaFightLog[]; claim: ArenaClaim; hero: HeroCombat; level: number } | null>(null)
  // "Your training powered up your hero": gains since the arena was last seen on this device.
  const [seen, setSeen] = useState(readHeroSeen)
  const powerUp = useMemo(() => (snapshot ? powerUpSince(seen, snapshot) : null), [seen, snapshot])
  useEffect(() => {
    // First visit: remember the hero as it is now, so the next workout has something to compare to.
    if (snapshot && !seen) markHeroSeen(snapshot)
  }, [snapshot, seen])
  // Level-up celebration: once per new level on this device.
  const [closedAt, setCelebrated] = useState<number | null>(null)
  const celebrated = closedAt ?? (snapshot ? readCelebratedLevel(snapshot.gameStart) : null)
  const level = snapshot?.level.level ?? null
  useEffect(() => {
    if (snapshot && readCelebratedLevel(snapshot.gameStart) === null) markCelebratedLevel(snapshot.gameStart, snapshot.level.level)
  }, [snapshot])
  const levelUp = snapshot && level !== null && celebrated !== null && level > celebrated ? { from: celebrated, to: level } : null
  const closeLevelUp = () => { if (snapshot) { markCelebratedLevel(snapshot.gameStart, snapshot.level.level); setCelebrated(snapshot.level.level) } }
  const dismissPowerUp = () => { if (snapshot) { markHeroSeen(snapshot); setSeen(readHeroSeen()) } }
  // Briefly ignore taps after a dialog closes or an action completes, so a fast double tap cannot
  // land on whatever is now underneath the finger (e.g. the next chest's Roll button).
  const [guard, setGuard] = useState(false)
  useEffect(() => {
    if (!guard) return
    const t = setTimeout(() => setGuard(false), TAP_GUARD_MS)
    return () => clearTimeout(t)
  }, [guard])

  const run = (a: GameAction) => {
    setError(null)
    action.mutate(a, { onSuccess: () => setGuard(true), onError: e => setError(errorMessage(e)) })
  }
  const openChest = (c: ChestGrant) => {
    setError(null)
    action.mutate({ type: 'openChest', chestKey: c.key }, {
      onSuccess: ({ after }) => {
        const opened = after.opened[c.key]
        if (opened) setRoll({ opened, item: after.items.find(i => i.id === opened.itemId), floor: c.floor })
      },
      onError: e => setError(errorMessage(e)),
    })
  }
  const openMany = (max: number) => {
    setError(null)
    action.mutate({ type: 'openMany', max }, {
      onSuccess: ({ before, after }) => {
        const keys = Object.keys(after.opened).filter(k => !(k in before.opened))
        setSummary(keys.map(k => ({ opened: after.opened[k], item: after.items.find(i => i.id === after.opened[k].itemId) })))
      },
      onError: e => setError(errorMessage(e)),
    })
  }
  const fight = (count?: number) => {
    setError(null)
    if (snapshot) markHeroSeen(snapshot)
    setSeen(readHeroSeen())
    action.mutate({ type: 'arenaFight', count }, {
      onSuccess: ({ before, after }) => {
        const claim = after.arena.claims[after.arena.claims.length - 1]
        if (!claim || !userId || !snapshot) return
        // Re-run the same seeded fights from the state before the claim to get the blow-by-blow
        // record for playback; it matches the stored claim exactly.
        const replay = runArena({ userId, arena: before.arena, hero: claim.hero ?? snapshot.arena.hero, energy: claim.fights, at: claim.at })
        setBattle({ fights: replay.log, claim, hero: claim.hero ?? snapshot.arena.hero, level: snapshot.level.level })
      },
      onError: e => setError(errorMessage(e)),
    })
  }
  const busy = action.isPending || toggle.isPending || guard || !!roll || !!summary || !!battle

  return (
    <div className="space-y-4">
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 -mx-1 bg-bg px-1 py-1">
        <div className="flex gap-1 rounded-xl border border-border bg-surface p-1" role="tablist" aria-label="Hero sections">
          {HERO_TABS.map(t => (
            <button key={t.id} id={`hero-tab-${t.id}`} type="button" role="tab" aria-selected={tab === t.id} aria-controls="hero-panel" onClick={() => setTab(t.id)}
              className={cn('min-h-11 flex-1 rounded-lg px-0.5 text-xs sm:text-sm', tab === t.id ? 'bg-accent font-semibold text-accent-fg' : 'text-muted')}>
              {t.label}
              {t.id === 'bag' && snapshot && snapshot.unopenedChests.length > 0 ? <span className="ml-0.5 text-xs">({snapshot.unopenedChests.length})</span> : null}
            </button>
          ))}
        </div>
      </div>

      {error ? <Card role="alert" className="border-danger text-sm text-danger">{error}</Card> : null}
      {data?.gameTablesMissing ? (
        <Card role="status" className="text-sm text-muted">Game saving is not set up on the server yet. Your level and achievements are shown from your history; opening chests, gear, quests, the shop and the arena work once the database update is applied.</Card>
      ) : null}
      {isLoading ? <p className="text-muted">Loading your hero…</p> : null}
      {isError ? <p role="alert" className="text-danger">Could not load game data.</p> : null}

      {snapshot && data && userId ? (
        <div id="hero-panel" role="tabpanel" aria-labelledby={`hero-tab-${tab}`} className="space-y-4">
          {snapshot.gp < 0 || snapshot.rerollTokens < 0 || snapshot.enchantScrolls < 0 ? (
            <Card className="text-sm text-muted">
              Your balance is below zero because training history that earned it was edited or deleted after it was spent. New rewards pay it back first.
            </Card>
          ) : null}
          {tab === 'character' ? <CharacterTab snapshot={snapshot} busy={busy || !!data.gameTablesMissing} onGoToBag={() => setTab('bag')} onNewGame={() => run({ type: 'startNewGame' })} /> : null}
          {tab === 'quests' ? (
            <QuestsTab snapshot={snapshot} questTargets={questTargetsFor(data.state.questTargetLog, todayLocal())} busy={busy || !!data.gameTablesMissing}
              onToggle={(key, done) => { setError(null); toggle.mutate({ key, done }, { onError: e => setError(errorMessage(e)) }) }}
              onSaveTargets={t => run({ type: 'setQuestTargets', pushups: t.pushups, pullups: t.pullups, weeklySessions: t.weeklySessions, steps: t.steps })}
              onWager={stake => run({ type: 'placeWager', stake })} />
          ) : null}
          {tab === 'arena' ? (
            <ArenaTab snapshot={snapshot} lastClaim={data.state.arena.claims[data.state.arena.claims.length - 1]} progress={data.state.arena.progress} busy={busy || !!data.gameTablesMissing}
              powerUp={powerUp} onDismissPowerUp={dismissPowerUp} onFight={fight} />
          ) : null}
          {tab === 'achievements' ? <AchievementsTab snapshot={snapshot} /> : null}
          {tab === 'bag' ? <BagTab snapshot={snapshot} busy={busy} run={run} onOpenChest={openChest} onOpenMany={openMany} /> : null}
          {tab === 'shop' ? <ShopTab snapshot={snapshot} state={data.state} userId={userId} today={todayLocal()} now={new Date().toISOString()} busy={busy} run={run} /> : null}
        </div>
      ) : null}
      {roll ? <ChestRoll opened={roll.opened} item={roll.item} floor={roll.floor} onClose={() => { setRoll(null); setGuard(true) }} /> : null}
      {levelUp && !battle && !roll && !summary ? <LevelUp from={levelUp.from} to={levelUp.to} chests={snapshot?.unopenedChests.length ?? 0} onClose={() => { closeLevelUp(); setGuard(true) }} /> : null}
      {battle ? <BattleView fights={battle.fights} claim={battle.claim} hero={battle.hero} level={battle.level} onClose={() => { setBattle(null); setGuard(true) }} /> : null}
      {summary ? <ChestSummary results={summary} onClose={() => { setSummary(null); setGuard(true) }} /> : null}
    </div>
  )
}

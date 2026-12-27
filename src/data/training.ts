import { useMemo } from 'react'
import { bodyWeightSeries, exerciseProgress, gradeMilestones, parseVGrade, recordsBySession, weeklySetsByGroup } from '../domain'
import type { ClimbRow, ExerciseProgress, GradeMilestone, GroupVolume, SessionRecord, WeightPoint } from '../domain'
import { useToday } from '../lib/useToday'
import { useGameData, type GameData } from './game'
import { buildCardioRecords, type CardioRecord } from './cardioRecords'

/** Progress derived from the whole training history. One source for the Progress screens, the record
 *  badges in History and the bests shown after a save, so they can never disagree. */
export interface Training {
  today: string
  exercises: ExerciseProgress[]
  /** Exercise records set in each session, by session id. */
  records: Map<string, SessionRecord[]>
  /** Sessions with the first send of a new hardest grade. */
  gradeRecords: Map<string, number>
  weeklySets: GroupVolume[]
  bodyWeights: WeightPoint[]
  climbs: ClimbRow[]
  grades: GradeMilestone[]
  cardio: CardioRecord[]
}

export function buildTraining(data: Pick<GameData, 'sessions' | 'sets' | 'climbs' | 'cardio' | 'checkins' | 'seededPrs'>, today: string): Training {
  const exercises = exerciseProgress(data, today)
  const sessions = new Map(data.sessions.map(s => [s.id, s]))
  const climbs = data.climbs.flatMap(c => {
    const s = sessions.get(c.sessionId)
    return s ? [{ sessionId: c.sessionId, at: s.at, date: s.date, grade: c.grade, count: c.count, attempts: c.attempts, repeatCount: c.repeatCount, repeatAttempts: c.repeatAttempts }] : []
  }).sort((a, b) => (a.date === b.date ? (a.at < b.at ? -1 : a.at > b.at ? 1 : 0) : a.date < b.date ? -1 : 1))

  const gradeRecords = new Map<string, number>()
  const seededGrades = data.seededPrs.filter(p => p.kind === 'max_v_grade' && p.date <= today)
  let hardest = -1
  let first: string | null = null
  for (const c of climbs) {
    const g = parseVGrade(c.grade)
    if (g == null || c.count <= 0 || c.date > today) continue
    first ??= c.sessionId
    for (const p of seededGrades) if (p.date <= c.date) hardest = Math.max(hardest, p.value)
    // The first session logged is a baseline, not a run of records.
    if (g > hardest) { if (c.sessionId !== first) gradeRecords.set(c.sessionId, g); hardest = g }
  }

  // A grade record kept before the log gives the grade an earlier first date.
  const grades = gradeMilestones(climbs, today)
  for (const p of seededGrades) {
    const g = grades.find(x => x.grade === p.value)
    if (!g) grades.push({ grade: p.value, firstSent: p.date, sends: 0 })
    else if (p.date < g.firstSent) g.firstSent = p.date
  }
  grades.sort((a, b) => b.grade - a.grade)

  return {
    today, exercises, climbs, gradeRecords,
    records: recordsBySession(exercises),
    weeklySets: weeklySetsByGroup(data, today),
    bodyWeights: bodyWeightSeries(data, today),
    grades,
    cardio: buildCardioRecords(data.cardio.filter(c => sessions.has(c.sessionId))),
  }
}

export function useTraining(userId: string | undefined) {
  const { data, isLoading, isError, refetch } = useGameData(userId)
  const today = useToday()
  const training = useMemo(() => (data ? buildTraining(data, today) : null), [data, today])
  return { training, isLoading, isError, refetch }
}

import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props { children: ReactNode; compact?: boolean }
interface State { error: Error | null }

/** Contains any game error so it can never blank the Home screen or the app shell. */
export class GameErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State { return { error } }

  componentDidCatch(error: Error, info: ErrorInfo) { console.error('Game error', error, info.componentStack) }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className="rounded-2xl border border-border bg-surface p-4 text-sm text-muted">
        {this.props.compact ? 'The game card could not load. Your training data is safe.' : 'The game could not load. Your training data is safe; try again later.'}
      </div>
    )
  }
}

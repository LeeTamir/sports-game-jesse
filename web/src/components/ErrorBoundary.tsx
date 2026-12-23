import { Component, type ReactNode } from 'react'
import { Button } from './ui'

/** Keeps a crash in one game from blanking the whole site. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="panel mx-auto max-w-md space-y-3 p-6 text-center" role="alert">
        <p className="display-italic text-4xl">Flag on the play</p>
        <p className="text-dim">Something went wrong. Reloading usually fixes it.</p>
        <pre className="overflow-auto rounded-lg bg-surface-2 p-2 text-left text-xs text-dim">{this.state.error.message}</pre>
        <Button onClick={() => location.reload()}>Reload</Button>
      </div>
    )
  }
}

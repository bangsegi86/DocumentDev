import { Component, type ReactNode } from 'react'
import { useDocumentStore } from '../state/documentStore'
import { ko } from '../i18n/ko'
import { en } from '../i18n/en'

/** Last resort for an unexpected UI error: say so and offer a restart of the
 *  editor (unsaved work comes back through the recovery snapshots). */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(error: Error): void {
    window.api.logError(error.stack ?? error.message)
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children
    const t = useDocumentStore.getState().lang === 'ko' ? ko : en
    return (
      <div className="crash">
        <h1>{t.crashTitle}</h1>
        <p>{t.crashMessage}</p>
        <button type="button" className="modal-btn modal-btn-primary" onClick={() => window.location.reload()}>
          {t.crashReload}
        </button>
      </div>
    )
  }
}

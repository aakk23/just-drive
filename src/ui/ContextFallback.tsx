import { useGameStore } from '../state/gameStore.ts';

export function ContextFallback() {
  const rendererStatus = useGameStore((s) => s.rendererStatus);
  const statusMessage = useGameStore((s) => s.statusMessage);
  const contextRecoveryTimedOut = useGameStore((s) => s.contextRecoveryTimedOut);
  const toggleDiagnostics = useGameStore((s) => s.toggleDiagnostics);
  const diagnosticsOpen = useGameStore((s) => s.diagnosticsOpen);

  const visible =
    rendererStatus === 'unavailable' ||
    rendererStatus === 'error' ||
    rendererStatus === 'context_lost';

  if (!visible) {
    return null;
  }

  let title = 'Graphics Unavailable';
  let body = statusMessage ?? 'WebGL2 could not be initialized in this browser.';
  let reloadLabel = 'Reload Page';

  if (rendererStatus === 'context_lost') {
    title = contextRecoveryTimedOut ? 'Graphics Context Did Not Restore' : 'Graphics Context Interrupted';
    body = contextRecoveryTimedOut
      ? 'The browser has not restored the WebGL2 context yet. Reloading the page usually resolves this cleanly.'
      : statusMessage ?? 'Attempting to restore the WebGL2 graphics context automatically…';
    reloadLabel = 'Reload Now';
  }

  return (
    <div className="fallback-backdrop" role="alertdialog" aria-modal="true" data-testid="context-fallback">
      <div className="fallback-card">
        <h2>{title}</h2>
        <p>{body}</p>
        {rendererStatus === 'unavailable' && (
          <p>
            Please ensure hardware acceleration and WebGL2 are enabled, or try a modern desktop or
            mobile browser.
          </p>
        )}
        <div className="fallback-actions">
          <button
            type="button"
            className="btn-primary"
            onClick={() => window.location.reload()}
          >
            {reloadLabel}
          </button>
          <button
            type="button"
            className="btn-secondary"
            data-testid="fallback-diag-toggle"
            onClick={toggleDiagnostics}
          >
            {diagnosticsOpen ? 'Hide Diagnostics' : 'Show Diagnostics'}
          </button>
        </div>
      </div>
    </div>
  );
}

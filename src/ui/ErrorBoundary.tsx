import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[Locus ErrorBoundary]', error, info.componentStack);
  }

  private handleCopyDetails = () => {
    const err = this.state.error;
    if (!err) return;
    const text = `${err.name}: ${err.message}\n${err.stack ?? ''}`.trim();
    void navigator.clipboard?.writeText(text);
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-paper-bg p-6 text-paper-ink">
        <div className="flex w-full max-w-md flex-col gap-3 rounded-2xl border border-ui-border-soft bg-paper-panel p-5 ui-surface-shadow">
          <div className="text-[14px] font-semibold">Произошла ошибка интерфейса</div>
          <p className="text-[12px] text-paper-muted">
            Редактор перехватил сбой, чтобы не потерять открытый проект. Попробуйте перезагрузить окно.
          </p>
          <pre className="max-h-36 overflow-auto rounded-lg border border-paper-border bg-paper-bg p-2.5 text-[11px] text-paper-ink/90 whitespace-pre-wrap break-words">
            {error.message || String(error)}
          </pre>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleCopyDetails}
              className="h-8 rounded-lg border border-paper-border bg-paper-panel px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
            >
              Скопировать детали
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-8 rounded-lg ui-cta px-3.5 text-[12px] font-medium hover:opacity-90"
            >
              Перезагрузить
            </button>
          </div>
        </div>
      </div>
    );
  }
}

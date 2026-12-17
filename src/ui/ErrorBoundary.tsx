import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: unknown;
  hasError: boolean;
}

function safeString(value: unknown): string {
  try {
    if (typeof value === 'string') return value;
    if (typeof value === 'object' && value !== null) {
      return JSON.stringify(value) ?? String(value);
    }
    return String(value);
  } catch {
    return 'Неизвестная ошибка';
  }
}

function describeError(error: unknown): { name: string; message: string; stack: string } {
  if (error instanceof Error) {
    return {
      name: error.name || 'Error',
      message: error.message || safeString(error),
      stack: error.stack ?? '',
    };
  }
  if (error && typeof error === 'object') {
    const record = error as { name?: unknown; message?: unknown; stack?: unknown };
    const name = typeof record.name === 'string' && record.name ? record.name : 'Error';
    const message =
      typeof record.message === 'string' && record.message
        ? record.message
        : safeString(error);
    const stack = typeof record.stack === 'string' ? record.stack : '';
    return { name, message, stack };
  }
  return { name: 'Error', message: safeString(error), stack: '' };
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, hasError: false };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error, hasError: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('[Locus ErrorBoundary]', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ error: null, hasError: false });
  };

  private handleCopyDetails = () => {
    if (!this.state.hasError) return;
    const info = describeError(this.state.error);
    const text = `${info.name}: ${info.message}\n${info.stack}`.trim();
    void navigator.clipboard?.writeText(text).catch(() => {});
  };

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    const info = describeError(this.state.error);

    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-paper-bg p-6 text-paper-ink">
        <div className="flex w-full max-w-md flex-col gap-3 rounded-2xl border border-ui-border-soft bg-paper-panel p-5 ui-surface-shadow">
          <div className="text-[14px] font-semibold">Произошла ошибка интерфейса</div>
          <p className="text-[12px] text-paper-muted">
            Редактор перехватил сбой, чтобы не потерять открытый проект. Попробуйте вернуться к холсту или перезагрузить окно.
          </p>
          <pre className="max-h-36 overflow-auto rounded-lg border border-paper-border bg-paper-bg p-2.5 text-[11px] text-paper-ink/90 whitespace-pre-wrap break-words">
            {info.message}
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
              onClick={this.handleReset}
              className="h-8 rounded-lg border border-paper-border bg-paper-panel px-3 text-[12px] text-paper-ink hover:bg-paper-hover"
            >
              Вернуться к холсту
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

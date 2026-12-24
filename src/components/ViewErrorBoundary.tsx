import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface Props {
  viewKey: string;
  onResetToChat: () => void;
  children: ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ViewErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected error rendering this studio view.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ZYVEN ViewErrorBoundary]', error, info.componentStack);
  }

  componentDidUpdate(prevProps: Props) {
    if (prevProps.viewKey !== this.props.viewKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-lg mx-auto my-12 bg-[#272522] border border-[#C96B6B]/35 rounded-2xl p-6 space-y-4 animate-pop-in">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#C96B6B]/15 text-[#E08A8A] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#F2EEE6]">This screen hit an error</h2>
              <p className="text-xs text-[#ABA396] mt-0.5">{this.state.errorMessage}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="min-h-[38px] px-4 rounded-xl bg-[#D97757] hover:bg-[#C46345] active:scale-[0.98] text-[#1F1E1C] text-xs font-semibold flex items-center gap-1.5 transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Screen</span>
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                this.props.onResetToChat();
              }}
              className="min-h-[38px] px-4 rounded-xl bg-[#1F1E1C] hover:bg-[#2E2C28] border border-[#F2EEE6]/[0.1] active:scale-[0.98] text-[#F2EEE6] text-xs font-medium transition"
            >
              Back to Chat Studio
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

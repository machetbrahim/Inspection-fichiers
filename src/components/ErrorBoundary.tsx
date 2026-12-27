import React from 'react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('Studio ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage);
        if (parsed.error) friendly = `${parsed.error} (Operation: ${parsed.operationType} on ${parsed.path})`;
      } catch {
        // plain string error
      }
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F8F7F4] p-8">
          <div className="max-w-lg w-full bg-white border border-[#E3E0D7] rounded-lg p-8">
            <p className="text-xs font-medium text-[#C87A14] mb-2">Workspace Recovery</p>
            <h2 className="text-2xl font-semibold text-[#0F2B4C] mb-3">Unable to complete the action</h2>
            <p className="text-sm text-[#5C6675] mb-6 leading-relaxed">{friendly}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium bg-[#0F2B4C] text-white rounded-md hover:bg-[#173B66] transition-colors"
            >
              Reload Studio
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

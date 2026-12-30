import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ModuleErrorBoundaryProps {
  moduleName: string;
  children: React.ReactNode;
  fallbackCompact?: boolean;
}

interface ModuleErrorBoundaryState {
  hasError: boolean;
}

export class ModuleErrorBoundary extends React.Component<
  ModuleErrorBoundaryProps,
  ModuleErrorBoundaryState
> {
  constructor(props: ModuleErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ModuleErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error): void {
    console.error(`[SARA Fault Isolation] Falha no módulo "${this.props.moduleName}":`, error);
  }

  private handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallbackCompact) {
        return (
          <div className="flex flex-col items-center justify-center gap-2 p-4 rounded-2xl bg-[#040B1A] border border-cyan-500/30 text-center text-xs text-slate-300">
            <AlertTriangle className="w-5 h-5 text-amber-400" />
            <span>Módulo visual temporariamente indisponível.</span>
            <button
              type="button"
              onClick={this.handleRetry}
              className="px-3 py-1.5 rounded-xl bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Recarregar
            </button>
          </div>
        );
      }
      return (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 p-6 bg-[#040916] text-center">
          <AlertTriangle className="w-7 h-7 text-amber-400" />
          <div className="text-sm font-bold text-white">
            Não foi possível abrir {this.props.moduleName}
          </div>
          <p className="text-xs text-slate-400 max-w-xs">
            A voz, o microfone e o chat da SARA continuam a funcionar normalmente.
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="px-4 py-2 rounded-xl bg-cyan-500/20 border border-cyan-400/50 text-cyan-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Tentar novamente
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

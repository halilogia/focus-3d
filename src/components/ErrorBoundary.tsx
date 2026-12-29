import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  }

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Beklenmeyen bir hata oluştu.',
    }
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Focus 3D UI error boundary caught:', error, info)
  }

  private readonly handleReload = (): void => {
    window.location.reload()
  }

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <main className="error-fallback" role="alert">
        <div className="error-fallback-card">
          <h1 className="error-fallback-title">Focus 3D başlatılamadı</h1>
          <p className="error-fallback-desc">
            Tarayıcınız WebGL 2.0 desteğini devre dışı bırakmış olabilir veya beklenmeyen bir
            çalışma zamanı hatası oluştu.
          </p>
          {this.state.message && <p className="error-fallback-detail">{this.state.message}</p>}
          <button type="button" className="dock-primary-btn" onClick={this.handleReload}>
            Yeniden Yükle
          </button>
        </div>
      </main>
    )
  }
}

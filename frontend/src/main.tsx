import React from 'react'
import { MaterialIcon } from './components/icons/MaterialIcon';
import {createRoot} from 'react-dom/client'
import { initKodaTheme } from '../../../core/ui/theme'
import '../../../core/ui/themes.css'
import './style.css'
import App from './App'
import { initTheme } from './utils/theme'
import { I18nProvider } from './utils/i18n'
import { initSentry, Sentry } from './utils/sentry'

// Initialize Sentry crash reporting and theme
initSentry();
initTheme();
initKodaTheme();

const container = document.getElementById('root')

const root = createRoot(container!)

root.render(
    <React.StrictMode>
        <Sentry.ErrorBoundary
            fallback={({ error, resetError }) => (
                <div className="min-h-screen bg-background text-on-background flex flex-col items-center justify-center p-6 text-center">
                    <div className="size-16 rounded-2xl bg-error/10 border border-error/20 flex items-center justify-center text-error mb-4">
                        <MaterialIcon name="warning" className="text-icon-2xl" />
                    </div>
                    <h1 className="text-base font-bold text-on-surface mb-2">Something went wrong</h1>
                    <p className="text-xs text-on-surface-variant max-w-md mb-4 font-mono break-words bg-surface-container p-3 rounded-lg border border-outline-variant">
                        {String((error as any)?.message || error || 'An unexpected error occurred.')}
                    </p>
                    <button
                        type="button"
                        onClick={() => {
                            resetError();
                            window.location.reload();
                        }}
                        className="px-4 py-2 bg-primary hover:bg-primary-fixed text-on-primary text-xs font-semibold rounded-xl cursor-pointer transition-colors"
                    >
                        Reload Application
                    </button>
                </div>
            )}
        >
            <I18nProvider>
                <App/>
            </I18nProvider>
        </Sentry.ErrorBoundary>
    </React.StrictMode>
)


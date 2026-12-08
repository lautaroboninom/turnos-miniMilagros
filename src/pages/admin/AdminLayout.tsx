import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { ExternalLink, LogOut } from 'lucide-react';
import { Button, buttonClasses, Notice } from '../../components/ui';
import type { SettingsAutosave } from '../../hooks/useSettingsAutosave';
import { cn } from '../../lib/utils';
import { ADMIN_TABS, type AdminTabId } from './constants';
import { AutosaveIndicator } from './shared';

type AdminLayoutProps = {
  tab: AdminTabId;
  onTabChange: (tab: AdminTabId) => void;
  autosave: SettingsAutosave;
  dataError: string;
  onLogout: () => void;
  loggingOut: boolean;
  children: ReactNode;
};

const PANEL_ID = 'panel-admin';
const tabId = (id: AdminTabId) => `pestana-${id}`;

export default function AdminLayout({
  tab,
  onTabChange,
  autosave,
  dataError,
  onLogout,
  loggingOut,
  children,
}: AdminLayoutProps) {
  const tabRefs = useRef<Partial<Record<AdminTabId, HTMLButtonElement | null>>>({});
  const activeTab = ADMIN_TABS.find((entry) => entry.id === tab) ?? ADMIN_TABS[0];
  const showAutosave = tab === 'compartir'
    || tab === 'ajustes'
    || ['pending', 'saving', 'invalid', 'error'].includes(autosave.status);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const lastIndex = ADMIN_TABS.length - 1;
    const nextIndex = event.key === 'ArrowRight'
      ? (index === lastIndex ? 0 : index + 1)
      : event.key === 'ArrowLeft'
        ? (index === 0 ? lastIndex : index - 1)
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? lastIndex
            : null;

    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = ADMIN_TABS[nextIndex].id;
    onTabChange(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  return (
    <div className="min-h-dvh bg-background">
      <a
        href={`#${PANEL_ID}`}
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-white focus:px-4 focus:py-2 focus:shadow-raised"
      >
        Ir al contenido
      </a>

      <header className="sticky top-0 z-30 border-b border-outline-variant bg-white/95 backdrop-blur supports-[backdrop-filter]:bg-white/85">
        <div className="mx-auto flex max-w-4xl items-center gap-2 px-4 py-2 sm:gap-3">
          <div className="min-w-0 flex-1 py-1">
            <p className="truncate font-serif text-lg leading-tight text-primary">MiniMilagros</p>
            <p className="truncate text-xs text-on-surface-variant">Panel de gestión</p>
          </div>

          <AutosaveIndicator autosave={autosave} visible={showAutosave} className="shrink-0" />

          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            title="Ver sitio (se abre en otra pestaña)"
            className={buttonClasses({ variant: 'ghost', className: 'max-sm:w-11 max-sm:px-0' })}
          >
            <ExternalLink aria-hidden="true" />
            <span className="max-sm:sr-only">Ver sitio</span>
          </a>
          <Button
            variant="ghost"
            onClick={onLogout}
            loading={loggingOut}
            icon={<LogOut aria-hidden="true" />}
            title="Salir"
            className="max-sm:w-11 max-sm:px-0"
          >
            <span className="max-sm:sr-only">Salir</span>
          </Button>
        </div>

        <div className="mx-auto hidden max-w-4xl px-4 md:block">
          <div role="tablist" aria-label="Secciones del panel" className="-mb-px flex gap-1">
            {ADMIN_TABS.map((entry, index) => {
              const selected = entry.id === tab;
              const Icon = entry.icon;

              return (
                <button
                  key={entry.id}
                  ref={(element) => { tabRefs.current[entry.id] = element; }}
                  id={tabId(entry.id)}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={PANEL_ID}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => onTabChange(entry.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={cn(
                    'inline-flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm font-medium transition-colors [&_svg]:size-4',
                    selected
                      ? 'border-primary text-primary'
                      : 'border-transparent text-on-surface-variant hover:border-outline hover:text-on-surface',
                  )}
                >
                  <Icon aria-hidden="true" />
                  {entry.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main
        id={PANEL_ID}
        role="tabpanel"
        aria-labelledby={tabId(activeTab.id)}
        tabIndex={-1}
        className="mx-auto max-w-4xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-6 focus:outline-none md:pb-12 md:pt-8"
      >
        {dataError && <Notice tone="error" className="mb-5">{dataError}</Notice>}
        {children}
      </main>

      <nav
        aria-label="Secciones del panel"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-outline-variant bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      >
        <ul className="grid grid-cols-5">
          {ADMIN_TABS.map((entry) => {
            const selected = entry.id === tab;
            const Icon = entry.icon;

            return (
              <li key={entry.id}>
                <button
                  type="button"
                  aria-current={selected ? 'page' : undefined}
                  onClick={() => onTabChange(entry.id)}
                  className={cn(
                    'flex min-h-16 w-full flex-col items-center justify-center gap-1 px-1 text-[11px] font-medium transition-colors',
                    selected ? 'text-primary' : 'text-on-surface-variant',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex h-7 w-12 items-center justify-center rounded-full transition-colors [&_svg]:size-5',
                      selected && 'bg-primary-container',
                    )}
                  >
                    <Icon />
                  </span>
                  {entry.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

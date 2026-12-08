import { useEffect } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { House, MessageCircle, Sparkles, type LucideIcon } from 'lucide-react';
import { buttonClasses } from './ui';
import { useStudioSettings } from '../context/StudioSettingsContext';
import { getContactWhatsAppPhone } from '../lib/studioSettings';
import { cn } from '../lib/utils';
import { buildWhatsAppWebUrl } from '../lib/whatsapp';

const CONSULTATION_MESSAGE = '¡Hola, MiniMilagros! 💖 Quería hacerte una consulta.';

/** Al navegar: va al ancla (#servicios) si la hay, o arriba de todo. */
function useScrollOnNavigation() {
  const { pathname, hash, key } = useLocation();

  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, left: 0 });
      return undefined;
    }

    const frame = window.requestAnimationFrame(() => {
      document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [pathname, hash, key]);
}

const bottomNavItemClasses = (active: boolean) => cn(
  'flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium no-underline transition-colors',
  active ? 'text-primary' : 'text-on-surface-variant hover:text-on-surface',
);

function BottomNavIcon({ icon: Icon, active }: { icon: LucideIcon; active: boolean }) {
  return (
    <span className={cn('flex h-7 w-12 items-center justify-center rounded-full transition-colors', active && 'bg-primary-container')}>
      <Icon className="size-5" aria-hidden="true" />
    </span>
  );
}

export default function PublicLayout() {
  const location = useLocation();
  const { settings } = useStudioSettings();
  const whatsappUrl = buildWhatsAppWebUrl(getContactWhatsAppPhone(settings), CONSULTATION_MESSAGE);
  const onHome = location.pathname === '/';
  const servicesActive = onHome && location.hash === '#servicios';
  const homeActive = onHome && !servicesActive;

  useScrollOnNavigation();

  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-x-clip bg-background text-on-surface">
      <a
        href="#contenido"
        className="sr-only z-[70] rounded-control bg-white px-4 py-2 text-sm font-medium text-primary shadow-raised focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Ir al contenido
      </a>

      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <img
          src="/mini-milagros-watermark.webp"
          alt=""
          className="absolute left-1/2 top-1/2 w-[min(92vw,620px)] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-[0.16] md:w-[720px]"
        />
      </div>

      <header className="mx-auto w-full max-w-5xl px-5 pb-4 pt-8 md:flex md:items-center md:justify-between md:pt-6">
        <Link to="/" className="block text-center no-underline md:text-left">
          <span className="block font-serif text-[28px] italic leading-tight text-primary">MiniMilagros</span>
          <span className="block text-[11px] font-bold uppercase tracking-[0.2em] text-primary/80">Estudio de estética</span>
        </Link>

        <nav aria-label="Principal" className="hidden items-center gap-2 md:flex">
          <Link to="/#servicios" className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
            <Sparkles aria-hidden="true" />
            Servicios
          </Link>
          <a href={whatsappUrl} target="_blank" rel="noreferrer" className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
            <MessageCircle aria-hidden="true" />
            Consultas
          </a>
        </nav>
      </header>

      <main id="contenido" className="mx-auto w-full max-w-[520px] flex-1 px-5 pb-10 pt-2">
        <Outlet />
      </main>

      <footer className="mx-auto w-full max-w-[520px] px-5 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4 text-center text-xs text-on-surface-variant md:pb-10">
        <p>MiniMilagros · Estudio de estética</p>
        <Link to="/admin" className="mt-2 inline-block py-1 text-on-surface-variant underline-offset-2 hover:underline">
          Acceso administración
        </Link>
      </footer>

      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-outline-variant bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        <div className="mx-auto flex max-w-md items-stretch px-2">
          <Link to="/" aria-current={homeActive ? 'page' : undefined} className={bottomNavItemClasses(homeActive)}>
            <BottomNavIcon icon={House} active={homeActive} />
            Inicio
          </Link>
          <Link to="/#servicios" aria-current={servicesActive ? 'page' : undefined} className={bottomNavItemClasses(servicesActive)}>
            <BottomNavIcon icon={Sparkles} active={servicesActive} />
            Servicios
          </Link>
          <a href={whatsappUrl} target="_blank" rel="noreferrer" className={bottomNavItemClasses(false)}>
            <BottomNavIcon icon={MessageCircle} active={false} />
            Consultas
          </a>
        </div>
      </nav>
    </div>
  );
}

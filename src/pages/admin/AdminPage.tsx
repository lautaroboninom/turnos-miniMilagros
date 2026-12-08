import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { User } from 'firebase/auth';
import { LoaderCircle, ShieldAlert } from 'lucide-react';
import { Button, Card, useConfirm, useToast } from '../../components/ui';
import { auth, completeGoogleRedirectLogin, hasPendingGoogleRedirectLogin, logout } from '../../firebaseAdmin';
import { useAdminData } from '../../hooks/useAdminData';
import { useSettingsAutosave } from '../../hooks/useSettingsAutosave';
import { isAdminUser } from '../../lib/adminAuth';
import AdminLayout from './AdminLayout';
import AdminLogin from './AdminLogin';
import AppointmentsTab from './AppointmentsTab';
import { getAuthErrorMessage } from './authErrors';
import { parseAdminTab, type AdminTabId } from './constants';
import EmployeesTab from './EmployeesTab';
import ServicesTab from './ServicesTab';
import SettingsTab from './SettingsTab';
import ShareTab from './ShareTab';

function CenteredScreen({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10">
      {children}
    </div>
  );
}

function RestrictedScreen({ email }: { email: string | null }) {
  const toast = useToast();
  const [leaving, setLeaving] = useState(false);

  const handleLogout = async () => {
    try {
      setLeaving(true);
      await logout();
    } catch {
      toast.error('No se pudo cerrar la sesión. Intentá de nuevo.');
      setLeaving(false);
    }
  };

  return (
    <CenteredScreen>
      <Card className="w-full max-w-md text-center">
        <ShieldAlert aria-hidden="true" className="mx-auto mb-3 size-10 text-error" />
        <h1 className="font-serif text-2xl text-primary">Acceso restringido</h1>
        <p className="mt-2 text-sm text-on-surface-variant">
          La cuenta <span className="font-medium text-on-surface">{email || 'actual'}</span> no tiene permisos para entrar al panel de gestión.
        </p>
        <p className="mt-1 text-sm text-on-surface-variant">Salí e ingresá con la cuenta del estudio.</p>
        <Button className="mt-6" loading={leaving} onClick={() => void handleLogout()}>
          Salir
        </Button>
      </Card>
    </CenteredScreen>
  );
}

function AdminWorkspace() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = parseAdminTab(searchParams.get('tab'));
  const data = useAdminData(true);
  const autosave = useSettingsAutosave(true);
  const { flush, isDirty } = autosave;
  const confirm = useConfirm();
  const toast = useToast();
  const [loggingOut, setLoggingOut] = useState(false);

  // La pestaña vive en la URL: recargar o volver atrás no la pierde.
  const changeTab = (nextTab: AdminTabId) => {
    if (nextTab === tab) return;
    setSearchParams(nextTab === 'turnos' ? {} : { tab: nextTab });
    void flush();
  };

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [tab]);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);

    try {
      // Primero se intenta guardar lo pendiente de Ajustes y Compartir.
      await flush();
      if (isDirty()) {
        const leave = await confirm({
          title: 'Hay cambios sin guardar',
          description: 'Algunos cambios de Ajustes o Compartir todavía no se guardaron. Si salís ahora, se pierden.',
          confirmLabel: 'Salir igual',
          cancelLabel: 'Quedarme',
          tone: 'danger',
        });
        if (!leave) return;
      }

      await logout();
    } catch {
      toast.error('No se pudo cerrar la sesión. Intentá de nuevo.');
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <AdminLayout
      tab={tab}
      onTabChange={changeTab}
      autosave={autosave}
      dataError={data.dataError}
      onLogout={() => void handleLogout()}
      loggingOut={loggingOut}
    >
      {tab === 'turnos' && <AppointmentsTab data={data} settings={autosave.draft} />}
      {tab === 'compartir' && <ShareTab data={data} autosave={autosave} onEditHours={() => changeTab('ajustes')} />}
      {tab === 'servicios' && <ServicesTab data={data} settings={autosave.draft} />}
      {tab === 'empleadas' && <EmployeesTab data={data} />}
      {tab === 'ajustes' && <SettingsTab autosave={autosave} />}
    </AdminLayout>
  );
}

export default function AdminPage() {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  const [authReady, setAuthReady] = useState(() => auth.currentUser !== null);
  const [redirectPending, setRedirectPending] = useState(hasPendingGoogleRedirectLogin);
  const [redirectError, setRedirectError] = useState('');
  const isAdmin = isAdminUser(user);

  useEffect(() => auth.onAuthStateChanged((currentUser) => {
    setUser(currentUser);
    setAuthReady(true);
  }), []);

  // Vuelta de un ingreso con Google por redirección (celulares y navegadores sin ventanas emergentes).
  useEffect(() => {
    if (!hasPendingGoogleRedirectLogin()) {
      setRedirectPending(false);
      return undefined;
    }

    let cancelled = false;
    setRedirectPending(true);

    completeGoogleRedirectLogin()
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Google redirect login error', error);
        setRedirectError(getAuthErrorMessage(error));
      })
      .finally(() => {
        if (!cancelled) setRedirectPending(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (isAdmin) setRedirectError('');
  }, [isAdmin]);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Panel de gestión · MiniMilagros';
    return () => {
      document.title = previousTitle;
    };
  }, []);

  if (!authReady) {
    return (
      <CenteredScreen>
        <LoaderCircle aria-hidden="true" className="size-8 animate-spin text-primary" />
        <p role="status" className="mt-3 text-sm text-on-surface-variant">Cargando el panel…</p>
      </CenteredScreen>
    );
  }

  if (user && !isAdmin) return <RestrictedScreen email={user.email} />;

  if (!user) {
    return (
      <AdminLogin
        redirectPending={redirectPending}
        redirectError={redirectError}
        onClearRedirectError={() => setRedirectError('')}
      />
    );
  }

  return <AdminWorkspace />;
}

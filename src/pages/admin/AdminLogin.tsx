import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Field, Input, Notice } from '../../components/ui';
import { loginWithEmail, loginWithGoogle } from '../../firebaseAdmin';
import { getAuthErrorMessage } from './authErrors';

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z" />
    </svg>
  );
}

type AdminLoginProps = {
  /** Se está completando un ingreso con Google por redirección. */
  redirectPending: boolean;
  redirectError: string;
  onClearRedirectError: () => void;
};

export default function AdminLogin({ redirectPending, redirectError, onClearRedirectError }: AdminLoginProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState<'email' | 'google' | null>(null);

  const busy = loading !== null || redirectPending;
  const shownError = error || redirectError;

  const clearErrors = () => {
    setError('');
    if (redirectError) onClearRedirectError();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password || busy) return;

    try {
      setLoading('email');
      clearErrors();
      await loginWithEmail(normalizedEmail, password);
      setPassword('');
    } catch (loginError) {
      console.error('Login error', loginError);
      setError(getAuthErrorMessage(loginError));
    } finally {
      setLoading(null);
    }
  };

  const handleGoogleLogin = async () => {
    if (busy) return;

    try {
      setLoading('google');
      clearErrors();
      await loginWithGoogle();
    } catch (loginError) {
      console.error('Google login error', loginError);
      const message = getAuthErrorMessage(loginError);
      if (message) setError(message);
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10">
      <Card className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <p className="font-serif text-base text-on-surface-variant">MiniMilagros</p>
          <h1 className="font-serif text-2xl text-primary">Panel de gestión</h1>
          <p className="mt-1 text-sm text-on-surface-variant">Ingresá con la cuenta del estudio.</p>
        </div>

        {shownError && <Notice tone="error" className="mb-4">{shownError}</Notice>}

        <Button
          variant="secondary"
          size="lg"
          block
          icon={<GoogleIcon />}
          loading={loading === 'google' || redirectPending}
          disabled={busy}
          onClick={() => void handleGoogleLogin()}
        >
          {redirectPending ? 'Completando el ingreso…' : 'Ingresar con Google'}
        </Button>

        <div className="my-5 flex items-center gap-3 text-xs text-on-surface-variant">
          <span aria-hidden="true" className="h-px flex-1 bg-outline-variant" />
          o con email
          <span aria-hidden="true" className="h-px flex-1 bg-outline-variant" />
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
          <Field label="Email">
            <Input
              type="email"
              inputMode="email"
              autoComplete="username"
              value={email}
              onChange={(event) => { setEmail(event.target.value); clearErrors(); }}
              required
            />
          </Field>
          <Field label="Contraseña">
            <Input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => { setPassword(event.target.value); clearErrors(); }}
              required
            />
          </Field>
          <Button type="submit" size="lg" block loading={loading === 'email'} disabled={busy}>
            Ingresar
          </Button>
        </form>
      </Card>

      <Link to="/" className="mt-6 text-sm text-on-surface-variant underline underline-offset-4">
        Volver al sitio
      </Link>
    </div>
  );
}

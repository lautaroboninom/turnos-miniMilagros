import firebaseConfig from '../../../firebase-applet-config.json';
import { ADMIN_ACCESS_ERROR_CODE, ADMIN_ACCESS_ERROR_MESSAGE } from '../../lib/adminAuth';

const getAuthErrorCode = (error: unknown) => {
  const source = error as { code?: unknown; message?: unknown } | null;
  if (typeof source?.code === 'string') return source.code;

  const message = typeof source?.message === 'string' ? source.message : '';
  return message.match(/auth\/[a-z-]+/i)?.[0]?.toLowerCase() || '';
};

/** Mensaje para mostrar al fallar el ingreso. Devuelve '' si no hace falta mostrar nada. */
export const getAuthErrorMessage = (error: unknown) => {
  const source = error as { message?: unknown } | null;
  const errorCode = getAuthErrorCode(error);
  const rawMessage = typeof source?.message === 'string' ? source.message : '';
  const readableMessage = rawMessage.replace(/^Firebase:\s*/i, '').replace(/\.$/, '');

  if (rawMessage.toUpperCase().includes('CONFIGURATION_NOT_FOUND') || errorCode === 'auth/configuration-not-found') {
    return 'El ingreso con Google no está configurado en Firebase Authentication. Habilitá el proveedor Google.';
  }

  switch (errorCode) {
    case '':
      return 'No se pudo ingresar. Revisá la conexión e intentá de nuevo.';
    case ADMIN_ACCESS_ERROR_CODE:
      return ADMIN_ACCESS_ERROR_MESSAGE;
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-email':
      return 'Email o contraseña incorrectos. Revisá los datos e intentá de nuevo.';
    case 'auth/operation-not-allowed':
      return 'Para ingresar, habilitá los proveedores "Google" y/o "Correo electrónico/Contraseña" en Firebase Authentication.';
    case 'auth/too-many-requests':
      return 'Se bloquearon temporalmente los intentos de ingreso. Esperá unos minutos y probá de nuevo.';
    case 'auth/user-disabled':
      return 'Esta cuenta fue deshabilitada en Firebase Authentication.';
    case 'auth/network-request-failed':
      return 'No se pudo conectar. Revisá internet, VPN o bloqueadores del navegador e intentá de nuevo.';
    case 'auth/unauthorized-domain': {
      const currentDomain = typeof window !== 'undefined' ? window.location.hostname : 'este dominio';
      return `Google no está autorizado para ${currentDomain}. En el proyecto de Firebase ${firebaseConfig.projectId}, agregá ${currentDomain} en Authentication > Settings > Authorized domains.`;
    }
    case 'auth/invalid-api-key':
      return 'La configuración de Firebase Auth es inválida. Revisá la apiKey del proyecto.';
    case 'auth/web-storage-unsupported':
      return 'Este navegador bloquea el almacenamiento necesario para iniciar sesión. Probá en Chrome, Safari o Edge.';
    case 'auth/popup-blocked':
      return 'El navegador bloqueó la ventana de Google. Habilitala e intentá de nuevo.';
    case 'auth/cancelled-popup-request':
      return 'Ya hay un ingreso con Google en curso.';
    case 'auth/popup-closed-by-user':
      return '';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Este navegador no permite abrir la ventana de Google. Probá de nuevo para ingresar con redirección.';
    default:
      return readableMessage
        ? `No se pudo ingresar: ${readableMessage}`
        : 'No se pudo ingresar. Revisá la conexión e intentá de nuevo.';
  }
};

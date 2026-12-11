import { parseServiceIdsParam, SERVICE_IDS_SEPARATOR } from './appointmentServices';

const STORAGE_KEY = 'minimilagros:servicios-elegidos';

/**
 * Servicios que la clienta dejó marcados. Se recuerdan mientras dure la pestaña, para que sigan
 * elegidos si vuelve de la fecha y hora a la lista de servicios.
 */
export const loadServiceSelection = (): string[] => {
  try {
    return parseServiceIdsParam(window.sessionStorage.getItem(STORAGE_KEY));
  } catch {
    // Sin almacenamiento (por ejemplo, en modo privado estricto) se empieza sin nada marcado.
    return [];
  }
};

export const saveServiceSelection = (serviceIds: readonly string[]) => {
  try {
    if (serviceIds.length > 0) {
      window.sessionStorage.setItem(STORAGE_KEY, serviceIds.join(SERVICE_IDS_SEPARATOR));
    } else {
      window.sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // No poder recordarlo no impide reservar.
  }
};

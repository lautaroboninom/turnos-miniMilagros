import { useEffect, useState } from 'react';
import { collection, documentId, onSnapshot, query, where } from 'firebase/firestore';
import { APPOINTMENT_PRIVATE_COLLECTION, db, logFirestoreError, OperationType } from '../firebase';
import { normalizeAppointmentBilling } from '../lib/billing';
import type { AppointmentBilling } from '../types';

/** Datos privados de un turno (colección `appointmentPrivate`, solo admin). */
export type AppointmentContact = AppointmentBilling & {
  clientPhone: string;
  notes: string;
};

/** Firestore acepta hasta 30 valores en un filtro `in`. */
const MAX_IDS_PER_QUERY = 30;

export const normalizeAppointmentContact = (data: Record<string, unknown> | undefined): AppointmentContact => ({
  clientPhone: typeof data?.clientPhone === 'string' ? data.clientPhone : '',
  notes: typeof data?.notes === 'string' ? data.notes : '',
  ...normalizeAppointmentBilling(data),
});

/**
 * Teléfono y notas de los turnos indicados, en vivo. Si las reglas todavía no permiten
 * leerlos, devuelve un objeto vacío y la agenda sigue funcionando sin esos datos.
 */
export function useAppointmentContacts(ids: string[]) {
  const idsKey = [...new Set(ids)].sort().join('|');
  const [contacts, setContacts] = useState<Record<string, AppointmentContact>>({});

  useEffect(() => {
    const uniqueIds = idsKey ? idsKey.split('|') : [];
    if (uniqueIds.length === 0) return undefined;

    const chunks: string[][] = [];
    for (let index = 0; index < uniqueIds.length; index += MAX_IDS_PER_QUERY) {
      chunks.push(uniqueIds.slice(index, index + MAX_IDS_PER_QUERY));
    }

    const partials: Record<string, AppointmentContact>[] = chunks.map(() => ({}));
    const unsubscribes = chunks.map((chunkIds, chunkIndex) => onSnapshot(
      query(collection(db, APPOINTMENT_PRIVATE_COLLECTION), where(documentId(), 'in', chunkIds)),
      (snapshot) => {
        partials[chunkIndex] = Object.fromEntries(
          snapshot.docs.map((entry) => [entry.id, normalizeAppointmentContact(entry.data())]),
        );
        setContacts((current) => ({ ...current, ...Object.assign({}, ...partials) }));
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, APPOINTMENT_PRIVATE_COLLECTION);
      },
    ));

    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [idsKey]);

  return contacts;
}

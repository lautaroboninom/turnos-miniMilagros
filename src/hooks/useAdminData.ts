import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, onSnapshot, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { APPOINTMENT_PRIVATE_COLLECTION, db, getFirestoreErrorMessage, logFirestoreError, OperationType } from '../firebase';
import { DEFAULT_EMPLOYEE_ID, DEFAULT_EMPLOYEE_NAME, type Appointment, type Employee, type Service } from '../types';
import { getTodayDateKey, isValidDateKey, shiftDateKey } from '../lib/dates';
import { DEFAULT_EMPLOYEE, withDefaultEmployee } from '../lib/employees';
import { sortServices } from '../lib/services';
import { normalizeAppointmentContact, type AppointmentContact } from './useAppointmentContacts';

/** Días hacia atrás que el panel trae de entrada (el resto se pide al navegar a esas fechas). */
const DEFAULT_HISTORY_DAYS = 30;

/** Se asegura de que exista la empleada principal (el panel funciona igual si falla). */
const ensureDefaultEmployee = async () => {
  const employeeRef = doc(db, 'employees', DEFAULT_EMPLOYEE_ID);
  const now = new Date().toISOString();

  try {
    const snapshot = await getDoc(employeeRef);
    if (!snapshot.exists()) {
      await setDoc(employeeRef, { name: DEFAULT_EMPLOYEE_NAME, createdAt: now, updatedAt: now });
      return;
    }

    if (snapshot.data().name !== DEFAULT_EMPLOYEE_NAME) {
      await updateDoc(employeeRef, { name: DEFAULT_EMPLOYEE_NAME, updatedAt: now });
    }
  } catch (error) {
    logFirestoreError(error, OperationType.WRITE, `employees/${DEFAULT_EMPLOYEE_ID}`);
  }
};

/** Servicios, turnos y empleadas en vivo para el panel de gestión. */
export function useAdminData(enabled: boolean) {
  const [services, setServices] = useState<Service[]>([]);
  const [servicesLoaded, setServicesLoaded] = useState(false);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [appointmentsLoaded, setAppointmentsLoaded] = useState(false);
  const [billingByAppointment, setBillingByAppointment] = useState<Record<string, AppointmentContact>>({});
  const [billingLoadedSince, setBillingLoadedSince] = useState<string | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([DEFAULT_EMPLOYEE]);
  const [dataError, setDataError] = useState('');
  // Fecha desde la que se escuchan los turnos, y desde la que ya llegaron.
  const [appointmentsSince, setAppointmentsSince] = useState(() => shiftDateKey(getTodayDateKey(), -DEFAULT_HISTORY_DAYS));
  const [appointmentsLoadedSince, setAppointmentsLoadedSince] = useState<string | null>(null);

  const handleListenerError = useCallback((path: string) => (error: unknown) => {
    logFirestoreError(error, OperationType.LIST, path);
    setDataError(getFirestoreErrorMessage(
      error,
      'No se pudieron cargar todos los datos del panel. Revisá la conexión y recargá la página.',
    ));
  }, []);

  /** Pide traer también los turnos desde esa fecha (nunca achica el rango). */
  const ensureAppointmentsSince = useCallback((dateKey: string) => {
    if (!isValidDateKey(dateKey)) return;
    setAppointmentsSince((current) => (dateKey < current ? dateKey : current));
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;

    setDataError('');
    void ensureDefaultEmployee();

    const unsubscribeServices = onSnapshot(collection(db, 'services'), (snapshot) => {
      setServices(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() } as Service)));
      setServicesLoaded(true);
    }, handleListenerError('services'));

    const unsubscribeEmployees = onSnapshot(collection(db, 'employees'), (snapshot) => {
      setEmployees(withDefaultEmployee(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() } as Employee))));
    }, handleListenerError('employees'));

    return () => {
      unsubscribeServices();
      unsubscribeEmployees();
    };
  }, [enabled, handleListenerError]);

  // Solo los turnos desde `appointmentsSince`: el historial completo crece sin límite.
  useEffect(() => {
    if (!enabled) return undefined;

    const since = appointmentsSince;
    return onSnapshot(
      query(collection(db, 'appointments'), where('date', '>=', since)),
      (snapshot) => {
        setAppointments(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() } as Appointment)));
        setAppointmentsLoaded(true);
        setAppointmentsLoadedSince(since);
      },
      handleListenerError('appointments'),
    );
  }, [enabled, appointmentsSince, handleListenerError]);

  // Cobros reales y señas desde `appointmentsSince`. Si las reglas nuevas todavía no están
  // publicadas, registra el error en consola sin bloquear la agenda de turnos.
  useEffect(() => {
    if (!enabled) return undefined;

    const since = appointmentsSince;
    return onSnapshot(
      query(collection(db, APPOINTMENT_PRIVATE_COLLECTION), where('lastBillingDate', '>=', since)),
      (snapshot) => {
        const nextBilling = Object.fromEntries(
          snapshot.docs.map((entry) => [entry.id, normalizeAppointmentContact(entry.data())]),
        );
        setBillingByAppointment(nextBilling);
        setBillingLoadedSince(since);

        let earliestParentDate = since;
        for (const record of Object.values(nextBilling)) {
          if (record.appointmentDate && record.appointmentDate < earliestParentDate) {
            earliestParentDate = record.appointmentDate;
          }
        }
        if (earliestParentDate < since) {
          setAppointmentsSince((current) => (earliestParentDate < current ? earliestParentDate : current));
        }
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, APPOINTMENT_PRIVATE_COLLECTION);
        setBillingLoadedSince(since);
      },
    );
  }, [enabled, appointmentsSince]);

  // En el orden elegido en el panel (el mismo de la web).
  const sortedServices = useMemo(() => sortServices(services), [services]);

  return {
    services,
    sortedServices,
    servicesLoaded,
    appointments,
    appointmentsLoaded,
    /** Los turnos de esta fecha en adelante ya están cargados (null mientras carga). */
    appointmentsLoadedSince,
    billingByAppointment,
    billingLoadedSince,
    ensureAppointmentsSince,
    employees,
    dataError,
  };
}

export type AdminData = ReturnType<typeof useAdminData>;

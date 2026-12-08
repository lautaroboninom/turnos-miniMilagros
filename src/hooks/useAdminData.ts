import { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, onSnapshot, setDoc, updateDoc } from 'firebase/firestore';
import { db, getFirestoreErrorMessage, logFirestoreError, OperationType } from '../firebase';
import { DEFAULT_EMPLOYEE_ID, DEFAULT_EMPLOYEE_NAME, type Appointment, type Employee, type Service } from '../types';
import { DEFAULT_EMPLOYEE, withDefaultEmployee } from '../lib/employees';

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
  const [employees, setEmployees] = useState<Employee[]>([DEFAULT_EMPLOYEE]);
  const [dataError, setDataError] = useState('');

  useEffect(() => {
    if (!enabled) return undefined;

    setDataError('');
    void ensureDefaultEmployee();

    const handleListenerError = (path: string) => (error: unknown) => {
      logFirestoreError(error, OperationType.LIST, path);
      setDataError(getFirestoreErrorMessage(
        error,
        'No se pudieron cargar todos los datos del panel. Revisá la conexión y recargá la página.',
      ));
    };

    const unsubscribeServices = onSnapshot(collection(db, 'services'), (snapshot) => {
      setServices(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() } as Service)));
      setServicesLoaded(true);
    }, handleListenerError('services'));

    const unsubscribeAppointments = onSnapshot(collection(db, 'appointments'), (snapshot) => {
      setAppointments(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() } as Appointment)));
      setAppointmentsLoaded(true);
    }, handleListenerError('appointments'));

    const unsubscribeEmployees = onSnapshot(collection(db, 'employees'), (snapshot) => {
      setEmployees(withDefaultEmployee(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() } as Employee))));
    }, handleListenerError('employees'));

    return () => {
      unsubscribeServices();
      unsubscribeAppointments();
      unsubscribeEmployees();
    };
  }, [enabled]);

  const sortedServices = useMemo(
    () => [...services].sort((a, b) => a.name.localeCompare(b.name, 'es')),
    [services],
  );

  return {
    services,
    sortedServices,
    servicesLoaded,
    appointments,
    appointmentsLoaded,
    employees,
    dataError,
  };
}

export type AdminData = ReturnType<typeof useAdminData>;

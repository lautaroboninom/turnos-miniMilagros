import { DEFAULT_EMPLOYEE_ID, DEFAULT_EMPLOYEE_NAME, type Employee } from '../types';

export const DEFAULT_EMPLOYEE: Employee = {
  id: DEFAULT_EMPLOYEE_ID,
  name: DEFAULT_EMPLOYEE_NAME,
  createdAt: '',
  updatedAt: '',
};

type EmployeeReference = {
  employeeId?: string | null;
  employeeName?: string | null;
} | null | undefined;

export const normalizeEmployeeName = (value: string) => value.trim().replace(/\s+/g, ' ');

export const getEmployeeIdWithFallback = (source: EmployeeReference) => (
  (typeof source?.employeeId === 'string' && source.employeeId.trim()) || DEFAULT_EMPLOYEE_ID
);

export const getEmployeeNameWithFallback = (source: EmployeeReference) => (
  (typeof source?.employeeName === 'string' && source.employeeName.trim()) || DEFAULT_EMPLOYEE_NAME
);

/** Lista de empleadas con la principal siempre presente y primera. */
export const withDefaultEmployee = (sourceEmployees: Employee[]) => {
  const byId = new Map<string, Employee>();
  byId.set(DEFAULT_EMPLOYEE_ID, DEFAULT_EMPLOYEE);

  sourceEmployees.forEach((employee) => {
    const name = normalizeEmployeeName(employee.name || '');
    if (!name) return;

    byId.set(employee.id, {
      ...employee,
      name: employee.id === DEFAULT_EMPLOYEE_ID ? DEFAULT_EMPLOYEE_NAME : name,
    });
  });

  return Array.from(byId.values()).sort((a, b) => {
    if (a.id === DEFAULT_EMPLOYEE_ID) return -1;
    if (b.id === DEFAULT_EMPLOYEE_ID) return 1;
    return a.name.localeCompare(b.name);
  });
};

/** Nombre actual de la empleada asignada (por ID), con el nombre guardado como respaldo. */
export const resolveEmployeeName = (employees: Employee[], source: EmployeeReference) => (
  employees.find((employee) => employee.id === getEmployeeIdWithFallback(source))?.name
  || getEmployeeNameWithFallback(source)
);

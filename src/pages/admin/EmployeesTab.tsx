import { useId, useState, type FormEvent } from 'react';
import { addDoc, collection, deleteDoc, doc, updateDoc } from 'firebase/firestore';
import { ChevronRight, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Card, Field, Input, Notice, Sheet, useConfirm, useToast } from '../../components/ui';
import { db, getFirestoreErrorMessage, logFirestoreError, OperationType } from '../../firebase';
import type { AdminData } from '../../hooks/useAdminData';
import { getEmployeeIdWithFallback, normalizeEmployeeName } from '../../lib/employees';
import { DEFAULT_EMPLOYEE_ID, type Employee } from '../../types';
import { MAX_EMPLOYEE_NAME_LENGTH, pluralize } from './constants';
import { AdminSectionHeader, useEditorState } from './shared';

type EmployeeEditorProps = {
  open: boolean;
  onClose: () => void;
  /** null para crear una empleada nueva. */
  employee: Employee | null;
  data: AdminData;
};

function EmployeeEditor({ open, onClose, employee, data }: EmployeeEditorProps) {
  const formId = useId();
  const confirm = useConfirm();
  const toast = useToast();
  const [name, setName] = useState(employee?.name ?? '');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const { employees, services } = data;

  const assignedServices = employee
    ? services.filter((service) => getEmployeeIdWithFallback(service) === employee.id)
    : [];

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || deleting) return;

    const normalizedName = normalizeEmployeeName(name);

    if (!normalizedName) {
      setError('Completá el nombre de la empleada.');
      return;
    }

    if (normalizedName.length > MAX_EMPLOYEE_NAME_LENGTH) {
      setError(`El nombre puede tener hasta ${MAX_EMPLOYEE_NAME_LENGTH} caracteres.`);
      return;
    }

    const duplicate = employees.find((entry) => (
      entry.id !== employee?.id && entry.name.trim().toLowerCase() === normalizedName.toLowerCase()
    ));

    if (duplicate) {
      setError('Ya existe una empleada con ese nombre.');
      return;
    }

    if (employee?.id === DEFAULT_EMPLOYEE_ID) return;

    try {
      setSaving(true);
      setError('');
      const now = new Date().toISOString();

      if (employee) {
        await updateDoc(doc(db, 'employees', employee.id), { name: normalizedName, updatedAt: now });

        // Los servicios guardan una copia del nombre: se actualiza para que la reserva muestre el nuevo.
        await Promise.all(assignedServices.map((service) => (
          updateDoc(doc(db, 'services', service.id), { employeeName: normalizedName })
        )));

        toast.success('Empleada actualizada.');
      } else {
        await addDoc(collection(db, 'employees'), { name: normalizedName, createdAt: now, updatedAt: now });
        toast.success('Empleada creada.');
      }

      onClose();
    } catch (saveError) {
      logFirestoreError(saveError, OperationType.WRITE, 'employees');
      setError(getFirestoreErrorMessage(saveError, 'No se pudo guardar la empleada. Revisá la conexión e intentá de nuevo.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!employee || employee.id === DEFAULT_EMPLOYEE_ID || saving || deleting) return;
    setError('');

    if (assignedServices.length > 0) {
      setError(
        `No se puede eliminar a ${employee.name} porque tiene ${pluralize(assignedServices.length, 'servicio asignado', 'servicios asignados')}. Asigná esos servicios a otra empleada primero.`,
      );
      return;
    }

    const proceed = await confirm({
      title: `¿Eliminar a ${employee.name}?`,
      description: 'Los turnos que ya tiene se conservan.',
      confirmLabel: 'Eliminar',
      tone: 'danger',
    });
    if (!proceed) return;

    try {
      setDeleting(true);
      await deleteDoc(doc(db, 'employees', employee.id));
      toast.success('Empleada eliminada.');
      onClose();
    } catch (deleteError) {
      logFirestoreError(deleteError, OperationType.DELETE, `employees/${employee.id}`);
      setError(getFirestoreErrorMessage(deleteError, 'No se pudo eliminar la empleada. Revisá la conexión e intentá de nuevo.'));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="sm"
      title={employee ? 'Editar empleada' : 'Nueva empleada'}
      footer={(
        <>
          {employee && (
            <Button
              variant="danger"
              icon={<Trash2 />}
              loading={deleting}
              disabled={saving}
              onClick={() => void handleDelete()}
              className="sm:mr-auto"
            >
              Eliminar
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form={formId} loading={saving} disabled={deleting}>
            {employee ? 'Guardar cambios' : 'Crear empleada'}
          </Button>
        </>
      )}
    >
      <form id={formId} onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
        <Field
          label="Nombre"
          hint={employee && assignedServices.length > 0
            ? `Atiende ${pluralize(assignedServices.length, 'servicio', 'servicios')}. El nombre nuevo se ve en la reserva.`
            : undefined}
        >
          <Input
            data-autofocus
            autoComplete="off"
            maxLength={MAX_EMPLOYEE_NAME_LENGTH}
            value={name}
            onChange={(event) => { setName(event.target.value); setError(''); }}
          />
        </Field>
        {error && <Notice tone="error">{error}</Notice>}
      </form>
    </Sheet>
  );
}

export default function EmployeesTab({ data }: { data: AdminData }) {
  const { employees, services } = data;
  const editor = useEditorState<Employee | null>();

  const countServices = (employeeId: string) => (
    services.filter((service) => getEmployeeIdWithFallback(service) === employeeId).length
  );

  return (
    <div>
      <AdminSectionHeader
        title="Empleadas"
        description="Quién atiende cada servicio. Cada una tiene su propia agenda."
        actions={<Button icon={<Plus />} onClick={() => editor.open(null)}>Nueva empleada</Button>}
      />

      <Card padding="none" className="overflow-hidden">
        <ul className="divide-y divide-outline-variant">
          {employees.map((employee) => {
            const isDefault = employee.id === DEFAULT_EMPLOYEE_ID;
            const content = (
              <>
                <span
                  aria-hidden="true"
                  className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-container font-serif text-lg text-primary"
                >
                  {employee.name.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-on-surface">{employee.name}</span>
                    {isDefault && <Badge tone="primary">Principal</Badge>}
                  </span>
                  <span className="block text-sm text-on-surface-variant">
                    {pluralize(countServices(employee.id), 'servicio asignado', 'servicios asignados')}
                  </span>
                </span>
              </>
            );

            return (
              <li key={employee.id}>
                {isDefault ? (
                  <div className="flex items-center gap-3 px-4 py-3">{content}</div>
                ) : (
                  <button
                    type="button"
                    onClick={() => editor.open(employee)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-container-lowest"
                  >
                    {content}
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-on-surface-variant" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>

      {employees.length === 1 && (
        <p className="mt-4 text-sm text-on-surface-variant">
          Si sumás otra empleada, vas a poder asignarle servicios y elegir de quién es la placa de Compartir.
        </p>
      )}

      {editor.state && (
        <EmployeeEditor
          key={editor.state.key}
          open={editor.state.open}
          onClose={editor.close}
          employee={editor.state.value}
          data={data}
        />
      )}
    </div>
  );
}

import { useState } from 'react';
import { addDoc, collection, doc, updateDoc } from 'firebase/firestore';
import { ChevronRight, ListPlus, Plus, Sparkles } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Notice, Switch, useToast } from '../../components/ui';
import { db, getFirestoreErrorMessage, logFirestoreError, OperationType } from '../../firebase';
import type { AdminData } from '../../hooks/useAdminData';
import { resolveEmployeeName } from '../../lib/employees';
import { formatCurrency, formatDuration } from '../../lib/format';
import { cn } from '../../lib/utils';
import { DEFAULT_EMPLOYEE_ID, DEFAULT_EMPLOYEE_NAME, type Service, type StudioSettings } from '../../types';
import { BASE_SERVICES } from './constants';
import ServiceEditor from './ServiceEditor';
import { AdminSectionHeader, ListSkeleton, useEditorState } from './shared';

export default function ServicesTab({ data, settings }: { data: AdminData; settings: StudioSettings }) {
  const { services, sortedServices, servicesLoaded, employees } = data;
  const toast = useToast();
  const editor = useEditorState<Service | null>();
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [populating, setPopulating] = useState(false);
  const [listError, setListError] = useState('');
  const hasManyEmployees = employees.length > 1;

  const toggleActive = async (service: Service, isActive: boolean) => {
    if (togglingId) return;

    try {
      setTogglingId(service.id);
      setListError('');
      await updateDoc(doc(db, 'services', service.id), { isActive });
      toast.success(isActive
        ? `"${service.name}" vuelve a estar disponible.`
        : `"${service.name}" quedó oculto: no se puede reservar.`);
    } catch (error) {
      logFirestoreError(error, OperationType.UPDATE, `services/${service.id}`);
      setListError(getFirestoreErrorMessage(error, 'No se pudo cambiar el servicio. Intentá de nuevo.'));
    } finally {
      setTogglingId(null);
    }
  };

  const populateBaseData = async () => {
    if (populating || !servicesLoaded || services.length > 0) return;

    try {
      setPopulating(true);
      setListError('');
      const now = new Date().toISOString();

      await Promise.all(BASE_SERVICES.map((baseService) => addDoc(collection(db, 'services'), {
        ...baseService,
        employeeId: DEFAULT_EMPLOYEE_ID,
        employeeName: DEFAULT_EMPLOYEE_NAME,
        isActive: true,
        createdAt: now,
      })));

      toast.success('Catálogo base cargado. Revisá precios y duraciones.');
    } catch (error) {
      logFirestoreError(error, OperationType.CREATE, 'services');
      setListError(getFirestoreErrorMessage(error, 'No se pudo cargar el catálogo base. Intentá de nuevo.'));
    } finally {
      setPopulating(false);
    }
  };

  const newServiceButton = (
    <Button icon={<Plus />} onClick={() => editor.open(null)}>Nuevo servicio</Button>
  );

  return (
    <div>
      <AdminSectionHeader
        title="Servicios"
        description="Lo que tus clientas pueden reservar. Tocá un servicio para editarlo."
        actions={servicesLoaded && services.length > 0 ? newServiceButton : undefined}
      />

      {listError && <Notice tone="error" className="mb-4">{listError}</Notice>}

      {!servicesLoaded ? (
        <ListSkeleton rows={4} />
      ) : services.length === 0 ? (
        <EmptyState
          icon={<Sparkles />}
          title="Todavía no hay servicios"
          description="Creá el primero o cargá el catálogo base para empezar."
          action={(
            <div className="flex flex-wrap justify-center gap-2">
              {newServiceButton}
              <Button
                variant="secondary"
                icon={<ListPlus />}
                loading={populating}
                onClick={() => void populateBaseData()}
              >
                Cargar catálogo base
              </Button>
            </div>
          )}
        />
      ) : (
        <Card padding="none" className="overflow-hidden">
          <ul className="divide-y divide-outline-variant">
            {sortedServices.map((service) => {
              const imageUrl = service.imageUrl?.trim();

              return (
                <li key={service.id} className="flex items-center gap-2 pr-4">
                  <button
                    type="button"
                    onClick={() => editor.open(service)}
                    className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left transition-colors hover:bg-surface-container-lowest"
                  >
                    <span
                      className={cn(
                        'flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-control bg-primary-container text-primary',
                        !service.isActive && 'opacity-60',
                      )}
                    >
                      {imageUrl ? (
                        <img
                          src={imageUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="size-full object-cover"
                        />
                      ) : (
                        <Sparkles aria-hidden="true" className="size-5" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-on-surface">{service.name}</span>
                        {!service.isActive && <Badge>Oculto</Badge>}
                      </span>
                      <span className="block text-sm text-on-surface-variant">
                        {formatDuration(service.durationMinutes)} · {formatCurrency(service.price)}
                      </span>
                      {hasManyEmployees && (
                        <span className="block text-xs text-on-surface-variant">
                          Atiende {resolveEmployeeName(employees, service)}
                        </span>
                      )}
                    </span>
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-on-surface-variant max-sm:hidden" />
                  </button>
                  <Switch
                    checked={service.isActive}
                    onChange={(checked) => void toggleActive(service, checked)}
                    label={`${service.name}: disponible para reservar`}
                    hideLabel
                    disabled={togglingId !== null}
                    className="shrink-0"
                  />
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {editor.state && (
        <ServiceEditor
          key={editor.state.key}
          open={editor.state.open}
          onClose={editor.close}
          service={editor.state.value}
          data={data}
          settings={settings}
        />
      )}
    </div>
  );
}

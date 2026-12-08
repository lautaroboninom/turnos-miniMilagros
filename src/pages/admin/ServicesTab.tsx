import { useMemo, useState } from 'react';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { addDoc, collection, doc, updateDoc, writeBatch } from 'firebase/firestore';
import { ChevronRight, GripVertical, ListPlus, Plus, Sparkles } from 'lucide-react';
import { Badge, Button, Card, EmptyState, Notice, Switch, useToast } from '../../components/ui';
import { db, getFirestoreErrorMessage, logFirestoreError, OperationType } from '../../firebase';
import type { AdminData } from '../../hooks/useAdminData';
import { resolveEmployeeName } from '../../lib/employees';
import { formatCurrency, formatDuration } from '../../lib/format';
import { getSortOrderUpdates } from '../../lib/services';
import { cn } from '../../lib/utils';
import { DEFAULT_EMPLOYEE_ID, DEFAULT_EMPLOYEE_NAME, type Service, type StudioSettings } from '../../types';
import { BASE_SERVICES } from './constants';
import ServiceEditor from './ServiceEditor';
import { AdminSectionHeader, ListSkeleton, useEditorState } from './shared';

// Al arrastrar, el servicio solo sube o baja, sin salirse de la lista.
const DRAG_MODIFIERS = [restrictToVerticalAxis, restrictToParentElement];

const SCREEN_READER_INSTRUCTIONS = {
  draggable: 'Para cambiar el orden, presioná Espacio o Enter para agarrar el servicio, movelo con las flechas '
    + 'arriba y abajo, y volvé a presionar Espacio o Enter para soltarlo. Escape cancela.',
};

type ServiceRowProps = {
  service: Service;
  /** Muestra el ícono para arrastrarlo (si hay más de un servicio). */
  sortable: boolean;
  /** Quién lo atiende, solo si hay más de una empleada. */
  employeeName: string | null;
  toggleDisabled: boolean;
  onEdit: (service: Service) => void;
  onToggleActive: (service: Service, isActive: boolean) => void;
};

function ServiceRow({ service, sortable, employeeName, toggleDisabled, onEdit, onToggleActive }: ServiceRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: service.id,
    disabled: !sortable,
    attributes: { roleDescription: 'servicio para ordenar' },
  });
  const imageUrl = service.imageUrl?.trim();

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'flex items-center gap-2 bg-white pr-4',
        sortable && 'pl-1',
        isDragging && 'relative z-10 shadow-raised',
      )}
    >
      {sortable && (
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Mover "${service.name}"`}
          title="Arrastrá para cambiar el orden"
          className={cn(
            // touch-none: en el celular, arrastrar desde acá mueve el servicio en vez de la página.
            'flex h-11 w-8 shrink-0 touch-none items-center justify-center rounded-control text-on-surface-variant',
            'transition-colors hover:bg-surface-container-highest hover:text-on-surface [&_svg]:size-5',
            isDragging ? 'cursor-grabbing bg-surface-container-highest text-on-surface' : 'cursor-grab',
          )}
        >
          <GripVertical aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        onClick={() => onEdit(service)}
        className={cn(
          'flex min-w-0 flex-1 items-center gap-3 py-3 text-left transition-colors hover:bg-surface-container-lowest',
          sortable ? 'pl-1' : 'pl-4',
        )}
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
            {/* break-words: nombres largos sin espacios (ej. "Diseño+perfilado+…") no se salen de la fila. */}
            <span className="min-w-0 break-words font-medium text-on-surface">{service.name}</span>
            {!service.isActive && <Badge>Oculto</Badge>}
          </span>
          <span className="block text-sm text-on-surface-variant">
            {formatDuration(service.durationMinutes)} · {formatCurrency(service.price)}
          </span>
          {employeeName && (
            <span className="block text-xs text-on-surface-variant">Atiende {employeeName}</span>
          )}
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-on-surface-variant max-sm:hidden" />
      </button>
      <Switch
        checked={service.isActive}
        onChange={(checked) => onToggleActive(service, checked)}
        label={`${service.name}: disponible para reservar`}
        hideLabel
        disabled={toggleDisabled}
        className="shrink-0"
      />
    </li>
  );
}

export default function ServicesTab({ data, settings }: { data: AdminData; settings: StudioSettings }) {
  const { services, sortedServices, servicesLoaded, employees } = data;
  const toast = useToast();
  const editor = useEditorState<Service | null>();
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [populating, setPopulating] = useState(false);
  const [listError, setListError] = useState('');
  // Orden recién elegido mientras se guarda, para que la lista no vuelva atrás ni por un instante.
  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null);
  const hasManyEmployees = employees.length > 1;
  const canSort = sortedServices.length > 1;

  const orderedServices = useMemo(() => {
    if (!pendingOrder) return sortedServices;

    const positions = new Map(pendingOrder.map((id, index) => [id, index]));
    const rank = (service: Service) => positions.get(service.id) ?? pendingOrder.length;
    return [...sortedServices].sort((a, b) => rank(a) - rank(b));
  }, [pendingOrder, sortedServices]);
  const serviceIds = useMemo(() => orderedServices.map((service) => service.id), [orderedServices]);

  const sensors = useSensors(
    // Unos píxeles de margen para que un toque sin querer no lo mueva.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // Lo que escucha quien usa lector de pantalla mientras ordena.
  const announcements = useMemo<Announcements>(() => {
    const total = orderedServices.length;
    const nameOf = (id: UniqueIdentifier) => {
      const name = orderedServices.find((service) => service.id === id)?.name;
      return name ? `"${name}"` : 'El servicio';
    };
    const placeOf = (id: UniqueIdentifier) => orderedServices.findIndex((service) => service.id === id) + 1;

    return {
      onDragStart: ({ active }) => `Agarraste ${nameOf(active.id)}. Está en el lugar ${placeOf(active.id)} de ${total}.`,
      onDragOver: ({ active, over }) => (
        over ? `${nameOf(active.id)} pasa al lugar ${placeOf(over.id)} de ${total}.` : undefined
      ),
      onDragEnd: ({ active, over }) => (
        over
          ? `${nameOf(active.id)} quedó en el lugar ${placeOf(over.id)} de ${total}.`
          : `Soltaste ${nameOf(active.id)}.`
      ),
      onDragCancel: ({ active }) => `Se canceló. ${nameOf(active.id)} vuelve a su lugar.`,
    };
  }, [orderedServices]);

  const saveOrder = async (orderedIds: string[]) => {
    const updates = getSortOrderUpdates(services, orderedIds);
    if (updates.length === 0) return;

    setPendingOrder(orderedIds);
    setListError('');

    try {
      const batch = writeBatch(db);
      updates.forEach(({ id, sortOrder }) => batch.update(doc(db, 'services', id), { sortOrder }));
      await batch.commit();
      toast.success('Orden guardado.');
    } catch (error) {
      logFirestoreError(error, OperationType.UPDATE, 'services');
      setListError(getFirestoreErrorMessage(error, 'No se pudo guardar el orden. Intentá de nuevo.'));
    } finally {
      // Si mientras tanto se movió otro, ese guardado se encarga.
      setPendingOrder((current) => (current === orderedIds ? null : current));
    }
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;

    const from = serviceIds.indexOf(String(active.id));
    const to = serviceIds.indexOf(String(over.id));
    if (from === -1 || to === -1) return;

    void saveOrder(arrayMove(serviceIds, from, to));
  };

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
        description={canSort ? (
          <>
            Lo que tus clientas pueden reservar, en el mismo orden que en la web. Tocá un servicio para editarlo
            o arrastralo desde
            {' '}
            <GripVertical role="img" aria-label="los puntitos" className="inline size-4 align-[-3px]" />
            {' '}
            para cambiarlo de lugar.
          </>
        ) : 'Lo que tus clientas pueden reservar. Tocá un servicio para editarlo.'}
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
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={DRAG_MODIFIERS}
            onDragEnd={handleDragEnd}
            accessibility={{ announcements, screenReaderInstructions: SCREEN_READER_INSTRUCTIONS }}
          >
            <SortableContext items={serviceIds} strategy={verticalListSortingStrategy}>
              <ul className="divide-y divide-outline-variant">
                {orderedServices.map((service) => (
                  <ServiceRow
                    key={service.id}
                    service={service}
                    sortable={canSort}
                    employeeName={hasManyEmployees ? resolveEmployeeName(employees, service) : null}
                    toggleDisabled={togglingId !== null}
                    onEdit={editor.open}
                    onToggleActive={(target, isActive) => void toggleActive(target, isActive)}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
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

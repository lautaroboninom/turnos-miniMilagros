# MiniMilagros · Turnos

Web de reservas del estudio de belleza MiniMilagros.

- **Parte pública**: servicios, galería "Nuestros trabajos" y reserva de turnos en tres pasos
  (fecha y hora → datos → confirmación). La reserva queda **pendiente** y se avisa al estudio por WhatsApp.
- **Panel de gestión** (`/admin`): agenda de turnos, placa para compartir en historias,
  servicios (se ordenan arrastrándolos; la web los muestra en ese orden), empleadas y ajustes del estudio.

Hecha con React 19, Vite, Tailwind CSS 4 y Firebase (Firestore, Auth y Storage). Se publica en Vercel.

## Correr en la compu

Requiere Node.js 22.

```bash
npm install
npm run dev        # http://localhost:3000
```

La app usa la base de Firebase **de producción** (`firebase-applet-config.json`): lo que se reserve
o se cambie en el panel, aunque sea desde la compu, queda guardado de verdad.

## Revisar antes de publicar

```bash
npm run check      # tipos (tsc) + tests (vitest) + build
```

También por separado: `npm run lint`, `npm test`, `npm run build`.

Los tests están en `src/lib/*.test.ts` (horarios libres, superposición de turnos, ajustes, formatos y WhatsApp).

## Publicar

- **Web**: Vercel compila la rama `main` sola (`npm run build`, carpeta `dist`). No hace falta subir `dist/`.
  El dominio de producción se completa solo en la vista previa del link (Open Graph); para forzar otro,
  definí la variable `SITE_URL` en Vercel.
- **Reglas de Firebase**: cuando cambian `firestore.rules` o `storage.rules`, hay que publicarlas aparte:

  ```bash
  firebase deploy --only firestore:rules,storage
  ```

  (o copiarlas en la consola de Firebase → Firestore → Reglas / Storage → Reglas).
  Publicá las reglas **antes** que el código que las necesita.

## Quién puede entrar al panel

Los emails autorizados están en tres lugares que tienen que coincidir:

1. `src/lib/adminAuth.ts` (`ADMIN_EMAILS`)
2. `firestore.rules` (función `isAdmin`)
3. `storage.rules` (función `isAdmin`)

Se entra con Google o con email y contraseña. Conviene tener desactivado el registro de cuentas nuevas
en Firebase Authentication → Settings → User actions ("Enable create (sign-up)").

## Datos

| Colección | Qué guarda | Lectura |
| --- | --- | --- |
| `services` | Servicios, precio, duración, foto, empleada y lugar en la lista (`sortOrder`) | Pública |
| `appointments` | Turnos (fecha, horario, nombre, estado, seña) | Pública (para calcular horarios libres) |
| `appointmentPrivate` | Teléfono, notas internas, señas cobradas y cobro real de cada turno (mismo ID) | Solo panel |
| `employees` | Empleadas | Solo panel |
| `settings/global` | Seña, WhatsApp, alias, horario de atención, galería y ajustes de la placa | Pública |

Las fotos se achican antes de subirse (máximo 1600 px; 800 px las de servicios) y quedan en Storage:
`gallery/`, `service-images/` y `share-background/`.

## Estructura

```
src/
  pages/            Home, Booking (reserva), WhatsAppRedirect, NotFound
  pages/admin/      Panel: una pestaña por archivo (se descarga solo al entrar a /admin)
  components/ui/    Botones, campos, tarjetas, avisos, diálogos y toasts
  components/       Layout público, placa para compartir
  hooks/            Datos del panel, autoguardado de ajustes, datos privados de turnos
  lib/              Lógica sin pantalla: horarios, fechas, formatos, WhatsApp, imágenes
  firebase.ts       Firestore y guardado de reservas (parte pública)
  firebaseAdmin.ts  Login y Storage (solo panel)
```

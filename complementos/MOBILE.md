# API mobile (React Native / Expo)

Solo para OWNER, ADMIN y RECEPCIONISTA. Usa las mismas cuentas y hoteles que la web.
Permite iniciar sesión, leer el calendario interno y realizar check-in/check-out.
Requiere aplicar `20261116120000_mobile_refresh_sessions` con `pnpm prisma:deploy`.
No requiere nuevas variables de entorno. Los clientes anteriores deben iniciar sesión
una vez para obtener su primer refresh token.

## Login en dos pasos

Todas las llamadas usan HTTPS en producción. Los dos POST requieren
`Content-Type: application/json` y `X-GH-CSRF: 1`. En React Native nativo no hace
falta enviar `Origin`; si se envía (por ejemplo en Expo Web), debe estar en `CORS_ORIGINS`.
Cada paso admite 5 intentos por IP cada 15 minutos, además del límite global de escrituras.

1. `POST /api/mobile/auth/login`

```json
{ "email": "recepcion@example.com", "password": "contraseña" }
```

Devuelve `{ companies: [{ id, name, role }], token }` (sin envelope `data`).
Mostrar el selector de hotel, o elegir el único hotel disponible. Ese `token` es
de Supabase y solo se usa en el paso siguiente; conservarlo en memoria, no en almacenamiento persistente.

2. `POST /api/mobile/auth/login/company`

```json
{ "companyId": 7, "token": "<token del paso 1>" }
```

Devuelve `{ data: { accessToken, token, tokenType: "Bearer", expiresAt, refreshToken, refreshExpiresAt, user } }`.
`token` es un alias compatible de `accessToken`. El access token dura 15 minutos;
el refresh token dura 30 días desde el login, sin extender ese límite al rotarlo.
`user` incluye `id`, `username`, `role`, `name`, `email`, `companyId` y `companyName`.
Se valida la membresía activa; un OWNER solo puede entrar a un hotel que posee.

Guardar las credenciales finales con `expo-secure-store`, nunca en AsyncStorage ni logs.
No se emiten cookies. El access token también puede mantenerse solo en memoria.
El JWT es exclusivo de las rutas móviles: no sirve en las rutas web y una cookie
web o token de Supabase tampoco autentica el calendario móvil.

## Refresh y logout

`POST /api/mobile/auth/refresh`, con `Content-Type: application/json` y `X-GH-CSRF: 1`:

```json
{ "refreshToken": "<refresh token guardado en SecureStore>" }
```

No requiere `Authorization` ni un access token vigente. Devuelve el mismo envelope
del paso 2 con un nuevo access token y un nuevo refresh token. Reemplazar las
credenciales juntas en una sola entrada de SecureStore. Revalida membresía activa,
propiedad del hotel para OWNER y datos actuales del usuario. El hotel no se puede cambiar.

Cada refresh token es de un solo uso. Reutilizar uno consumido revoca toda la sesión
(incluido su sucesor). Serializar las renovaciones con una única promesa compartida;
no lanzar varios refresh simultáneos ni reintentar con un token anterior. Si se pierde
la respuesta después de la rotación, puede ser necesario volver a iniciar sesión.
Un 401 del refresh significa borrar las credenciales y volver al login.

`POST /api/mobile/auth/logout` recibe el mismo body y headers, sin Bearer, y devuelve
`{ data: { success: true } }`. Es idempotente y revoca toda esa sesión, incluso usando
un token consumido. Otras sesiones/dispositivos no se revocan. Pedir confirmación antes
de cerrar sesión y borrar las credenciales locales. Sin conexión, el borrado local
no garantiza la revocación remota.

Ambas rutas admiten 30 intentos por IP cada 15 minutos. Los access tokens ya emitidos
siguen válidos hasta vencer (máximo 15 minutos). La base conserva solo hashes SHA-256
de refresh tokens aleatorios de 384 bits, con historial para detectar reutilización.
Las rotaciones y revocaciones se serializan con bloqueo de la sesión en una transacción.
Las tablas no se consultan por tenant proporcionado por el cliente: la sesión se
resuelve exclusivamente mediante el hash del secreto. No están expuestas por RLS.

## Calendario

`GET /api/mobile/calendar?from=2026-11-01&to=2026-11-30`

Enviar `Authorization: Bearer <token final>`. No enviar cookies.
Devuelve exactamente el mismo `{ data: { from, to, days, rooms } }` que `/api/calendar`:
habitaciones con `id`, `number`, `name`, `capacity`, `maxExtraBeds`, `typeName` y `cells`.
El detalle de las celdas está documentado en el esquema `Calendar` de `/api/docs`.
Incluye reservas y nombres de huéspedes, también reservas grupales; no es un
listado completo de fichas de huéspedes ni un endpoint de detalle de reserva.

Fechas `YYYY-MM-DD`, rango inclusivo de hasta 62 días; sin fechas usa el mes actual
según la zona del hotel. La empresa sale exclusivamente del token, no de la query.

## Ejemplo Expo

```ts
import * as SecureStore from 'expo-secure-store';

const API = 'https://<tu-backend>/api/mobile';
const SESSION_KEY = 'hotel_mobile_session';
let refreshEnCurso: Promise<any> | undefined;

async function post(path: string, body: unknown) {
  const response = await fetch(`${API}${path}`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json', 'X-GH-CSRF': '1' },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message ?? 'No se pudo iniciar sesión');
  return result;
}

export async function iniciarLogin(email: string, password: string) {
  return post('/auth/login', { email, password });
}

export async function elegirHotel(companyId: number, token: string) {
  const { data } = await post('/auth/login/company', { companyId, token });
  await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(data));
  return data.user;
}

async function renovarSesion() {
  if (refreshEnCurso) return refreshEnCurso;
  refreshEnCurso = (async () => {
    const stored = await SecureStore.getItemAsync(SESSION_KEY);
    if (!stored) throw new Error('Iniciá sesión');
    const session = JSON.parse(stored);
    const { data } = await post('/auth/refresh', { refreshToken: session.refreshToken });
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(data));
    return data;
  })();
  try {
    return await refreshEnCurso;
  } finally {
    refreshEnCurso = undefined;
  }
}

async function sesionVigente() {
  if (refreshEnCurso) return refreshEnCurso;
  const stored = await SecureStore.getItemAsync(SESSION_KEY);
  if (!stored) throw new Error('Iniciá sesión');
  const session = JSON.parse(stored);
  if (Date.parse(session.expiresAt) > Date.now() + 60_000) return session;
  return renovarSesion();
}

export async function cargarCalendario(from: string, to: string) {
  const session = await sesionVigente();
  const query = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
  const response = await fetch(`${API}/calendar?${query}`, {
    credentials: 'omit',
    headers: { Authorization: `Bearer ${session.accessToken}` },
  });
  if (response.status === 401) {
    await SecureStore.deleteItemAsync(SESSION_KEY);
    throw new Error('La sesión venció. Volvé a iniciar sesión');
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message ?? 'No se pudo cargar el calendario');
  return result.data;
}
```

El ejemplo renueva antes de vencer. En producción, manejar explícitamente el 401
del refresh (borrar sesión) y los fallos de red sin reintentos automáticos del POST.
Coordinar también el logout con la promesa de refresh antes de borrar credenciales.
Los plazos móviles son independientes de `JWT_EXPIRES_IN`, que mantiene su uso web.
Para cambiar de hotel, repetir el login y reemplazar el token; limpiar los datos
del calendario del hotel anterior.

En dispositivos físicos, `localhost` es el teléfono, no tu PC. Para desarrollo usar
la IP LAN del backend o un túnel HTTPS. `expo-secure-store` aplica a Android/iOS;
este ejemplo no implementa persistencia para Expo Web.

# Diagnóstico de disponibilidad y calendario

Activar temporalmente `PERFORMANCE_DIAGNOSTICS=true` en el entorno del backend y
reiniciarlo. En producción requiere publicar la configuración por el mecanismo
habitual de despliegue; no se activa desde el navegador. Desactivar al terminar.

Se miden los GET de `/api/calendar` y `/api/public/availability/:slug`
(cotización, `/config` y `/calendar`). Cada respuesta medida incluye
`X-Diagnostic-Id`, visible en Network del navegador. Buscar ese identificador en
la consola local o CloudWatch, en las entradas `[perf]`.

Los logs contienen una ruta normalizada (sin slug), estado HTTP, tiempo total,
cantidad de operaciones de Prisma y, por operación, nombre, inicio relativo,
duración y si falló. No incluyen SQL, parámetros, cookies, resultados ni mensajes
de error. Las respuestas interrumpidas también se registran.

Con el diagnóstico activado también se registra `driverEvents`:

- `phase: "acquire"`: tiempo para obtener una conexión. Incluye espera del pool
  y apertura/autenticación/TLS cuando debe crearla. `newConnection` indica la
  primera adquisición de ese cliente; `false` indica reutilización.
- `phase: "query"`: tiempo desde `client.query()` hasta su respuesta, sin la
  adquisición previa. Incluye red, espera en Supabase, ejecución y decodificación;
  **no es tiempo puro del servidor PostgreSQL**.
- `poolBefore` / `poolAfter`: conexiones totales (`total`), libres (`idle`),
  solicitudes esperando (`waiting`) y máximo (`max`). Son instantáneas del pool
  local de Node, no del pooler de Supabase.
- `startMs`: inicio relativo a la petición, para interpretar el solapamiento.

El resumen agrega `driverAcquireCount`, `driverQueryCount`,
`driverAcquireSumMs`, `driverQuerySumMs` y `newConnectionCount`. Las sumas pueden
superar el total si hay paralelismo. No sumar tiempos de Prisma y del driver:
son mediciones anidadas del mismo trabajo. Los eventos del driver se agrupan por
petición, no se atribuyen a una operación Prisma individual.

Esto permite distinguir adquisición lenta de consultas lentas, sin ejecutar
sondas SQL adicionales. Para separar red de ejecución pura harán falta métricas
de PostgreSQL/planes de ejecución en una etapa posterior. La instrumentación se
instala solo al iniciar con el flag activo; desactivarlo requiere reiniciar.

## Medición inicial

1. En Network, registrar tiempo total y TTFB de configuración, calendario y
   cotización por separado, usando el mismo hotel, fechas y personas.
2. Hacer una primera petición y luego 10 repeticiones sin concurrencia; respetar
   los límites de las rutas (configuración y cotización: 30 por 10 minutos/IP).
3. Comparar mediana y p95 tanto del navegador como de `totalMs` del backend.
4. Revisar qué operaciones dominan, cuántas se encadenan y cuáles se solapan.
5. Comparar local y producción. Comprobar en el dashboard la región de Supabase
   respecto de Lambda (`us-east-2`), sin publicar URLs de conexión ni secretos.

## Interpretación y límites

La duración de una operación Prisma incluye espera del pool, conexión, red,
ejecución y materialización. **No es el tiempo puro del SQL**. Una operación con
relaciones puede ejecutar varias sentencias: `prismaOperationCount` no cuenta SQL.
Las consultas raw no están incluidas en este contador.

`prismaOperationSumMs` suma duraciones: con paralelismo puede superar `totalMs`.
El total cubre el procesamiento del backend desde el middleware hasta finalizar
la respuesta, no el tránsito completo al navegador ni el arranque previo de Lambda.
No se modifica la configuración del pool ni se ejecutan consultas adicionales.

Si muchas operaciones pequeñas se acumulan, reducir viajes y paralelizar las
independientes antes de crear índices. Si una operación domina, obtener su SQL y
plan de ejecución de lectura en una segunda etapa controlada, sin activar logs
globales con datos sensibles. Evaluar índices con datos representativos antes
de crear migraciones. No cachear ocupación ni cambiar las validaciones
transaccionales para mejorar artificialmente los tiempos.

## Optimización de lecturas aplicada

- Configuración: calcula capacidad con las habitaciones ya consultadas y carga
  servicios en paralelo. Con servicios configurados pasa de 5 a 3 operaciones.
- Capacidad: obtiene servicios públicos y cama extra en una sola consulta;
  si no hay identificadores configurados no consulta servicios.
- Cotización: reutiliza un inventario por empresa/tipo para capacidad, selección
  y disponibilidad. Los conteos filtrados comprueban ocupación tanto por
  `Reservation.roomId` como por `ReservationRoom`, con los mismos estados y
  solapamiento de noches. Tipos y servicios se cargan en paralelo. En el caso
  medido pasa de 7 a 4 operaciones.
- Calendario: consulta habitaciones y reservas en paralelo y reutiliza el nombre
  del tipo ya validado para evitar volver a cargar esa relación en la vista pública.

No se agregaron cachés ni índices. Tras confirmar el costo de apertura de
conexiones, se aumentó `idleTimeoutMillis` de 30 segundos a 5 minutos, conservando
`max: 5` y `connectionTimeoutMillis: 10_000`. Aplica con y sin diagnóstico activo.
Esto reduce reaperturas después de pausas cortas; no precalienta conexiones ni
evita la demora de la primera petición tras iniciar el proceso. Cada instancia
Lambda tiene su propio pool y puede conservar conexiones durante más tiempo.
Comparar peticiones repetidas y después de una pausa mayor a 30 segundos pero
menor a 5 minutos, sin reiniciar el backend, comprobando `newConnectionCount`.

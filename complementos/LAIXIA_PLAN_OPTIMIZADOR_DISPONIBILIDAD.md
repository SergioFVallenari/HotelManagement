# LAIXIA — Plan de implementación del optimizador de disponibilidad

**Estado:** Propuesta técnica / pendiente de implementación  
**Objetivo:** Recuperar oportunidades de reserva mediante la reasignación segura de habitaciones equivalentes, sin cambiar fechas de estadía ni afectar a huéspedes alojados.  
**Stack:** Node.js 22, TypeScript, Express, Prisma, PostgreSQL (Supabase), React. Infraestructura existente: AWS Lambda + CloudFront.

---

## 1. Problema y objetivo

Una búsqueda puede no encontrar una habitación libre para toda la estadía solicitada, aunque exista una redistribución válida de reservas entre habitaciones equivalentes.

### Caso de referencia

Se consideran intervalos de ocupación **[checkIn, checkOut)**: la fecha de checkout no consume una noche.

| Reserva | Habitación actual | Check-in | Check-out |
|---|---|---|---|
| A | Dormi 1 | 1 | 10 |
| B | Dormi 1 | 14 | 17 |
| C | Dormi 2 | 11 | 12 |
| Nueva | Sin asignar | 10 | 17 |

**Solución:** mover B de Dormi 1 a Dormi 2, mantener C en Dormi 2, asignar la nueva reserva a Dormi 1. A no se mueve. Los intervalos de B y C no se superponen.

**Resultado esperado:** un movimiento, una reserva nueva admitida, sin modificar fechas existentes.

> La numeración del ejemplo representa días de un mismo mes. La implementación debe trabajar con fechas reales, zonas horarias y noches de alojamiento.

## 2. Decisiones funcionales

1. **Motor bajo demanda:** ejecutar al consultar disponibilidad cuando no exista asignación directa; opcionalmente ejecutar para comparar alternativas desde el panel.
2. **No mutar durante consultas:** una búsqueda pública solo devuelve una posibilidad calculada; no cambia asignaciones.
3. **Aplicación atómica:** aplicar movimientos únicamente al confirmar/asignar la nueva reserva, dentro de una operación transaccional con validación de concurrencia.
4. **Configuración por empresa:** habilitar/deshabilitar optimización automática y establecer máximo de movimientos (MVP: 1 a 3).
5. **Habitaciones intercambiables:** únicamente entre unidades explícitamente compatibles; nunca asumir equivalencia solo por capacidad.
6. **Reservas inamovibles:** reservas con check-in iniciado, checkout realizado, canceladas, habitación garantizada/fija, o cualquier bloqueo operativo no se pueden mover.
7. **Estados:** distinguir reserva `PENDING` de reserva `RESERVED`; la búsqueda y solicitud pública no deben generar reorganizaciones permanentes antes de la confirmación comercial.
8. **Cron:** fuera del MVP. Más adelante puede calcular recomendaciones, pero no reorganizar silenciosamente.
9. **No usar IA generativa:** resolver con un algoritmo determinista y verificable.

### Política de disponibilidad pública

- Si hay disponibilidad directa: mostrar la opción habitual.
- Si solo hay disponibilidad mediante optimización: mostrarla como **opción sujeta a confirmación** mientras no exista retención/garantía de inventario.
- En el flujo actual de LAIXIA, donde la solicitud pública puede crear una reserva `PENDING` y requerir aprobación de anticipo, recalcular y aplicar el plan **en la transición efectiva a `RESERVED`**, no al abrir la página ni al generar una solicitud.
- Si se desea ofrecer confirmación instantánea o garantizar disponibilidad durante el pago, diseñar una **retención temporal de inventario** con vencimiento, política de conflictos y liberación; esto es una fase posterior.
- No exponer al público identificadores de reservas ajenas, datos de huéspedes ni detalles internos de reubicaciones.

## 3. Alcance del MVP

### Incluye

- Búsqueda de asignación directa y alternativa optimizada.
- Reubicación de reservas futuras entre habitaciones compatibles.
- Máximo configurable de movimientos (hasta 3).
- Reglas de inmovilidad y exclusiones.
- Puntuación de soluciones; elegir primero menor cantidad de movimientos.
- Vista de propuesta en el panel administrativo.
- Consulta pública sin efectos secundarios.
- Confirmación transaccional, auditoría y métricas.
- Pruebas de intervalos, concurrencia y multi-tenant.

### No incluye inicialmente

- Modificar fechas de check-in/check-out.
- Dividir una estadía entre distintas habitaciones.
- Cambiar de categoría sin consentimiento explícito.
- Reubicar huéspedes con check-in realizado.
- Reorganizar por cron de forma autónoma.
- Optimización global de ingresos o tarifas dinámicas.
- Motor externo de optimización o infraestructura adicional.

## 4. Modelo de dominio y compatibilidad

Revisar el esquema Prisma real antes de agregar campos. Nombres sugeridos, no migraciones definitivas:

- `CompanyAvailabilityOptimizationSetting`: `companyId`, `enabled`, `maxMoves`, `allowMovePending`, `allowMoveReserved`, `maxSearchMs`, `maxCandidateBookings`, `updatedAt`.
- `RoomOptimizationGroup` (o campo equivalente): grupos explícitos de unidades intercambiables dentro de la misma empresa.
- `ReservationRoomAssignment` / asignación existente: reutilizar la estructura real del proyecto; evitar duplicar la fuente de verdad.
- `OptimizationAudit`: empresa, reserva nueva, usuario o actor, momento, versión/configuración aplicada, movimientos anteriores/nuevos, resultado.
- `OptimizationProposal` **opcional**: guardar propuesta con TTL solo si el flujo lo necesita. Nunca tratarla como garantía de disponibilidad.

**Restricciones de compatibilidad:** misma empresa, grupo intercambiable, capacidad suficiente, servicios y prestaciones equivalentes, sin bloqueos de mantenimiento, sin asignación fija y sin restricciones particulares del huésped.

**Importante:** si una reserva incluye varias habitaciones, servicios vinculados o tarifas dependientes de la habitación, validar el conjunto y los efectos comerciales antes de mover una asignación.

## 5. Contrato del motor (TypeScript)

```ts
type DateISO = string; // YYYY-MM-DD, interpretada en zona horaria del alojamiento

type OptimizationRequest = {
  companyId: string;
  checkIn: DateISO;
  checkOut: DateISO;
  guests: number;
  requestedGroupId: string;
  excludeReservationId?: string;
};

type OptimizationMove = {
  reservationId: string;
  fromRoomId: string;
  toRoomId: string;
};

type OptimizationPlan = {
  feasible: boolean;
  targetRoomId?: string;
  moves: OptimizationMove[];
  score?: number;
  evaluatedAt: string;
  // Versión o huella del inventario para detectar cambios antes de confirmar.
  inventoryVersion?: string;
};
```

La función pura recibe un **snapshot consistente** de habitaciones, asignaciones, bloqueos y configuración. No accede a Prisma desde cada rama de la búsqueda:

```ts
function findOptimizationPlan(
  request: OptimizationRequest,
  snapshot: AvailabilitySnapshot,
  limits: { maxMoves: number; maxSearchMs: number }
): OptimizationPlan;
```

### Reglas temporales

- Ocupación por noches: `[checkIn, checkOut)`.
- Dos reservas se solapan si `a.checkIn < b.checkOut && b.checkIn < a.checkOut`.
- Un checkout y un check-in el mismo día son compatibles, salvo restricciones adicionales de operación/limpieza.
- Trabajar con fechas de calendario en la zona horaria configurada para la propiedad; no sumar 24 horas a timestamps para representar noches.

## 6. Algoritmo propuesto

**MVP:** backtracking acotado con poda y ordenación heurística.

1. Filtrar habitaciones compatibles con la solicitud.
2. Cargar, en una o pocas consultas, asignaciones y bloqueos relevantes para la ventana de búsqueda.
3. Probar disponibilidad directa primero.
4. Si no hay, elegir una habitación objetivo y encontrar reservas que la bloquean.
5. Intentar reasignar únicamente reservas movibles a habitaciones compatibles, comprobando conflictos con las asignaciones ya propuestas.
6. Permitir cadenas de movimientos hasta `maxMoves` (por ejemplo, mover una reserva que bloquea la habitación destino de otra).
7. Podar estados repetidos, combinaciones incompatibles y soluciones peores que la mejor conocida.
8. Detener por presupuesto de tiempo o número de nodos; registrar si la búsqueda fue exhaustiva o quedó truncada.
9. Devolver el plan de menor costo encontrado, sin escribir en la base de datos.

### Scoring inicial

Orden lexicográfico recomendado:

1. Menor número de reservas movidas.
2. Menor penalización operativa (por ejemplo, cambios cerca del check-in).
3. Menor cantidad de cambios de categoría/características (en MVP, prohibidos si no son equivalentes).
4. Desempate determinista por IDs para resultados reproducibles.

**No interpretar `feasible: false` como prueba de imposibilidad** si se alcanzó un límite de búsqueda; devolver también un estado como `NO_SOLUTION_FOUND_WITHIN_LIMITS`.

### Límites iniciales (configurables y sujetos a medición)

- Máximo 3 movimientos.
- Presupuesto de cálculo objetivo: 300 ms por búsqueda optimizada.
- Número máximo de reservas candidatas y estados explorados.
- Filtrar por empresa, ventana temporal y grupos de habitaciones antes de entrar al algoritmo.
- Medir p50/p95/p99; ajustar con pruebas reales, no asumir que siempre finalizará en 300 ms.

## 7. Consistencia, concurrencia y seguridad

La parte crítica no es encontrar el plan, sino **aplicarlo sin doble reserva**.

### Flujo de confirmación

1. Autenticar y autorizar la acción; resolver `companyId` desde el contexto seguro del tenant.
2. Iniciar transacción con una estrategia de bloqueo consistente por empresa/habitaciones afectadas (por ejemplo, advisory locks transaccionales de PostgreSQL o filas de inventario), evitando deadlocks mediante orden estable.
3. Volver a leer el inventario y los bloqueos relevantes **dentro de la transacción**.
4. Recalcular o revalidar completamente el plan; no confiar en el plan enviado por el cliente.
5. Verificar estados, equivalencia, restricciones de huéspedes y ausencia de solapamientos.
6. Aplicar reasignaciones y confirmar la nueva reserva como una unidad atómica; registrar auditoría y evento de notificación/outbox en la misma transacción.
7. Si algo cambió, abortar con conflicto controlado (`409`) y permitir recalcular.

### Protección a nivel de base de datos

Evaluar una restricción PostgreSQL de exclusión (`EXCLUDE USING gist`) por habitación y rango de fechas para estados que consumen inventario, si el modelo permite representar una asignación por fila y un rango consistente. Considerar `btree_gist`, estados, cancelaciones y bloqueos; diseñar la migración según el esquema existente. No asumir que Prisma puede expresar directamente toda la restricción.

**Advertencia:** si se reasignan varias habitaciones dentro de una transacción, la secuencia de updates debe ser compatible con las restricciones de exclusión. Diseñar una estrategia segura (por ejemplo, constraint diferible cuando corresponda o actualizaciones de asignación ordenadas) y probarla.

### Multi-tenant

- Filtrar todas las lecturas y escrituras por empresa.
- Mantener RLS y controles de autorización existentes.
- No aceptar `companyId` público como fuente de autoridad para confirmar movimientos.
- Rate limiting y límites de complejidad en endpoints públicos.
- No registrar datos personales ni secretos en logs del optimizador.

## 8. Integración con estados y flujos actuales de LAIXIA

### Consulta pública

`GET/POST disponibilidad` (adaptar endpoint existente):

- Ejecuta consulta normal.
- Solo si no hay disponibilidad directa, ejecuta optimización.
- Devuelve opción `DIRECT`, `OPTIMIZABLE` o `UNAVAILABLE`, con semántica clara de confirmación.
- No muta asignaciones.

### Solicitud pública / BookingLink

- Mantener la creación `PENDING` y las reglas actuales de anticipo/comprobante.
- No cambiar silenciosamente precios, servicios o montos congelados del `BookingLink`.
- Si el flujo de `PENDING` ya bloquea inventario, definir explícitamente cómo convive ese bloqueo con el optimizador; no asumir que todas las pendientes son movibles o que no consumen capacidad.

### Aprobación y reserva confirmada

- En el servicio existente que realiza `PENDING -> RESERVED`, integrar la confirmación del plan con la actualización de estado y los pagos/notificaciones ya implementados.
- Evitar llamadas externas (Mercado Pago, Resend, etc.) dentro de la transacción de BD; usar el patrón outbox ya disponible para efectos posteriores.
- Si el plan ya no es válido, devolver conflicto recuperable y no aprobar una asignación imposible.

### Panel administrativo

- Mostrar propuesta con: reserva nueva, habitación objetivo, movimientos necesarios, reservas afectadas, motivo y advertencias.
- Para modo automático habilitado, mostrar auditoría de lo que el sistema hizo; para modo manual, requerir aprobación.
- Permitir bloquear una reserva o habitación contra movimientos futuros.

## 9. API sugerida (adaptar a rutas existentes)

| Operación | Ruta conceptual | Autorización | Efecto |
|---|---|---|---|
| Consultar disponibilidad | Ruta pública existente | Pública limitada | Solo lectura |
| Previsualizar optimización | `POST /api/availability/optimization/preview` | Personal autorizado | Solo lectura |
| Confirmar plan | Integrado en aprobación/creación de reserva | Personal autorizado o flujo seguro de confirmación | Transaccional |
| Configurar optimizador | `GET/PATCH /api/settings/availability-optimization` | OWNER/ADMIN | Configuración |
| Consultar auditoría | `GET /api/availability/optimization/audit` | Personal autorizado | Solo lectura |

No crear un endpoint que aplique movimientos a partir de IDs arbitrarios enviados por el navegador sin recalcular y validar autorización.

## 10. Estructura de código sugerida

```text
backend/src/modules/availability/
  optimizer/
    optimizer.types.ts
    optimizer.engine.ts          # algoritmo puro
    optimizer.constraints.ts     # compatibilidad e inmovilidad
    optimizer.scoring.ts         # selección de mejor plan
    optimizer.snapshot.ts        # lectura eficiente con Prisma
    optimizer.apply.ts           # revalidación + transacción
    optimizer.audit.ts
    __tests__/
      optimizer.engine.test.ts
      optimizer.concurrent.test.ts
```

Reutilizar servicios y carpetas actuales cuando corresponda; evitar duplicar lógica de disponibilidad, capacidad o reservas.

## 11. Plan de trabajo por fases

### Fase 0 — Relevamiento (obligatoria)

- [ ] Revisar `schema.prisma` y entidades reales de habitaciones, reservas, asignaciones y bloqueos.
- [ ] Documentar cuándo `PENDING` consume inventario y cómo funcionan reservas multihabitación.
- [ ] Identificar las rutas públicas y la transición real a `RESERVED`.
- [ ] Identificar transacciones, reglas de tenant y outbox existentes.
- [ ] Definir la equivalencia de habitaciones y las reservas fijas.

**Entregable:** especificación de dominio y puntos de integración, sin migraciones prematuras.

### Fase 1 — Motor puro

- [ ] Implementar intervalos `[in, out)`.
- [ ] Implementar restricciones de compatibilidad y movilidad.
- [ ] Implementar búsqueda acotada de hasta 3 movimientos.
- [ ] Implementar scoring determinista y estado de búsqueda truncada.
- [ ] Cubrir con pruebas unitarias el caso de los dos dormis y casos límite.

**Entregable:** función pura que devuelve propuestas sin tocar la DB.

### Fase 2 — Persistencia y confirmación segura

- [ ] Crear configuración por empresa y auditoría si el esquema lo requiere.
- [ ] Implementar lectura eficiente de snapshots.
- [ ] Definir bloqueo transaccional y revalidación.
- [ ] Proteger contra solapamientos en PostgreSQL según el esquema real.
- [ ] Integrar con aprobación de reservas y outbox.
- [ ] Probar solicitudes simultáneas y rollbacks.

**Entregable:** confirmación atómica de una solución válida.

### Fase 3 — Integración con UI

- [ ] Integrar búsqueda alternativa en disponibilidad pública.
- [ ] Diferenciar `OPTIMIZABLE` de disponibilidad garantizada.
- [ ] Añadir previsualización en calendario/alta de reserva.
- [ ] Mostrar movimientos y auditoría en el panel.
- [ ] Añadir configuración por alojamiento.

**Entregable:** flujo usable por huéspedes y administradores.

### Fase 4 — Observabilidad y lanzamiento gradual

- [ ] Medir búsquedas ejecutadas, éxito, movimientos y duración.
- [ ] Registrar conflictos de confirmación y errores de validación.
- [ ] Probar carga en alojamientos de 2, 10 y 20 habitaciones.
- [ ] Habilitar feature flag por empresa.
- [ ] Desplegar primero en testing y luego en un alojamiento piloto.
- [ ] Documentar rollback (deshabilitar optimizador sin perder reservas).

**Entregable:** MVP en producción con métricas y controles.

### Fase 5 — Futuro, no MVP

- [ ] Cron de recomendaciones sin movimientos automáticos.
- [ ] Retenciones temporales de inventario durante pagos.
- [ ] Optimización por ocupación futura y valor comercial.
- [ ] Solver especializado si los límites del backtracking se vuelven insuficientes.

## 12. Matriz mínima de pruebas

| Caso | Resultado esperado |
|---|---|
| Dos dormis, ejemplo 1–17 | Plan con un movimiento (B: Dormi 1 → Dormi 2) |
| Checkout y check-in el mismo día | Sin conflicto |
| Dos reservas con noches coincidentes | Conflicto |
| Huésped con `CHECKED_IN` | No mover |
| Reserva fija o habitación no equivalente | No mover |
| Habitación bloqueada por mantenimiento | No asignar |
| No existe solución con máximo 3 movimientos | No ofrecer disponibilidad garantizada |
| Se agota el tiempo de búsqueda | Resultado truncado, no falsa imposibilidad |
| Dos confirmaciones simultáneas | A lo sumo una asignación conflictiva puede confirmarse |
| Cambio de inventario entre preview y confirmación | Revalidación y nuevo plan o `409` |
| Reservas de distintas empresas | Nunca cruzar datos ni habitaciones |
| Fallo al aplicar el segundo movimiento | Rollback total |
| Reserva `PENDING` rechazada/cancelada | No dejar movimientos indebidos |
| Reserva multihabitación | Preservar integridad de todas sus asignaciones |

## 13. Costos y rendimiento

- Reutilizar Lambda y Supabase existentes; no añadir cron, Redis, SQS ni IA al MVP.
- Consultar el inventario una vez por búsqueda y explorar combinaciones en memoria.
- Ejecutar optimización solo cuando haga falta, con límites estrictos de tiempo/nodos/movimientos.
- Vigilar latencia de la página pública y costo de consultas SQL.
- Establecer métricas antes de asumir costos fijos; la complejidad del inventario y el número de búsquedas determinan el consumo real.

## 14. Criterios de aceptación del MVP

- [ ] El ejemplo de los dos dormis encuentra la solución de un movimiento.
- [ ] Ninguna búsqueda pública cambia datos.
- [ ] Una reserva confirmada solo se reubica si cumple las reglas de la empresa.
- [ ] Nunca se mueve un huésped con check-in realizado.
- [ ] La confirmación no permite dobles reservas, incluso con concurrencia.
- [ ] El flujo `PENDING -> RESERVED` sigue respetando pagos y notificaciones.
- [ ] El sistema registra quién/cuándo/por qué movió cada reserva.
- [ ] El propietario puede desactivar la funcionalidad inmediatamente.
- [ ] Los endpoints públicos no revelan información de otros huéspedes.
- [ ] Las búsquedas limitadas no se presentan como garantía de disponibilidad.

## 15. Orden recomendado para OpenCode

1. **Inspeccionar el proyecto real**, especialmente Prisma, servicios de disponibilidad y confirmación de reservas. No modificar código todavía.
2. Proponer cambios mínimos de modelo y contratos compatibles con el código existente.
3. Implementar el motor puro y sus tests.
4. Implementar revalidación y aplicación transaccional con tests de concurrencia.
5. Integrar backend público y administrativo.
6. Agregar UI y configuración.
7. Ejecutar pruebas end-to-end y despliegue gradual.

### Prompt inicial para OpenCode

> Analizá este repositorio de LAIXIA y el documento `LAIXIA_PLAN_OPTIMIZADOR_DISPONIBILIDAD.md`. Empezá solo por la Fase 0: inspeccioná `schema.prisma`, los servicios de disponibilidad, reservas, estados, asignaciones, multi-tenant y outbox. Identificá qué partes del plan encajan con el esquema actual, qué supuestos deben corregirse y qué cambios mínimos hacen falta. No escribas migraciones ni modifiques archivos todavía. Entregá un mapa de integración, riesgos de concurrencia y una propuesta concreta para implementar la Fase 1.

---

**Principio rector:** maximizar reservas aceptables con el menor número de cambios, sin sacrificar integridad del inventario, transparencia operativa ni experiencia del huésped.

# LAIXIA — Plan de arquitectura e implementación de suscripciones

**Versión:** 2.0 · **Fecha:** 12 de noviembre de 2026  
**Estado:** propuesta técnica, sin cambios aplicados al repositorio  
**Repositorio de referencia:** [SergioFVallenari/HotelManagement](https://github.com/SergioFVallenari/HotelManagement), rama `develop`

## 1. Objetivo y decisiones confirmadas

Convertir LAIXIA en un SaaS de pago con **14 días de prueba gratuita, sin tarjeta obligatoria**, seguido de planes pagos. El MVP factura por empresa (`Company`); la arquitectura futura contempla cuentas pagadoras que agrupen varias empresas, add-ons y cargos únicos. Las reservas y datos históricos se conservan aunque la prueba expire o falle un cobro.

**Decisiones base:**
- En el MVP el trial se asigna a `Company`, no a `User`. Para el modelo Agencia, `BillingAccount` será el pagador y las suscripciones podrán cubrir una o varias empresas, con reglas antifraude para trials.
- En el MVP cada empresa tiene como máximo una suscripción *actual*, con historial de cambios y períodos separado. En la evolución, una suscripción de agencia puede cubrir varias empresas mediante asignaciones explícitas.
- El backend es la fuente de verdad para estados, límites y habilitación de funcionalidades.
- Los pagos de suscripciones a LAIXIA se separan completamente de los pagos de huéspedes a cada alojamiento.
- Primer lanzamiento: suscripción mensual; diseño preparado para anualidad y cambios de plan.
- Implementación en `develop`, validación en testing y promoción controlada a `main`.

## 2. Hallazgos comprobados en el código

Inspección de archivos de `develop` realizada el 12/11/2026:

| Archivo | Hallazgo | Implicación |
|---|---|---|
| [`backend/prisma/schema.prisma`](https://github.com/SergioFVallenari/HotelManagement/blob/develop/backend/prisma/schema.prisma) | `Company.id`, `User.id`, `UserCompany.companyId` son `Int`; `Company` ya agrupa relaciones multi-tenant | Las nuevas FK a `Company` deben ser `Int` |
| [`backend/src/modules/companies/companies.controller.ts`](https://github.com/SergioFVallenari/HotelManagement/blob/develop/backend/src/modules/companies/companies.controller.ts) | `createCompany` crea `Company` y su membresía `OWNER` dentro de una transacción Prisma | Es un punto concreto para crear la suscripción trial en la misma transacción |
| [`backend/src/modules/auth/auth.controller.ts`](https://github.com/SergioFVallenari/HotelManagement/blob/develop/backend/src/modules/auth/auth.controller.ts) | `register` ejecuta `signUpSelfService` y envía confirmación; no crea directamente la empresa en ese controlador | **No** iniciar el trial en `register` antes de identificar dónde se provisiona realmente la empresa tras la confirmación |
| [`backend/src/modules/mercadopago/mp.webhook.ts`](https://github.com/SergioFVallenari/HotelManagement/blob/develop/backend/src/modules/mercadopago/mp.webhook.ts) | Ya existe validación de firma y procesamiento de webhooks asociados a reservas | Reutilizar patrones, pero no mezclar eventos ni estados de billing con reservas |
| `backend/src/modules/` | Existen `auth`, `companies`, `mercadopago`, `payments`, `reservations`, `ai`, `channels`, etc.; no se observó módulo `billing` | Crear módulo nuevo, integrado con los servicios existentes |

**Pendiente de verificar antes de programar:** implementación interna de `signUpSelfService`, provisioning tras confirmación de email, middleware multi-tenant, rutas concretas de alta de habitaciones/usuarios, modelo de pagos y configuración real del proveedor de cobros recurrentes. No se presupone que Mercado Pago soporte un flujo específico sin validarlo en la cuenta y API de LAIXIA.

## 3. Modelo comercial inicial (provisional)

> **Alcance:** esta tabla describe el paquete base del MVP, no el catálogo comercial completo. La monetización ampliada y sus modelos de datos se definen en las secciones 19–26. Los precios son hipótesis a validar con clientes, no tarifas aprobadas.

| Capacidad | Starter | Pro | Business |
|---|---:|---:|---:|
| Habitaciones | 5 | 20 | 50 |
| Usuarios activos | 2 | 5 | 15 |
| Reservas | Sin límite de cantidad | Sin límite de cantidad | Sin límite de cantidad |
| Calendario, huéspedes y página pública | Sí | Sí | Sí |
| Pagos de huéspedes | Sí | Sí | Sí |
| Emails operativos | Sí | Sí | Sí |
| Bandeja omnicanal | No | Sí | Sí |
| IA | No | Cuota mensual | Cuota mayor |
| Landing personalizada | No | Sí | Sí |
| Dominio propio | No | No | Sí |

**Precios:** a definir con análisis de costos reales, impuestos, comisiones y posicionamiento. **Los límites de esta tabla son hipótesis de producto**, no valores cerrados. Trial: capacidades de Pro por 14 días, con cuotas prudentes para recursos variables. Evitar prometer “ilimitado” para IA, almacenamiento, envío de emails o tráfico.

## 4. Ciclo de vida

```text
Company creada + trial iniciado
           |
       TRIALING
      /        \
contrata       transcurren 14 días
   |                   |
 ACTIVE               EXPIRED
   |
renovación fallida
   |
 PAST_DUE -- pago regularizado --> ACTIVE
   |
vence período de gracia
   |
 EXPIRED

ACTIVE -- cancela al fin de período --> ACTIVE (cancelAtPeriodEnd=true)
ACTIVE -- llega fin de período cancelado --> CANCELED
```

**Reglas:**
- Usar UTC y reloj del servidor; `trialEndsAt = trialStartedAt + 14 días exactos`.
- `TRIALING` solo concede acceso mientras `now < trialEndsAt`.
- `ACTIVE` requiere un período efectivamente habilitado; no confiar en un estado almacenado si la fecha ya venció y no existe renovación confirmada.
- `PAST_DUE` habilita una gracia configurable (propuesta: 3 días), con restricciones progresivas si se desea.
- `EXPIRED`/`CANCELED`: acceso a cuenta, billing, soporte y exportación; operaciones mutantes restringidas.
- Cancelar una renovación no elimina de inmediato un período ya pagado.
- Reingreso tras vencimiento: contratar/reactivar, sin otorgar automáticamente otro trial.
- Prevenir abusos de trial con política de elegibilidad y revisión, sin basarse exclusivamente en email o nombre del hotel.

## 5. Esquema de datos propuesto

### 5.1 Entidades

| Modelo | Responsabilidad |
|---|---|
| `Plan` | Código estable (`STARTER`, `PRO`, `BUSINESS`), nombre, estado comercial |
| `PlanPrice` | Precio, moneda, periodicidad, vigencia y referencia externa opcional |
| `PlanEntitlement` | Clave de capacidad y valor del plan: `MAX_ROOMS`, `AI_ENABLED`, etc. |
| `CompanySubscription` | Suscripción actual, plan, trial, proveedor, estado, período |
| `SubscriptionPeriod` | Historial de períodos habilitados y sus fechas |
| `BillingPayment` | Intentos y confirmaciones de cobros de LAIXIA |
| `BillingWebhookEvent` | Eventos externos únicos, procesados/reintentables |
| `SubscriptionEvent` | Auditoría de transiciones, cambios de plan y acciones |
| `CompanyFeatureUsage` | Consumo medido por empresa y ventana de tiempo |

### 5.2 Esqueleto Prisma ilustrativo

> **No copiar como migración final sin reconciliar con el schema existente.** Las relaciones inversas en `Company`/`Plan`, enums, nombres y claves deben ajustarse. Se propone UUID para los IDs internos de billing, pero **`companyId` debe ser `Int`**.

```prisma
enum SubscriptionStatus {
  TRIALING
  ACTIVE
  PAST_DUE
  EXPIRED
  CANCELED
}

enum BillingProvider {
  MERCADOPAGO
  MANUAL
}

model Plan {
  id            String                @id @default(uuid())
  code          String                @unique
  name          String
  active        Boolean               @default(true)
  prices        PlanPrice[]
  entitlements  PlanEntitlement[]
  subscriptions CompanySubscription[]
}

model PlanPrice {
  id             String   @id @default(uuid())
  planId         String
  currency       String
  amount         Decimal  @db.Decimal(12, 2)
  intervalMonths Int      @default(1)
  active         Boolean  @default(true)
  plan           Plan     @relation(fields: [planId], references: [id])
}

model PlanEntitlement {
  id        String @id @default(uuid())
  planId    String
  key       String
  value     Json
  plan      Plan   @relation(fields: [planId], references: [id])

  @@unique([planId, key])
}

model CompanySubscription {
  id                     String             @id @default(uuid())
  companyId              Int                @unique
  planId                 String
  status                 SubscriptionStatus
  trialStartedAt         DateTime?
  trialEndsAt            DateTime?
  currentPeriodStart     DateTime?
  currentPeriodEnd       DateTime?
  graceEndsAt            DateTime?
  cancelAtPeriodEnd      Boolean            @default(false)
  canceledAt             DateTime?
  provider               BillingProvider?
  providerSubscriptionId String?            @unique
  createdAt              DateTime           @default(now())
  updatedAt              DateTime           @updatedAt
  company                Company            @relation(fields: [companyId], references: [id], onDelete: Restrict)
  plan                   Plan               @relation(fields: [planId], references: [id])

  @@index([status, trialEndsAt])
  @@index([status, currentPeriodEnd])
}
```

**Importante:** `companyId @unique` modela una única suscripción actual por empresa. Los períodos, pagos y eventos se almacenan aparte; no borrar ni sobrescribir su historia. Guardar *snapshot* del precio y moneda contratados en cada período o contrato, para que cambios futuros de `PlanPrice` no alteren cobros históricos. Si se necesita conservar múltiples contratos completos, evolucionar a `CompanySubscription` histórica con una referencia explícita al contrato vigente.

## 6. Alta de empresa y trial

### Flujo A: `companies.createCompany`

En la transacción existente que crea `Company` y `UserCompany`:

1. Resolver el plan de trial configurado (`PRO`).
2. Crear `Company`.
3. Crear membresía `OWNER`.
4. Crear `CompanySubscription` `TRIALING`, con `trialStartedAt` y `trialEndsAt` calculados en servidor.
5. Confirmar todo o revertir todo.

### Flujo B: registro autoservicio

El controlador `auth.register` **solo llama a `signUpSelfService` y responde que se envió la confirmación**. Antes de modificarlo, localizar la creación efectiva de `Company` tras confirmar el email. Extraer un servicio compartido `provisionCompanyWithTrial(tx, ...)` para que **ambos flujos** generen la misma suscripción de forma atómica e idempotente.

**Migración de empresas existentes:** no asignar trial indiscriminadamente a empresas de producción. Definir una estrategia explícita de *grandfathering* o plan inicial administrado, con fecha de activación y comunicación previa. Crear backfill controlado y verificable.

## 7. Entitlements y límites

Definir un servicio central:

```ts
type FeatureKey =
  | 'ROOM_MANAGEMENT'
  | 'PUBLIC_BOOKING'
  | 'OMNICHANNEL_INBOX'
  | 'AI_INBOX'
  | 'LANDING_BUILDER'
  | 'CUSTOM_DOMAIN';

type LimitKey = 'MAX_ROOMS' | 'MAX_USERS' | 'AI_MONTHLY_MESSAGES';

await assertSubscriptionAccess(companyId, 'WRITE_OPERATION');
await requireFeature(companyId, 'AI_INBOX');
await enforceLimit(companyId, 'MAX_ROOMS', { increment: 1 });
```

- Resolver el tenant a partir del contexto autenticado, **nunca de un `companyId` arbitrario del body**.
- Aplicar guardas en servicios/casos de uso, además de middlewares HTTP, para cubrir jobs, RPC y procesos internos.
- Verificar límites con transacciones y estrategia de concurrencia apropiada; un `count` seguido de `create` sin bloqueo permite sobrepasar cupos.
- Contar usuarios activos según `UserCompany.isActive`; contar habitaciones según `Room` y la política de baja lógica, si existe.
- En downgrade, conservar entidades existentes y bloquear nuevas altas hasta volver al límite; nunca eliminar habitaciones o usuarios automáticamente.
- Los endpoints públicos de reserva necesitan una política propia: permitir o bloquear nuevas reservas según estado, sin exponer datos privados ni romper la consulta de reservas ya existentes.
- Mantener un *allowlist* de operaciones accesibles en estado expirado: login, datos de cuenta, billing, soporte, exportación.
- Cachear entitlements solo con invalidación al cambiar plan/estado, o TTL corto; no permitir que cachés prolonguen acceso vencido.

## 8. Integración de cobros recurrentes

**Dos dominios financieros separados:**

```text
Huésped → Mercado Pago del alojamiento → Payment/Reservation actuales
Alojamiento → Mercado Pago de LAIXIA → BillingPayment/CompanySubscription nuevos
```

No usar `CompanyMpAccount` del hotel como destinatario del pago del SaaS. LAIXIA debe cobrar mediante su propia cuenta comercial y credenciales de billing.

**Diseño de proveedor:**

```ts
interface BillingProviderAdapter {
  createSubscription(input: CreateSubscriptionInput): Promise<ProviderSubscription>;
  getSubscription(externalId: string): Promise<ProviderSubscription>;
  cancelSubscription(externalId: string): Promise<void>;
  verifyWebhook(input: RawWebhookInput): Promise<VerifiedBillingEvent>;
}
```

Antes de implementar, verificar en la documentación y cuenta de Mercado Pago: modalidades de suscripción disponibles, autorización del pagador, monedas, periodicidad, eventos, cancelación, reintentos y capacidades de sandbox. **No asumir** que el checkout de reservas actual sirve para suscripciones.

**Flujo seguro:** selección de plan → creación de intención/contrato pendiente → autorización en proveedor → webhook verificado → consulta al proveedor si corresponde → actualización transaccional de estado, período y pago → auditoría. El redirect del navegador nunca activa por sí solo una suscripción.

**Idempotencia y consistencia:**
- Persistir identificador único del evento de proveedor, estado de procesamiento y errores.
- Verificar autenticidad del webhook y vinculación del contrato con `companyId` esperado.
- Evitar activar una suscripción por un pago de otra empresa o por monto/moneda inesperados.
- Tolerar duplicados, eventos fuera de orden y reintentos.
- Hacer conciliación periódica con el proveedor ante eventos perdidos.
- Mantener secretos y credenciales únicamente en backend; logs sin datos de tarjeta ni tokens.

## 9. Endpoints propuestos

| Método | Ruta | Acceso | Función |
|---|---|---|---|
| `GET` | `/api/billing/plans` | Público o autenticado | Planes disponibles y precios vigentes |
| `GET` | `/api/billing/subscription` | Miembro autorizado | Estado y entitlements de su empresa |
| `POST` | `/api/billing/checkout` | OWNER | Iniciar contratación o cambio de plan |
| `POST` | `/api/billing/cancel` | OWNER | Cancelación al fin de período |
| `POST` | `/api/billing/reactivate` | OWNER | Revertir cancelación si proveedor lo permite |
| `GET` | `/api/billing/payments` | OWNER | Historial de pagos del SaaS |
| `POST` | `/api/webhooks/billing/mercadopago` | Proveedor, firma verificada | Recibir eventos externos |

Mantener el formato de respuesta `{ data }` / `{ error }` que ya utiliza LAIXIA. Validar entradas con Zod y documentar en Swagger. No permitir que el frontend envíe un precio arbitrario; el backend resuelve `planPriceId` válido.

## 10. Frontend

- **Onboarding:** aviso claro de 14 días de prueba, fecha exacta de vencimiento y límites del trial.
- **Configuración → Suscripción y facturación:** plan, estado, días restantes, uso de límites, pagos y gestión de renovación.
- **Selector de planes:** comparación Starter/Pro/Business y CTA de contratación.
- **Avisos:** a 7, 3 y 1 días del fin del trial; avisos de cobro rechazado y gracia.
- **Gating visual:** deshabilitar acciones con explicación y CTA para upgrade; nunca depender de esto como control de seguridad.
- **Estado expirado:** permitir acceso a billing, soporte y exportación sin permitir nuevas operaciones restringidas.
- **Accesibilidad:** mensajes concretos, no solo colores, y manejo de errores de checkout.

## 11. Jobs y notificaciones

La autorización **no debe depender de un cron**: calcular el acceso efectivo usando fechas en cada operación protegida. Un proceso programado realiza tareas secundarias:

- Notificaciones de trial y vencimiento por Resend.
- Conciliación de pagos y suscripciones con Mercado Pago.
- Reintentos controlados de webhooks fallidos.
- Actualización de estados materializados y métricas.
- Alertas operativas sobre cobros inconsistentes.

Reutilizar patrones de outbox ya presentes donde resulte apropiado; registrar claves de deduplicación para evitar múltiples correos por el mismo evento.

## 12. Seguridad y multi-tenancy

- La suscripción y sus consumos deben estar siempre asociados a `companyId` del contexto autenticado.
- Solo `OWNER` puede contratar, cancelar o consultar información financiera sensible; verificar la política exacta para `ADMIN`.
- Los eventos del proveedor no aceptan `companyId` del cliente como fuente de verdad; resolverlo desde el contrato persistido.
- Mantener separadas credenciales de cobro SaaS y OAuth/cuentas Mercado Pago de los hoteles.
- Controlar permisos en todas las rutas nuevas, incluidos endpoints de exportación.
- Proteger endpoints públicos contra abuso y evitar exposición de entitlements internos.
- Guardar historial de transiciones, actor, fecha y origen de la acción.
- Considerar RGPD/ley local aplicable, retención de datos y condiciones de servicio antes del lanzamiento.

## 13. Roadmap por entregables

### Fase 0 — Auditoría y decisiones
- [ ] Localizar provisioning real tras confirmación de email.
- [ ] Revisar middleware multi-tenant y rutas de escritura.
- [ ] Validar API de suscripciones disponible en Mercado Pago.
- [ ] Definir precios, cuotas, gracia, downgrade y política de datos.
- [ ] Definir tratamiento de empresas existentes.

**Criterio de salida:** diseño revisado y flujos de alta identificados.

### Fase 1 — Persistencia y trial
- [ ] Crear enums y modelos Prisma de billing.
- [ ] Crear migración aditiva y seed idempotente de planes.
- [ ] Agregar relaciones a `Company`.
- [ ] Integrar `provisionCompanyWithTrial` en **todos** los flujos de creación.
- [ ] Crear consulta de estado efectivo de trial.
- [ ] Implementar backfill explícito para empresas existentes.
- [ ] Pruebas de creación atómica y reintentos.

**Criterio de salida:** toda empresa nueva elegible tiene exactamente un trial de 14 días.

### Fase 2 — Autorización y límites
- [ ] Implementar `EntitlementsService`.
- [ ] Añadir guards de suscripción a servicios protegidos.
- [ ] Aplicar límites de habitaciones y usuarios con concurrencia segura.
- [ ] Definir operaciones permitidas tras vencimiento.
- [ ] Agregar pruebas de aislamiento entre empresas.

**Criterio de salida:** no se pueden eludir límites por API ni cruzar tenants.

### Fase 3 — Facturación recurrente
- [ ] Implementar adapter de proveedor.
- [ ] Configurar cuenta propia de LAIXIA.
- [ ] Implementar alta, confirmación, renovación y cancelación.
- [ ] Implementar webhook verificado e idempotente.
- [ ] Registrar pagos, períodos y eventos.
- [ ] Conciliación y manejo de `PAST_DUE`.

**Criterio de salida:** pagos reales/sandbox cambian acceso correctamente sin intervención manual.

### Fase 4 — UI y comunicaciones
- [ ] Página de planes.
- [ ] Pantalla de suscripción y facturación.
- [ ] Banners y estados de trial/gracia/vencimiento.
- [ ] Emails de recordatorio con Resend.
- [ ] Upgrade/downgrade según política aprobada.

**Criterio de salida:** OWNER puede gestionar su suscripción de punta a punta.

### Fase 5 — Testing y lanzamiento
- [ ] Tests unitarios de máquina de estados.
- [ ] Tests de integración de transacciones y webhooks.
- [ ] Tests E2E de trial → expiración → pago → renovación → cancelación.
- [ ] Tests de concurrencia para límites.
- [ ] Simular caídas del proveedor y eventos fuera de orden.
- [ ] Desplegar a testing (`develop`) con feature flag.
- [ ] Preparar rollback, observabilidad y soporte.
- [ ] Promover a `main` y AWS tras validación.

**Criterio de salida:** operación observable, reversible y sin afectar reservas existentes.

## 14. Casos de prueba imprescindibles

1. Empresa nueva recibe exactamente 14 días; usuario existente crea otra empresa y recibe tratamiento conforme a política de elegibilidad.
2. Doble solicitud concurrente de creación no duplica suscripción.
3. A los 13 días y 23:59:59, trial válido; en `trialEndsAt`, acceso de escritura restringido.
4. Empresa A no puede consultar ni modificar la suscripción de B.
5. Dos altas simultáneas no superan `MAX_ROOMS`.
6. Downgrade con más habitaciones de las permitidas conserva datos, pero impide nuevas altas.
7. Checkout abandonado no activa plan.
8. Webhook duplicado no duplica pagos ni períodos.
9. Webhook inválido o de otro contrato se rechaza.
10. Evento de renovación tardío se concilia sin conceder períodos incorrectos.
11. Cancelación al fin de período conserva acceso hasta la fecha pagada.
12. Caída de Mercado Pago no afecta reservas ni pagos de huéspedes.
13. Empresa existente no recibe bloqueo inesperado por desplegar la migración.

## 15. Despliegue y rollback

- **Primero migraciones aditivas**, sin modificar contratos de API existentes.
- Activar creación de trials con *feature flag* después de migrar y sembrar planes.
- Habilitar guards inicialmente en modo observación para detectar falsos bloqueos.
- Activar enforcement en testing, luego en producción por etapas.
- Monitorear errores de checkout, webhooks pendientes, empresas expiradas y denegaciones de acceso.
- Rollback lógico: desactivar enforcement y checkout con flags; **no** revertir a ciegas migraciones que ya contienen pagos.

## 16. Métricas para el negocio

- Trials iniciados y activados.
- Conversión trial → pago.
- Tiempo hasta primera reserva y primer uso de funciones Pro.
- MRR/ARR, ingresos cobrados, churn y pagos fallidos.
- Distribución por plan y uso de límites.
- Costo por empresa: infraestructura, IA, emails, almacenamiento y comisiones.
- Incidentes de webhooks, reintentos y diferencias de conciliación.

## 17. Preguntas pendientes antes de implementar

1. ¿Precios en ARS, USD o ambos? ¿Ajustes periódicos e impuestos?
2. ¿La prueba Pro incluye IA? ¿Qué cuota exacta y por qué unidad?
3. ¿Cuántos días de gracia después de un pago fallido?
4. ¿Qué operaciones públicas siguen funcionando cuando una empresa vence?
5. ¿Qué política se aplica a empresas existentes en producción?
6. ¿Cómo se prorratean upgrades y downgrades?
7. ¿Mercado Pago cubre todos los escenarios de recurrencia deseados en la cuenta de LAIXIA?
8. ¿Qué reglas de retención y exportación de datos se ofrecerán?

## 18. Primer PR sugerido

**Título:** `feat(billing): add subscription plans and company trial foundation`

**Alcance limitado:** modelos Prisma, migración, seed de planes, servicio de creación de trial y lectura de estado. Sin integración de pagos, sin bloqueo de empresas existentes y sin cambios a la lógica de reservas. Incluir pruebas de atomicidad y una nota de migración para testing y producción.

---

**Nota:** este documento combina hechos verificados del repositorio con una propuesta de diseño. Los puntos marcados como pendientes requieren inspección adicional o decisión comercial. No se han realizado cambios en GitHub ni en la infraestructura.


---

## 19. Ampliación del modelo de negocio — versión 2.0

Esta sección amplía las anteriores y **prevalece cuando haya diferencias de alcance**. La prioridad sigue siendo un MVP pequeño y verificable; el objetivo es evitar bloquear la evolución comercial.

### 19.1 Fuentes de ingresos posibles

| Modelo | Cómo se cobra | Público objetivo | Prioridad |
|---|---|---|---|
| Suscripción base | Mensual, con opción anual más adelante | Posadas, hostels, alojamientos chicos | **MVP** |
| Add-ons | Cargo recurrente por IA, inbox, landing/dominio | Clientes que requieren funciones avanzadas | Diseño ahora, venta en fase posterior |
| Onboarding asistido | Pago único por configuración, importación y capacitación | Propietarios con poca disponibilidad técnica | Comercial temprano; automatización posterior |
| Comisión por reserva | % o monto fijo por reserva elegible y verificable | Clientes que prefieren bajo costo fijo | Experimento futuro, no activado por defecto |
| Plan Agencia | Suscripción por cartera, empresas incluidas o unidades administradas | Administradores de múltiples alojamientos | Fase posterior |
| White label | Licencia recurrente + configuración + posibles cargos por cliente | Agencias y revendedores | Fase posterior |
| Licencia dedicada | Contrato, despliegue y mantenimiento individual | Clientes empresariales | Solo bajo demanda |

**Recomendación:** comenzar con suscripción + onboarding opcional. Agregar add-ons cuando existan límites de uso y costos medibles. Evitar comisiones por reservas hasta poder atribuir, conciliar, disputar y facturar eventos con seguridad.

### 19.2 Principios de monetización

- El precio de LAIXIA **no debe depender del precio cobrado al huésped**, salvo que se active explícitamente un producto basado en comisiones.
- Las reservas cargadas manualmente, importadas o canceladas no generan automáticamente comisiones.
- Un add-on no altera el historial de reservas ni la propiedad de los datos.
- La cancelación o falta de pago no debe borrar información; se aplican restricciones graduales y acceso a exportación.
- Definir condiciones de uso y reglas de facturación antes de comercializar cada modalidad.

## 20. Catálogo comercial y precios

### 20.1 Productos facturables

1. **Plan base:** Starter / Pro / Business (o nombres definitivos por validar).
2. **Add-ons recurrentes:** IA, bandeja omnicanal, landing publicada, dominio propio, almacenamiento extra o límites adicionales, si el costo lo justifica.
3. **Cargos únicos:** implementación, migración de datos, capacitación, diseño personalizado.
4. **Servicios variables:** comisiones por reservas elegibles, solo con acuerdo comercial expreso.
5. **Contratos especiales:** Agencia, white label, instalación dedicada.

Un cliente puede contratar un plan base más cero o más add-ons y uno o más servicios puntuales. Los productos y sus precios deben tener **versiones históricas** para que los cambios de catálogo no reescriban facturas antiguas.

### 20.2 Política de precios

- Moneda y región configurables por lista de precios; empezar por ARS si el mercado inicial es Argentina.
- Guardar importes monetarios con `Decimal`, moneda ISO y precisión apropiada; nunca `float` para liquidaciones.
- Precios ilustrativos para investigación comercial: Starter ARS 15.000/mes, Pro ARS 30.000/mes, Business ARS 55.000/mes. **No son precios validados ni definitivos**.
- Descuento anual, impuestos, promociones, prorrateos y cambios de precio requieren reglas explícitas antes de habilitarse.
- Separar precio publicado, precio contratado, impuestos y monto efectivamente cobrado.

## 21. Arquitectura objetivo de facturación

### 21.1 Separar empresa operativa de pagador

Actualmente `Company` es el tenant operativo. La evolución propuesta introduce **`BillingAccount`** como entidad que contrata y paga, sin reemplazar `Company` ni `UserCompany`.

```text
User ── UserCompany ── Company (tenant operativo)
                              │
                              └── BillingAccountCompany ── BillingAccount
                                                            │
                                                            ├── Subscription
                                                            │    ├── SubscriptionItem ── ProductPrice
                                                            │    └── SubscriptionCompany (cobertura)
                                                            ├── Invoice ── InvoiceLine
                                                            ├── BillingPayment
                                                            └── BillingWebhookEvent
```

**MVP:** una `BillingAccount` por `Company`, una suscripción base, sin pantalla multiempresa de billing. **Agencia:** una cuenta pagadora cubre varias empresas, con autorización y asignación explícita. Evitar inferir permisos operativos a partir de la relación de facturación: pagar por un hotel **no da acceso a sus reservas**.

### 21.2 Entidades recomendadas

| Entidad | Responsabilidad |
|---|---|
| `BillingAccount` | Titular de facturación, datos fiscales, moneda y estado |
| `BillingAccountCompany` | Relación explícita entre pagador y empresas cubiertas |
| `BillingAccountMember` (futuro) | Usuarios autorizados a administrar facturación, sin permisos automáticos sobre hoteles |
| `BillingProduct` | PLAN, ADDON, SERVICE, USAGE, AGENCY, WHITE_LABEL |
| `ProductPrice` | Precio versionado por producto, moneda, periodicidad y vigencia |
| `Subscription` | Contrato recurrente con período, estado, proveedor e identificadores externos |
| `SubscriptionItem` | Líneas recurrentes: plan base, add-ons y cantidades |
| `SubscriptionCompany` | Empresas cubiertas por una suscripción; habilitar en Agencia |
| `SubscriptionEvent` | Auditoría inmutable de transiciones |
| `Invoice` / `InvoiceLine` | Comprobante comercial y líneas con snapshots de precio/impuesto |
| `BillingPayment` | Intentos, acreditaciones, reembolsos y conciliación |
| `BillingWebhookEvent` | Idempotencia de eventos del proveedor |
| `UsageRecord` | Uso medible y atribuible por tenant/período |
| `CommissionRule` / `CommissionLedger` (futuro) | Reglas y asientos de comisión por reservas elegibles |
| `OnboardingOrder` (opcional) | Servicio único de implementación y su seguimiento |

**Compatibilidad con secciones 5 y 6:** los modelos `Plan`, `PlanPrice`, `PlanFeature` y `CompanySubscription` allí expuestos son un **esqueleto válido para el MVP**, pero para evitar una migración compleja se recomienda adoptar `BillingAccount` y `SubscriptionItem` desde la primera migración, manteniendo una sola empresa por pagador al principio. No crear simultáneamente dos sistemas de suscripción activos. El nombre definitivo de los modelos debe elegirse antes del primer PR.

### 21.3 Invariantes de datos

- Solo una suscripción base efectiva por empresa y período; los add-ons son ítems, no segundas suscripciones base.
- Una empresa no puede recibir dos planes base incompatibles por cobertura directa y por Agencia.
- Los `providerEventId` y `providerPaymentId` deben tener restricciones únicas dentro del proveedor/ámbito correcto.
- Los precios históricos se copian a líneas de factura o snapshots contractuales.
- Cambiar el pagador de una empresa requiere flujo explícito, auditoría y manejo de períodos solapados.
- Los `companyId` siguen siendo `Int`, según el Prisma inspeccionado.
- Usar transacciones cortas para escrituras relacionadas; **nunca** llamar al proveedor de pagos dentro de una transacción Prisma.

## 22. Trial, upgrades y add-ons

### 22.1 Prueba gratis de 14 días

- Iniciar el trial al **crear realmente la empresa**, no al enviar el email de registro.
- Registrar `trialStartedAt`, `trialEndsAt`, `trialConsumedAt` o un historial equivalente.
- No reiniciar el trial al cambiar de plan, de dueño, de email o de pagador.
- En Agencia, impedir que vincular una empresa existente a una nueva cuenta pagadora reactive la prueba.
- Calcular el estado efectivo por fecha en el backend; un cron sirve para avisos y reconciliación, no como única fuente de expiración.

### 22.2 Cambios de plan

- **Upgrade:** elegir entre activación inmediata con prorrateo explícito o activación al siguiente período; MVP puede optar por siguiente período para simplificar.
- **Downgrade:** programar para fin del período. Si excede límites (habitaciones/usuarios), bloquear nuevas altas sin borrar recursos existentes.
- **Add-on:** habilitar solo cuando la contratación y el estado de cobro lo permitan; controlar cuotas y consumo.
- **Cancelación:** conservar acceso hasta el fin del período pagado, salvo condiciones contractuales especiales.
- **Falla de pago:** estado `PAST_DUE`, reintentos y período de gracia configurables; no confundir con pago rechazado de una reserva.

### 22.3 Límites de IA y recursos variables

Definir cuotas por período, costos máximos y medidas antiabuso. El acceso a un add-on de IA no implica uso ilimitado. Si un módulo depende de terceros (Meta, Gemini, dominio o email), separar su disponibilidad técnica de la autorización comercial.

## 23. Comisiones por reservas: diseño opcional

Este modelo requiere reglas mucho más estrictas que una suscripción:

1. Definir qué cuenta como **reserva elegible**: origen, confirmación, cobro, cancelación, reembolso y no-show.
2. Registrar un asiento inmutable (`CommissionLedger`) por evento facturable con `reservationId`, `companyId`, base, tasa, moneda y estado.
3. Aplicar claves de idempotencia para no cobrar dos veces la misma reserva.
4. Gestionar ajustes por cancelaciones y reembolsos mediante asientos compensatorios.
5. Separar las comisiones de LAIXIA de los pagos del huésped al hotel; **no asumir split payments** ni retención automática de fondos.
6. Conciliar y facturar las comisiones por período; definir disputas y auditoría.
7. Activar el modelo únicamente tras validar implicaciones fiscales, contractuales y capacidades reales del proveedor.

**Decisión de producto:** no incluir comisiones por defecto en el MVP. Evaluarlas como alternativa para ciertos clientes o canal de adquisición, con pruebas controladas.

## 24. Plan Agencia y white label

### 24.1 Plan Agencia

- Un `BillingAccount` paga por varias `Company`.
- Facturación consolidada y permisos de billing separados de los roles operativos.
- Límites por cantidad de empresas, habitaciones agregadas o unidades contratadas.
- La asociación/desasociación de una empresa no borra sus reservas ni altera su `companyId`.
- Resolver conflictos cuando un hotel ya tiene suscripción individual activa.
- Crear un panel de cartera y coberturas antes de comercializarlo.

### 24.2 White label

- `BrandingProfile` por cuenta/cliente con logo, colores, textos, dominios y marca.
- Definir si la marca blanca incluye portal de clientes, landing, emails y URLs de acceso.
- Resolver aislamiento de marca y dominios, certificados, verificación de propiedad y soporte.
- Contrato de reventa, responsabilidad de datos, términos de uso y nivel de soporte.
- No prometer aislamiento físico de infraestructura: el multi-tenant lógico actual no equivale a despliegue dedicado.

### 24.3 Licencia dedicada

Es un producto **de servicios empresariales**, no una simple casilla de `Plan`. Exige contrato, alcance, infraestructura, backups, actualizaciones, monitoreo y política de soporte propia. No priorizar para el lanzamiento.

## 25. API, UI y procesos adicionales

### API sugerida (fase posterior)

```text
GET    /api/billing/catalog
GET    /api/billing/account
GET    /api/billing/subscription
POST   /api/billing/subscription/change-plan
POST   /api/billing/subscription/items
DELETE /api/billing/subscription/items/:itemId
GET    /api/billing/invoices
POST   /api/billing/onboarding-orders
GET    /api/billing/agency/companies
POST   /api/billing/agency/companies
DELETE /api/billing/agency/companies/:companyId
```

Mantener rutas separadas para webhooks de **reservas** y de **facturación SaaS**. La autorización de estas rutas debe validar el rol de billing, la empresa y la cuenta pagadora; jamás confiar en `billingAccountId` enviado por el cliente.

### UI sugerida

- Pantalla de precios y comparación de planes.
- Trial: días restantes, fecha exacta de vencimiento y CTA de contratación.
- Suscripción: plan, renovación, cancelación, método de pago y facturas.
- Catálogo de add-ons con precio y cuota de uso.
- Onboarding asistido como servicio opcional.
- Agencia: empresas cubiertas, consumo consolidado y roles de facturación.
- White label: branding y dominio solo cuando la infraestructura esté lista.

### Eventos y jobs

- Eventos: `trial_started`, `trial_expiring`, `trial_expired`, `subscription_activated`, `renewal_failed`, `subscription_canceled`, `addon_activated`, `company_attached`, `invoice_issued`.
- Jobs: recordatorios de trial, reintentos, conciliación de pagos, agregación de uso y avisos de exceso de cuotas.
- Idempotencia y outbox cuando una acción de base de datos requiera enviar comunicaciones externas.

## 26. Roadmap actualizado y decisiones abiertas

| Etapa | Entregable | Alcance |
|---|---|---|
| 0 | Auditoría del código y decisiones de catálogo | Identificar provisioning real, rutas protegidas y capacidades de MP |
| 1 | **MVP de trial** | `BillingAccount` 1:1, plan base, suscripción, eventos, trial 14 días |
| 2 | Entitlements | Límites backend y acceso de solo lectura al expirar |
| 3 | Cobro recurrente | Checkout, webhooks, conciliación y renovación |
| 4 | Panel de billing | Precios, estado, pago, cancelación, recordatorios |
| 5 | QA y lanzamiento | Migraciones, pruebas multi-tenant, despliegue controlado |
| 6 | Add-ons y onboarding | Ítems recurrentes, cuotas y servicios de pago único |
| 7 | Agencia | Pagador multiempresa, coberturas y facturación consolidada |
| 8 | Comisión por reserva (experimental) | Ledger, conciliación, contratos y disputas |
| 9 | White label / dedicada | Branding, dominios, contratos e infraestructura |

### Decisiones que conviene cerrar antes de programar

- Mercado objetivo inicial: alojamientos pequeños (por ejemplo, hasta 20 habitaciones) o también hoteles grandes.
- Precios, límites y qué incluye cada plan; separar funciones base de add-ons.
- ¿Trial Pro completo o con cuotas de IA más acotadas?
- ¿Cobro inmediato o al próximo período para upgrades? ¿Cuánto dura la gracia por mora?
- ¿Una empresa por cuenta pagadora en MVP, con migración futura a multiempresa, o crear desde ahora la tabla puente?
- ¿El servicio de onboarding se factura manualmente al principio?
- ¿Cuándo y con qué reglas se considera facturable una reserva para una comisión?
- Verificar en la cuenta real de LAIXIA las APIs, restricciones y condiciones de cobro recurrente de Mercado Pago.

### Criterio de aceptación para el primer PR

El primer PR **no** implementa pagos, comisiones, white label ni Agencia. Debe poder:
- Crear una empresa y su trial en una misma operación consistente.
- Registrar cuenta pagadora y suscripción sin duplicados.
- Calcular `trialEndsAt` correctamente.
- Exponer estado efectivo y días restantes.
- Evitar reinicios de prueba por reintentos.
- Migrar empresas existentes con una política explícita, sin asignar pruebas retroactivas accidentalmente.
- Ejecutar tests de aislamiento entre empresas y de expiración temporal.

---

**Resumen de alcance:** diseñar para monetización híbrida; lanzar con suscripción simple y 14 días de prueba. La flexibilidad de facturación no debe retrasar el MVP ni debilitar el aislamiento multi-tenant.

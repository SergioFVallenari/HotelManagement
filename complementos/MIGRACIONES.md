# Migraciones en desarrollo y producción

## Qué base usa Prisma

`prisma.config.ts` carga `.env` y usa `DIRECT_URL` con prioridad sobre
`DATABASE_URL`. En Supabase, la CLI necesita el pooler de sesión (puerto 5432),
no el transaccional (6543).

- `.env`: proyecto de Supabase de **desarrollo**. Ambas URLs deben apuntar al mismo proyecto.
- `.env.production`: proyecto de **producción**. No se carga automáticamente al ejecutar Prisma.
- Las variables ya exportadas en la terminal tienen prioridad sobre los archivos de entorno.

El host del pooler puede ser el mismo para varios proyectos. Para identificar el
proyecto también hay que comprobar el usuario `postgres.<project-ref>`, sin publicar
la URL completa ni su contraseña.

## Desarrollo

Desde `backend/`:

```bash
pnpm exec prisma migrate status
pnpm exec prisma migrate dev
pnpm prisma:generate
```

`migrate dev` reproduce todo el historial en una base temporal llamada *shadow*.
Aunque la base de desarrollo sea Supabase, esa base temporal no incluye sus
esquemas, funciones ni publicaciones.

Las migraciones específicas de Supabase comprueban los objetos que necesitan:

- `20261016120000_enable_rls`: `_prisma_migrations` puede no existir en la shadow.
- `20261019130000_realtime_authorization`: omite la policy si no existe `realtime.messages`.
- `20261019140000_realtime_postgres_changes`: omite el alta en la publicación si no
  existe `supabase_realtime`, y las policies si falta el rol `authenticated`.
- `20261019150000_channel_realtime_grants`: concede permisos solo si existe `authenticated`.
- `20261019160000_public_schema_usage`: concede USAGE solo a los roles existentes.

No crean imitaciones de los objetos de Supabase. Cuando están presentes, se aplican
las mismas policies y permisos que antes; los errores reales de permisos no se ocultan.

Si solo se necesitan aplicar migraciones ya creadas, también se puede usar
`pnpm prisma:deploy` en desarrollo: no utiliza shadow ni genera migraciones nuevas.

## Historial ya aplicado: checksums

Los guards cambian el contenido de migraciones históricas. Una base que ya las
aplicó puede conservar sus checksums anteriores y `migrate dev` puede pedir un reset.
**No aceptar ese reset si se quieren conservar los datos.**

Antes de cualquier conciliación, hacer un backup y revisar cada base por separado:

1. Comparar los archivos anteriores con los actuales. La diferencia autorizada es
   únicamente omitir operaciones sobre objetos de Supabase ausentes en la shadow.
2. Consultar el historial, sin modificarlo:

   ```sql
   SELECT migration_name, checksum, finished_at, rolled_back_at
   FROM public."_prisma_migrations"
   WHERE migration_name IN (
     '20261016120000_enable_rls',
     '20261019130000_realtime_authorization',
     '20261019140000_realtime_postgres_changes',
     '20261019150000_channel_realtime_grants',
     '20261019160000_public_schema_usage'
   )
   ORDER BY migration_name;
   ```

3. Verificar que las migraciones estén finalizadas, que sus checksums correspondan
   a los archivos históricos conocidos y que las policies, publicación y permisos
   estén efectivamente aplicados en Supabase.
4. Solo después de esa revisión, conciliar el checksum de cada fila exitosa con el
   SHA-256 del archivo revisado, manteniendo intactos nombre, fechas y pasos aplicados.
   No actualizar checksums desconocidos, filas fallidas ni todo el historial en bloque.
   Tener en cuenta las diferencias LF/CRLF al comparar archivos de Windows y Linux.

No usar `migrate resolve --applied` para corregir checksums de migraciones ya exitosas:
no es su función. Un P3006 de la shadow tampoco demuestra que la migración esté
fallida en la base real. Ningún cambio de historial se hace automáticamente aquí.

### Conciliación de desarrollo del 2026-11-05

Se verificó que el destino de `.env` fuera distinto del de `.env.production`.
Los cinco checksums anteriores correspondían a los archivos del commit `25b5b89`
(contemplando LF/CRLF). Los archivos actuales coincidían con los guards revisados
del commit `6125bb6`; las policies, RLS, publicación y grants estaban aplicados.
Con backup previo del esquema `public` y sus datos, se actualizaron únicamente
esos cinco checksums en una transacción, sin cambiar fechas, pasos ni otras filas.
No se conciliaron filas fallidas o revertidas, ni se modificó producción.

El backup y las auditorías anterior/posterior están en el directorio privado
`.git/opencode-backups/migration-outbox-2026-11-05T15-05-26-046Z/` de este checkout.
`public-before.dump` es un archivo de pg_dump custom, legible por pg_restore;
no incluye los datos de los esquemas administrados `auth` y `realtime`. No
publicar este directorio: contiene datos de la aplicación.

La generación con `migrate dev --create-only` agotó el tiempo esperando la shadow.
Para no resetear ni alterar el entorno de Supabase, se obtuvo el SQL con:

```bash
pnpm exec prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script
```

Tras comprobar que solo creaba los dos enums, la tabla y los índices del outbox,
se guardó `20261105150000_add_notification_outbox/migration.sql`, con RLS y una
transacción explícita. Se aplicó con `migrate deploy` y se regeneró el cliente.
La comparación posterior no detectó diferencias con el schema y los conteos de
las tablas anteriores se conservaron. No usar este procedimiento para ignorar
drift desconocido: antes de generar desde una base real se debe revisar su estado
contra el historial. El problema de espera de la shadow queda separado de la
conciliación; si persiste, revisar una shadow de desarrollo dedicada, nunca usar
como shadow la base que contiene los datos.

## Producción

Usar el despliegue del proyecto o cargar explícitamente el entorno de producción.
Para consultar el estado desde `backend/` con Node 22 o superior:

```bash
node --env-file=.env.production node_modules/prisma/build/index.js migrate status
```

Una vez revisados el destino y las migraciones pendientes, el comando de aplicación
es `migrate deploy`, nunca `migrate dev` ni `migrate reset`. La conciliación de
checksums, si corresponde, requiere la misma revisión independiente que en desarrollo.

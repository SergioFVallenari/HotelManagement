# Laixia — Branch e identidad visual

Referencia de los colores definidos en el código del proyecto al **13 de noviembre de 2026**. No es una propuesta de rediseño.

## Branch

Branch activo al generar este documento:

```text
feat/billing-trial-foundation
```

El nombre es una foto del momento; para consultar la rama actual:

```bash
git branch --show-current
```

## Marca

- **Nombre visible:** Laixia.
- **Descripción en la navegación:** Gestión hotelera.
- **Identidad visual del panel:** violetas, fondos azul noche en modo oscuro y superficies claras en modo claro.
- **Tipografía del panel:** Inter, con alternativas Segoe UI, system-ui y sans-serif.
- **Símbolo del panel:** letra `L` blanca sobre un recuadro violeta `#7665E8`.

Fuentes: `frontend/src/components/Layout.tsx` y `frontend/src/crmTheme.css`.

## Panel de gestión: tema oscuro

Definido en `.crm-theme` dentro de `frontend/src/crmTheme.css`.

| Uso | Variable | Color |
| --- | --- | --- |
| Principal: enlaces y destacados | `--gh-primary` | `#B49AFF` |
| Principal al pasar el cursor | `--gh-primary-hover` | `#CBB7FF` |
| Principal activo | `--gh-primary-active` | `#9574EB` |
| Botón principal | `--crm-button` | `#7650C7` |
| Botón al pasar el cursor | `--crm-button-hover` | `#6842B8` |
| Botón activo | `--crm-button-active` | `#5C36A8` |
| Fondo de página | `--gh-page-bg` | `#0B1020` |
| Superficies y tarjetas | `--gh-surface` | `#141A2C` |
| Superficie secundaria | `--gh-surface-muted` | `#1B2135` |
| Bordes | `--gh-border` | `#30374E` |
| Texto principal | `--gh-text` | `#EDF0FA` |
| Texto secundario | `--gh-text-muted` | `#A3AEC5` |
| Texto deshabilitado | `--gh-text-disabled` | `#8490AA` |
| Acento turquesa | `--crm-cyan` | `#5DDBD5` |
| Acento azul | `--crm-blue` | `#7EAAFA` |

Detalles con reglas específicas: la barra lateral usa fondo `#101425`, texto `#C3C8D7` y texto atenuado `#78829F`; el elemento activo usa fondo `#302C55`. La barra superior usa `#12182A`.

## Panel de gestión: tema claro

Definido en `.crm-theme[data-bs-theme='light']` dentro de `frontend/src/crmTheme.css`.

| Uso | Variable | Color |
| --- | --- | --- |
| Principal y botón principal | `--gh-primary` / `--crm-button` | `#7665E8` |
| Principal y botón al pasar el cursor | `--gh-primary-hover` / `--crm-button-hover` | `#5542C3` |
| Principal y botón activos | `--gh-primary-active` / `--crm-button-active` | `#4735AD` |
| Fondo de página | `--gh-page-bg` | `#F5F6FA` |
| Superficies y tarjetas | `--gh-surface` | `#FFFFFF` |
| Superficie secundaria | `--gh-surface-muted` | `#ECE8FF` |
| Bordes | `--gh-border` | `#E7EAF1` |
| Texto principal | `--gh-text` | `#101425` |
| Texto secundario | `--gh-text-muted` | `#78829A` |
| Texto deshabilitado | `--gh-text-disabled` | `#A3A8BA` |
| Acento verde | `--crm-cyan` | `#17856B` |
| Acento azul | `--crm-blue` | `#4D74CE` |

La barra lateral mantiene su estilo oscuro mediante reglas específicas, aunque el tema claro declare variables de sidebar claras.

### Colores semánticos del panel

Equivalencias HEX de las variables RGB de Bootstrap personalizadas en `crmTheme.css`. Los fondos suaves y bordes de alertas tienen variantes propias en ese archivo.

| Estado | Oscuro | Claro |
| --- | --- | --- |
| Éxito | `#5DDBB5` | `#197D5F` |
| Error / peligro | `#FF91A6` | `#B83953` |
| Advertencia | `#F2C973` | `#966914` |
| Información | `#5DDBD5` | `#168B89` |

## Login y selección de empresa

Fuente: `frontend/src/pages/LoginPage.css`.

| Uso | Color |
| --- | --- |
| Fondo general | `#121326` |
| Degradado del panel | `#111426` → `#151329` |
| Símbolo de marca | `#8C69ED` |
| Degradado del botón de ingreso | `#7952E7` → `#754DE1` |
| Fondo de campos | `#232238` |
| Bordes de campos | `#3C3755` |
| Borde de foco | `#9879EF` |
| Texto principal | `#F8F8FC` |
| Texto secundario | `#C1BDD5` |
| Enlace de registro | `#C4AFFF` |
| Texto legal | `#9690AD` |

## Páginas públicas: tema predeterminado

Fuente: `DEFAULT_BOOKING_THEME` en `frontend/src/lib/bookingTheme.ts`. Estos valores pueden personalizarse por hotel mediante `bookingTheme`; no representan necesariamente los colores configurados por cada empresa.

| Uso | Campo | Color |
| --- | --- | --- |
| Botones y acciones principales | `primary` | `#7650C7` |
| Detalles e iconos | `secondary` | `#B49AFF` |
| Acentos y destacados | `accent` | `#5DDBD5` |
| Texto | `text` | `#EDF0FA` |
| Fondo principal | `background` | `#0B1020` |
| Fondo superior | `backgroundTop` | `#0B1020` |
| Formularios y tarjetas | `surface` | `#141929` |
| Encabezado | `headerSurface` | `#141929` |

## Paleta base anterior que todavía existe

`frontend/src/index.css` define una base azul petróleo. El panel la sobrescribe con `crmTheme.css`; no debe confundirse con la identidad violeta actual. Todavía hay referencias explícitas a esta paleta en `frontend/src/pages/ConfirmEmail.tsx`.

| Variable | Color |
| --- | --- |
| `--gh-100` | `#DAE4E7` |
| `--gh-200` | `#B5C9D0` |
| `--gh-300` | `#84A6B0` |
| `--gh-400` | `#528290` |
| `--gh-500` | `#084C61` |
| `--gh-600` | `#063D4E` |
| `--gh-700` | `#052E3A` |
| `--gh-800` | `#031E27` |
| `--gh-900` | `#020F13` |

## Criterio para mantener la identidad

- En el panel, reutilizar los tokens `--gh-*` y `--crm-*` en lugar de fijar colores nuevos.
- Distinguir el violeta de enlaces del violeta de botones: en oscuro son distintos.
- En páginas públicas, respetar los tokens `--booking-*` generados desde la configuración del hotel.
- Para nuevos componentes del panel, no tomar la paleta azul petróleo de `index.css` como referencia principal.
- Consultar los archivos fuente para variantes específicas de componentes; las tablas resumen los colores principales, no cada valor de CSS.

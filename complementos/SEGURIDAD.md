# Endurecimiento HTTP

## Cambios preparados (sin desplegar)

- Todas las escrituras requieren `X-GH-CSRF: 1`. El valor no es secreto: una web
  externa no puede enviarlo sin superar un preflight CORS. Además, un `Origin`
  presente debe coincidir exactamente con `CORS_ORIGINS`; `null` se rechaza.
- Login, selección de empresa, registro y logout también están protegidos.
- Las únicas excepciones son los POST de `/api/mp/webhook`,
  `/api/integrations/instagram/webhook` y `/api/public/booking/:token[/receipt]`.
  Conservan sus firmas, tokens opacos y límites propios. Los callbacks OAuth y
  demás GET no cambian.
- El frontend, Swagger, los E2E y el helper del bench envían la cabecera.
- Registro y reenvío comparten un límite de 5 peticiones cada 15 minutos por IP.
- El backend deshabilita `X-Powered-By`, agrega `nosniff`, anti-framing y política
  de referrer. Todas sus respuestas, incluidos errores, llevan `Cache-Control:
  no-store`; HSTS se agrega solo en producción.

## Antes de desplegar

1. Revisar `CORS_ORIGINS`: incluir los orígenes web reales, sin slash final.
   Para el APK Capacitor Android incluir `https://localhost` explícitamente.
   No agregar comodines ni permitir cualquier origen. La cookie sigue siendo
   `HttpOnly; Secure; SameSite=None` para conservar el flujo móvil/cross-site.
2. Publicar frontend y backend coordinadamente: un frontend o APK anterior no
   envía la cabecera y recibirá 403 en escrituras. Recompilar/distribuir el APK;
   no existe una excepción temporal que deje esas escrituras desprotegidas.
3. Comprobar que CloudFront reenvía `Origin`, `X-GH-CSRF`, `Content-Type` y
   cookies al origen API y permite OPTIONS. No cachear `/api/*`, ni siquiera
   con cookies o querystrings; usar una cache policy con TTL mínimo/default/máximo
   en 0 (por ejemplo, la administrada CachingDisabled). Un TTL mínimo positivo
   puede ignorar `no-store` del origen.
4. Los límites actuales viven en memoria por proceso. No son un límite global
   para varias instancias Lambda; queda pendiente un store compartido o un
   control en el borde. Revisar también límites de Supabase Auth.

## CSP del frontend en CloudFront

### Desarrollo y vista previa local

Vite envía CSP efectiva (`Content-Security-Policy`), `X-Frame-Options`,
`X-Content-Type-Options`, `Referrer-Policy` y `Cache-Control: no-store` tanto en
`pnpm dev` como en `pnpm preview`. Reiniciar el servidor tras cambiar la config.
No se agrega HSTS sobre HTTP local.

La base sale de `frontend/cloudfront-response-headers.json`. Solo desarrollo
permite scripts inline para React Refresh y WebSockets de localhost/127.0.0.1
para HMR; no se habilita `unsafe-eval`. Al exponer Vite en una IP de la LAN o
configurar un host HMR diferente, autorizar explícitamente ese WebSocket en la
configuración de desarrollo; no abrir esa excepción en producción.

`VITE_URL_BACKEND` agrega exclusivamente su origen HTTP/HTTPS a `connect-src`,
sin copiar rutas o credenciales. `pnpm preview` utiliza por defecto el modo
production: ejecutar build y preview con el mismo modo y variables de entorno.
La vista previa prueba la CSP de producción en modo efectivo, sin las excepciones
de desarrollo. Las cabeceras no se insertan en el bundle ni cambian el APK.

Para ZAP, preferir `pnpm build` seguido de `pnpm preview` y escanear
`http://localhost:4173` junto con la API propia, no el cliente HMR de Vite.
En desarrollo pueden persistir avisos sobre CSP permisiva (scripts inline),
aplicación moderna y comentarios de `/@vite/client`: no son motivo para
debilitar la política de producción. El servidor de desarrollo nunca debe
publicarse como hosting productivo.

### Producción

`frontend/cloudfront-response-headers.json` es un `ResponseHeadersPolicyConfig`
listo para revisar/importar en CloudFront. No lo aplica `deploy.sh` y no se ha
modificado AWS. Crear o actualizar una response headers policy con este contenido
y asociarla **solo a los behaviors del frontend**, conservando cualquier otra
configuración necesaria de la política existente. No reemplazar una CSP de
enforcement existente sin revisión, ni cambiar los behaviors de API a ciegas.

La CSP inicial usa `Content-Security-Policy-Report-Only`: informa violaciones en
la consola del navegador, pero todavía **no bloquea XSS**. No tiene collector
remoto para evitar enviar URLs con tokens de reserva a terceros. ZAP seguirá
pudiendo advertir que falta una CSP efectiva durante esta etapa.

Permite scripts propios (sin `unsafe-eval` ni scripts inline), estilos inline
necesarios para React/Bootstrap, imágenes/medios de Supabase y Meta, y conexiones
a la API actual y Realtime. Si cambia el host de la API, actualizar `connect-src`.
Los enlaces externos a MercadoPago/WhatsApp no son scripts ni conexiones fetch.

Verificar con DevTools: login de dos pasos, cambio de hotel, logout, formularios
públicos, subida/descarga del comprobante, bandeja/Realtime, voz y OAuth/pagos.
Luego corregir solo los orígenes realmente necesarios y migrar la directiva a
`Content-Security-Policy` (enforcement). La política no cubre el HTML de Swagger,
que necesita una revisión independiente de sus scripts inline.

## Comprobación posterior al despliegue

- GET de frontend: HSTS, nosniff, anti-framing y CSP de reporte.
- GET de API y errores: sin X-Powered-By y con no-store/nosniff/anti-framing/HSTS.
- POST de una escritura sin cabecera: 403 `SOLICITUD_NO_PERMITIDA`, sin efectos.
- POST con cabecera y origen externo/null: 403, sin efectos.
- POST con origen permitido y cabecera: pasa a autenticación/validación normal.
- Preflight de origen externo: sin `Access-Control-Allow-Origin` autorizado.
- Registro/reenvío: sexto intento combinado dentro de la ventana devuelve 429.
- Verificar con dos sesiones que CloudFront jamás comparte respuestas privadas.

No ejecutar pruebas de cancelación, aprobación o pagos sobre reservas reales.

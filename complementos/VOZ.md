# Dictado del chat de reservas

En **Reservas → Reservar con IA**, tocar **Dictar pedido**, hablar y finalizar el
dictado. El texto se agrega al borrador existente. Revisarlo y tocar **Enviar**;
la reserva sigue requiriendo el botón **Crear reserva**. No es una llamada de voz
ni lee las respuestas del asistente.

- **Web:** usa `SpeechRecognition`/`webkitSpeechRecognition` cuando el navegador
  lo ofrece. Requiere HTTPS o localhost y permiso para usar el micrófono. Escucha
  hasta 60 segundos; también se puede detener con **Terminar dictado**. Al cerrar
  el chat se cancela el reconocimiento y al ocultar la pestaña se detiene.
- **Android:** abre el diálogo de reconocimiento del sistema en español
  argentino mediante el plugin local `VoiceInput`. El dispositivo debe tener una
  aplicación que atienda `RecognizerIntent.ACTION_RECOGNIZE_SPEECH`. Esa aplicación
  gestiona el micrófono; nuestra app no agrega el permiso `RECORD_AUDIO`.
- **Sin soporte:** se informa la limitación y se puede escribir o usar el
  micrófono del teclado. Un APK anterior sin el plugin invita a actualizar.

No se incorpora una API paga de transcripción. El navegador o el proveedor del
sistema pueden procesar el audio remotamente y necesitar conexión. El backend de
gestión hotelera no recibe ni almacena audio: recibe el texto solo al enviarlo,
con el mismo consumo de Gemini que un pedido escrito.

## Android

Los cambios nativos requieren reconstruir e instalar el APK; desplegar únicamente
la web no los incorpora. Desde `frontend/`:

```bash
pnpm build:mobile
pnpm android:open
```

Compilar e instalar desde Android Studio, o usar `pnpm apk` en Windows.

## Verificación

`pnpm test` incluye `tests/voice-input.test.ts`: resultados provisionales y finales,
duplicados, permisos, errores, cancelación, duración máxima, limpieza de sesiones,
dictado nativo y límite de caracteres. Son pruebas con reconocimiento simulado;
el micrófono y el diálogo Android requieren probarse en dispositivos reales.

Comprobar manualmente: permiso aceptado y rechazado, cancelar sin perder el
borrador, dictar con texto previo, cerrar mientras escucha y verificar que nunca
se envía el pedido ni se confirma una reserva automáticamente.

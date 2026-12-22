# Integración con SmartRace (Data Interface)

SmartRace (iOS, iPadOS, macOS, Android) puede enviar cada evento de la carrera por HTTP a una URL.
Slot Database recibe esos eventos, los agrupa en sesiones y guarda los tiempos en `vehicle_timings`
con `recorded_from = 'smartrace'`.

## Para el usuario

1. Perfil → bloque **SmartRace** → **Conectar SmartRace**. Se genera una URL privada:
   `https://www.slotdatabase.es/api/sync/smartrace/<token>`.
   Tiene que ir con `https://www.` delante. `slotdatabase.es` sin `www` responde con una redirección 307
   y SmartRace no sigue redirecciones en sus POST, así que no llega nada. Tampoco funciona sin `https://`.
   Probado el 22/12/2026 con SmartRace en Android 13: envía los POST desde la app nativa
   (User-Agent `Dalvik/...`, sin cabecera Origin ni preflight).
2. En SmartRace: Ajustes → Data Interface → activar, pegar la URL y activar los eventos **Lap**, **Event** y **Miscellaneous**.
3. Correr como siempre. Al acabar la sesión aparece en `/integrations/smartrace`.
4. Emparejar cada coche de SmartRace con uno del garaje (sugerencias por marca y modelo). El vínculo se recuerda:
   las siguientes sesiones con ese coche se guardan solas. Los coches de otros pilotos se marcan como «No es mío».

## Endpoints

| Método | Ruta | Auth | Uso |
| --- | --- | --- | --- |
| `GET` | `/api/sync/smartrace/:token` | token en la URL | Comprobar la URL desde el navegador |
| `POST` | `/api/sync/smartrace/:token` | token en la URL | Recibe `{ time, event_type, event_data }` (o un array de hasta 50). Acepta `application/json` y `text/plain`. Responde 200 en cuanto guarda el evento |
| `GET` | `/api/integrations/smartrace` | JWT | Estado: conectado, URL, último uso, pendientes, sesión en curso |
| `POST` | `/api/integrations/smartrace/token` | JWT | Conectar o rotar (revoca el anterior) |
| `DELETE` | `/api/integrations/smartrace/token` | JWT | Desconectar |
| `GET` | `/api/integrations/smartrace/sessions?status=pending\|all` | JWT | Sesiones con coches y sugerencias |
| `POST` | `/api/integrations/smartrace/sessions/close-open` | JWT | Terminar ya la sesión en curso |
| `POST` | `/api/integrations/smartrace/sessions/:id/discard` | JWT | Descartar una sesión pendiente |
| `POST` | `/api/integrations/smartrace/cars/:id/link` | JWT | `{ vehicle_id }`: vincula e importa |
| `POST` | `/api/integrations/smartrace/cars/:id/ignore` | JWT | «No es mío» |
| `GET`/`DELETE` | `/api/integrations/smartrace/links[/:id]` | JWT | Ver o quitar vínculos |

## Cómo se arman las sesiones

| Evento SmartRace | Efecto |
| --- | --- |
| `util.set_active_track` | Recuerda el circuito (se crea en `circuits` por nombre al cerrar). Si cambia con vueltas ya registradas, cierra la sesión |
| `event.start` | Cierra la sesión abierta y abre otra con su `type` (`race` → `HEAT`, resto → `TRAINING`) |
| `ui.lap_update` | Acumula `laptime_raw` por `controller_id`; si no hay sesión abierta, abre un entrenamiento |
| `event.change_status` → `ended` | Marca la sesión como «terminando» |
| `event.end` | Guarda el resultado y cierra |
| `ui.reset` | Cierra la sesión abierta |
| `ui.remove_car_from_session` | Excluye ese mando |
| Sin eventos 15 min (hora del servidor) | Cierre por inactividad (barrido cada 5 min y al abrir la web) |

Al cerrar, cada mando se convierte en una fila de `smartrace_session_cars` (vueltas únicas por número, se
descartan vueltas de menos de 0,5 s o más de 10 min). Los coches con vínculo en `external_vehicle_links`
se guardan con la misma lógica que `POST /api/sync/timings` (`lib/vehicleTimingInsert.js`).

Idempotencia: clave única `(user_id, time, event_type, controller_id, lap)` en `smartrace_events`; los reintentos
no duplican vueltas.

## Base de datos

Migración `supabase/migrations/20261221120000_smartrace_integration.sql`:
`integration_tokens`, `smartrace_events`, `smartrace_sessions`, `smartrace_session_cars`,
`external_vehicle_links` y el valor `smartrace` en `vehicle_timings.recorded_from`.

El token se guarda como hash SHA-256 y, si existe `API_KEY_ENCRYPT_SECRET`, también cifrado para poder volver a
mostrar la URL en Perfil. `SMARTRACE_PUBLIC_ORIGIN` (o `PUBLIC_SITE_ORIGIN`) cambia el dominio de la URL.

## Pendiente de validar con SmartRace real (fase 0 del PRD)

- Que el campo URL acepte el token en la ruta.
- Qué hace SmartRace si el servidor falla o no hay red.
- Payload real de clasificación frente a carrera y si una tanda libre emite `event.end`.

Los eventos crudos quedan en `smartrace_events.payload`, así que las primeras sesiones reales sirven como fixtures.

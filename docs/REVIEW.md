# Documento para revisión del MVP

Este documento sirve para que una persona o un agente revise el MVP y encuentre qué falta. Reúne:

1. cada requisito del encargo original, dónde está implementado y cómo se probó;
2. las decisiones que se tomaron y las desviaciones respecto del encargo;
3. lo que **no** está probado o falta, con honestidad.

Complementa a [`PLAN.md`](../PLAN.md) (registro por fase) y [`SETUP.md`](../SETUP.md) (cuentas y claves).
Estado al escribirlo: commit `7b5b11b` en `main`, 147 tests unitarios + 18 e2e en verde, CI de GitHub en verde.

## Cómo verificar

```bash
npm ci
```

```bash
npm run check          # typecheck, lint, prettier, Vitest, build, Playwright
```

```bash
npm run verify:remote  # el local coincide con GitHub y un clon limpio pasa todo
```

```bash
npm run eval:detection -- eval/example-house --providers mock
```

Todo corre sin claves: cada servicio externo cae a un mock si falta su clave (ver `.env.example`).

### Prompt sugerido para el agente revisor

> Lee `docs/REVIEW.md`, `PLAN.md` y `SETUP.md` de este repositorio. Para cada requisito de la tabla, comprueba
> en el código y en los tests si realmente está cumplido; marca lo que esté incompleto, mal probado o con
> riesgos de seguridad. Prioriza detección de objetos y cotización. Revisa especialmente la sección "Lo que no
> está probado". No cambies código: entrega una lista priorizada de hallazgos con archivo y línea.

## 1. Trazabilidad: requisito → implementación → prueba

Leyenda: ✅ hecho y probado · ⚠️ hecho con limitaciones (ver nota) · ❌ no hecho.

### Reglas de trabajo y transversales

| Requisito                                                    | Estado | Dónde                                                                                                                              | Prueba                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PLAN.md con fases como checklist y registro                  | ✅     | `PLAN.md`                                                                                                                          | —                                                                                                                                                                                                                                                                   |
| `npm run check` (typecheck, lint, Vitest, Playwright, build) | ✅     | `package.json`                                                                                                                     | CI `.github/workflows/ci.yml`                                                                                                                                                                                                                                       |
| Commit por fase, revisión del diff, `npm audit`              | ✅     | `scripts/ship.sh`                                                                                                                  | audit en ship y CI                                                                                                                                                                                                                                                  |
| Servicios externos detrás de interfaz real + mock automático | ✅     | `src/lib/services/*`, `src/lib/ai/*`, `src/lib/billing/provider.ts`, `src/lib/storage`, `src/lib/auth/provider.ts`, `src/lib/jobs` | todos los tests corren en mock                                                                                                                                                                                                                                      |
| Claves solo en `.env.example` / `SETUP.md`                   | ✅     | `.env.example`, `SETUP.md`                                                                                                         | —                                                                                                                                                                                                                                                                   |
| Paquetes conocidos con versiones fijas                       | ✅     | `package.json` (`-E`), `overrides` para vulns transitivas                                                                          | `npm audit` 0                                                                                                                                                                                                                                                       |
| Validación de todo input con Zod                             | ✅     | `src/lib/validation/*`, cada action/route                                                                                          | tests de validación                                                                                                                                                                                                                                                 |
| Cada empresa solo ve sus datos (RLS + chequeo en servidor)   | ✅     | `db/migrations/0001`, `0005`, `src/lib/db/database.ts` (`asUser`/`asCustomer`/`asSystem`)                                          | `tests/unit/rls.test.ts`, e2e "a company can't open another company's quote"                                                                                                                                                                                        |
| Límite de tamaño y tipo de archivos                          | ✅     | `src/lib/images/process.ts`, `src/lib/audio/validate.ts`, `src/app/api/q/[token]/*`                                                | `image-quality.test.ts`, e2e archivo no imagen                                                                                                                                                                                                                      |
| Fotos privadas con URLs firmadas que vencen                  | ✅     | `src/lib/storage/index.ts`, `src/app/api/files/[...path]`                                                                          | indirecta (e2e muestra fotos)                                                                                                                                                                                                                                       |
| Interfaz en-AU (AUD, m³, km, fechas, Australia/Sydney)       | ✅     | `src/lib/format.ts`                                                                                                                | e2e                                                                                                                                                                                                                                                                 |
| Todos los textos en un solo archivo                          | ⚠️     | `src/lib/i18n/en-AU.ts`                                                                                                            | Excepciones: contenido de `/terms` y `/privacy` (TSX), cuerpos HTTP simples ("Not found", "Unauthorised", "Too many requests"), la etiqueta "AI second check" en `inventory-editor.tsx`, "approve it first" en `quotes/[id]/actions.ts`, aria-label "Status filter" |

### Fase 0 — base

| Requisito                                                                                             | Estado | Dónde                                      | Prueba                                                                          |
| ----------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------ | ------------------------------------------------------------------------------- |
| Next.js App Router, TS estricto, Tailwind, shadcn/ui                                                  | ⚠️     | `src/components/ui/*`                      | Componentes estilo shadcn escritos a mano (sin CLI)                             |
| Esquema: companies, members, quotes, rooms, photos, items, audio_notes, settings, volume_table, usage | ✅     | `db/migrations/0001_init.sql` (+0002–0005) | —                                                                               |
| RLS + seed                                                                                            | ✅     | migraciones, `scripts/seed-data.ts`        | `rls.test.ts`                                                                   |
| Test: una empresa no puede leer datos de otra                                                         | ✅     | —                                          | `rls.test.ts` (lectura, escritura, borrado, inserción, inyección de company_id) |

### Fase 1 — empresas

| Requisito                                                                                        | Estado | Dónde                                                              | Prueba                                                                                                     |
| ------------------------------------------------------------------------------------------------ | ------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Registro e inicio de sesión                                                                      | ⚠️     | `src/app/(auth)`, `src/lib/auth/*`                                 | e2e `company-settings.spec.ts`. **Falta recuperación de contraseña** y verificación de email en modo local |
| Configuración: nombre, logo, tarifa 2 hombres + camión, cargo fijo, hombre extra/hora, texto SMS | ✅     | `src/app/app/settings/*`                                           | e2e cambia tarifas y las ve guardadas                                                                      |
| Tabla de volúmenes ~50 objetos, editable por empresa                                             | ✅     | `src/lib/volume/defaults.ts` (63 objetos), `/app/settings/volumes` | e2e edita un volumen                                                                                       |

### Fase 2 — link para el cliente

| Requisito                                            | Estado | Dónde                                                                   | Prueba                                               |
| ---------------------------------------------------- | ------ | ----------------------------------------------------------------------- | ---------------------------------------------------- |
| Solicitud con nombre y teléfono                      | ✅     | `src/app/app/requests/new/*`                                            | e2e                                                  |
| Link único e imposible de adivinar, vence en 14 días | ✅     | `src/lib/server/requests.ts` (256 bits, solo se guarda el hash SHA-256) | `customer-link.test.ts`                              |
| Envío por SMS                                        | ⚠️     | `src/lib/services/sms.ts`                                               | Solo mock; Twilio real sin probar                    |
| Tests de link vencido o inválido                     | ✅     | —                                                                       | `customer-link.test.ts`, e2e `customer-link.spec.ts` |

### Fase 3 — flujo del cliente

| Requisito                                                                        | Estado | Dónde                                                                                | Prueba                                                                             |
| -------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| Bienvenida con marca y mensaje de "precio exacto, sin sorpresas"                 | ✅     | `src/app/q/[token]/flow.tsx`                                                         | e2e                                                                                |
| Direcciones con autocompletado y fecha                                           | ⚠️     | `address-input.tsx`, `src/lib/services/places.ts`                                    | Mock probado; Places API real sin probar                                           |
| Habitaciones con botones rápidos y nombre libre                                  | ✅     | `flow.tsx` (RoomsStep)                                                               | e2e                                                                                |
| Fotos por habitación desde la cámara, comprimidas en el navegador, con reintento | ✅     | `steps-photos.tsx`, `upload.ts`, `api/q/[token]/photos` (idempotente por `clientId`) | e2e (Pixel 7). Si se cierra la página, se pierden las subidas que estaban en curso |
| Foto de ejemplo de cómo sacarlas                                                 | ⚠️     | `steps-photos.tsx`                                                                   | Es una ilustración SVG, no una foto real                                           |
| Acceso en origen y destino                                                       | ✅     | `flow.tsx` (AccessStep)                                                              | e2e                                                                                |
| Objetos especiales                                                               | ✅     | `flow.tsx` (SpecialsStep)                                                            | e2e                                                                                |
| Cajas estimadas                                                                  | ✅     | `flow.tsx` (BoxesStep)                                                               | e2e                                                                                |
| Resumen editable (cantidades, agregar, marcar lo que se queda)                   | ✅     | `flow.tsx` (ReviewStep)                                                              | e2e                                                                                |
| Audio opcional ≤ 2 min, al final                                                 | ✅     | `steps-audio.tsx`, `api/q/[token]/audio`                                             | Sin e2e real de grabación (no hay micrófono en el entorno)                         |
| Aviso de privacidad → confirmación sin precio                                    | ✅     | `flow.tsx`                                                                           | e2e                                                                                |
| El avance se guarda                                                              | ✅     | `customer_step` + datos por paso                                                     | e2e recarga y retoma                                                               |

### Fase 4 — análisis con IA (lo más importante)

| Requisito                                                                                                | Estado | Dónde                                                                          | Prueba                                                                                                     |
| -------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Trabajo en segundo plano (Inngest)                                                                       | ⚠️     | `src/lib/jobs/*`, `src/app/api/inngest/route.ts`                               | Probado el runner en proceso; Inngest real sin probar                                                      |
| Descarta borrosas (varianza del Laplaciano) y repetidas (hash perceptual), deja aviso                    | ✅     | `src/lib/images/quality.ts`, `analysis/room-detection.ts`                      | `image-quality.test.ts`, `analysis.test.ts`                                                                |
| Todas las fotos de la habitación juntas, JSON validado con Zod, sin contar dos veces                     | ✅     | `src/lib/ai/detect.ts`, `schema.ts`, `dedupe.ts`                               | `detection.test.ts`                                                                                        |
| Segunda pasada (duplicados, faltantes, errores)                                                          | ✅     | `detectRoom` → tarea `verify`                                                  | `detection.test.ts`                                                                                        |
| Transcripción del audio ajusta la lista                                                                  | ⚠️     | `services/transcription.ts`, `ai/audio-adjust.ts`, `analysis/analyse-quote.ts` | Probado con mock; Deepgram/Whisper reales sin probar                                                       |
| Volumen como rango desde la tabla; la IA nunca calcula m³                                                | ✅     | `src/lib/volume/calc.ts`                                                       | `volume.test.ts`                                                                                           |
| Reintentos, JSON inválido, errores del proveedor                                                         | ✅     | `ai/retry.ts`, `ai/detect.ts` (`runTask`)                                      | `detection.test.ts`                                                                                        |
| Adaptadores Claude y Gemini para comparar                                                                | ⚠️     | `ai/providers/claude.ts`, `gemini.ts`                                          | Solo typecheck; **nunca se llamaron con claves reales**                                                    |
| `scripts/eval-detection.ts` (aciertos, faltantes, inventados, error m³, costo, tiempo) + caso de ejemplo | ⚠️     | `scripts/eval-detection.ts`, `eval/example-house`                              | `eval.test.ts` en mock. Las fotos de ejemplo son sintéticas: **no hay ninguna medición real de precisión** |

### Fase 5 — tiempo y precio

| Requisito                                                                    | Estado | Dónde                         | Prueba                            |
| ---------------------------------------------------------------------------- | ------ | ----------------------------- | --------------------------------- |
| Distancia y tiempo con tráfico (Routes API)                                  | ⚠️     | `src/lib/services/routes.ts`  | Mock probado; API real sin probar |
| Horas de carga/descarga según volumen y acceso, camión y hombres             | ✅     | `src/lib/pricing/estimate.ts` | `pricing.test.ts`                 |
| Precio = horas × (tarifa + extras × tarifa extra) + fijo, en funciones puras | ✅     | `priceCents`                  | caso de $750 en `pricing.test.ts` |

### Fase 6 — panel de la empresa

| Requisito                                                                                                | Estado | Dónde                                                   | Prueba                                                    |
| -------------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------- | --------------------------------------------------------- |
| Lista con estados, filtros y búsqueda                                                                    | ✅     | `src/app/app/page.tsx`, `server/quotes.ts`              | e2e + `quote-workflow.test.ts`                            |
| Detalle: ruta, acceso, fotos, inventario, confianza, avisos, transcripción, sugerencia, campos editables | ✅     | `src/app/app/quotes/[id]/*`                             | e2e `company-review.spec.ts`                              |
| Aprobar con vista previa del PDF de marca y nota de horas reales                                         | ✅     | `src/lib/pdf/quote-pdf.tsx`, `server/quote-workflow.ts` | e2e + unit                                                |
| Envío por SMS y email                                                                                    | ⚠️     | `sendQuote`                                             | Mocks probados; Twilio/Resend reales sin probar           |
| Evidencia con fecha y hora + ZIP                                                                         | ✅     | `quotes/[id]/evidence/*`                                | e2e                                                       |
| Aviso a la empresa cuando llega una cotización                                                           | ⚠️     | `server/notify.ts`                                      | Email/SMS probados; no hay aviso dentro de la app (badge) |

### Fase 7 — el cliente acepta

| Requisito                                       | Estado | Dónde                                                          | Prueba                                |
| ----------------------------------------------- | ------ | -------------------------------------------------------------- | ------------------------------------- |
| Ver PDF, aceptar o rechazar, aviso a la empresa | ✅     | `src/app/q/[token]/quote-view.tsx`, `server/customer-quote.ts` | e2e `customer-accepts.spec.ts` + unit |

### Fase 8 — cobros

| Requisito                                                                                         | Estado | Dónde                                               | Prueba                                                                                                |
| ------------------------------------------------------------------------------------------------- | ------ | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Planes semanales AUD + GST (Básico $79/20, Pro $149/60 + logo, Empresa desde $299/150 + $2 extra) | ⚠️     | `src/lib/billing/plans.ts`, `provider.ts`           | Lógica probada. "Desde $299": solo existe el precio base; un precio a medida se arma a mano en Stripe |
| Retención de fotos 30 días / 1 año / 3 años                                                       | ✅     | `src/lib/retention/purge.ts`                        | `retention.test.ts`                                                                                   |
| Prueba gratis de 14 días                                                                          | ✅     | `effectivePlan`                                     | `billing.test.ts`                                                                                     |
| Límites de uso                                                                                    | ✅     | `usage.ts` (`recordQuoteUsage` con bloqueo de fila) | `billing.test.ts` (25 solicitudes concurrentes)                                                       |
| Portal de facturación                                                                             | ⚠️     | `billing/actions.ts`                                | Sin Stripe real                                                                                       |
| Webhooks verificados                                                                              | ✅     | `billing/webhooks.ts`, `api/stripe/webhook`         | Firmas de prueba de Stripe (válida, alterada, vieja, duplicada) unit + e2e                            |

### Fase 9 — listo para lanzar

| Requisito                                                             | Estado | Dónde                                                   | Prueba                                                          |
| --------------------------------------------------------------------- | ------ | ------------------------------------------------------- | --------------------------------------------------------------- |
| Sentry                                                                | ⚠️     | `src/instrumentation*.ts`, `lib/errors.ts`              | Sin DSN real; sin subida de source maps                         |
| Limitación de solicitudes                                             | ⚠️     | `src/proxy.ts`, `lib/rate-limit.ts`                     | En memoria por instancia (no global entre instancias de Vercel) |
| Página de inicio con precios                                          | ✅     | `src/app/page.tsx`                                      | e2e smoke                                                       |
| Términos y privacidad (estimado aprobado por la empresa, Privacy Act) | ⚠️     | `src/app/(legal)/*`                                     | Plantillas: necesitan revisión legal y correos reales           |
| Borrado automático de fotos según plan                                | ✅     | `retention/purge.ts`, `api/cron/purge`, cron de Inngest | unit + e2e (secreto del cron)                                   |
| SETUP.md                                                              | ✅     | `SETUP.md`                                              | —                                                               |
| Despliegue en Vercel                                                  | ⚠️     | `vercel.json`                                           | Nunca se desplegó                                               |
| e2e de punta a punta                                                  | ✅     | `tests/e2e/full-journey.spec.ts`                        | —                                                               |

## 2. Decisiones y desviaciones

| Decisión                                                                                                                                                      | Motivo                                                                                                                                      | Dónde                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| PGlite + shim de Supabase en local/tests en lugar de Supabase local                                                                                           | No hay Docker en el entorno de desarrollo                                                                                                   | `db/local/shim.sql`, `src/lib/db`              |
| Una sola capa SQL (postgres.js / PGlite) que cambia de rol por transacción (`authenticated` / `anon` con claim `quote_id`), en vez de consultas por PostgREST | Las mismas políticas RLS se prueban localmente y protegen también el acceso por la API de Supabase                                          | `src/lib/db/database.ts`                       |
| Los clientes no tienen cuenta: el token del link se valida en el servidor y la consulta corre como `anon` limitada a su cotización                            | El encargo pide "sin cuenta"                                                                                                                | `server/customer.ts`, políticas `*_customer_*` |
| Al enviar la cotización se **rota el token** (el link de fotos deja de servir; el nuevo dura 30 días)                                                         | Solo se guarda el hash, así que el link original no se puede reenviar; además limita la exposición                                          | `quote-workflow.ts`                            |
| **La detección empieza al salir del paso de fotos**, no solo al enviar                                                                                        | El resumen editable de la fase 3 necesita lo detectado antes del envío. Al enviar corre igual el análisis completo (audio, volumen, precio) | `startDetectionAction`, `analyse-quote.ts`     |
| Los objetos editados por el cliente no se sobrescriben al re-detectar                                                                                         | Respeta las correcciones del cliente                                                                                                        | `room-detection.ts`                            |
| Deduplicación: mismo objeto en fotos distintas → máximo; visibles juntos en una foto → suma                                                                   | Red de seguridad además del prompt                                                                                                          | `ai/dedupe.ts`                                 |
| Confianza < 0,6 amplía solo el máximo del rango (+25%)                                                                                                        | La IA tiende a no ver cosas, no a inventar volumen                                                                                          | `volume/calc.ts`                               |
| Cajas = máximo entre detectadas y estimadas, nunca la suma                                                                                                    | Evita contar doble                                                                                                                          | `volume/calc.ts`                               |
| Especiales declarados (piano, caja fuerte, mesa de pool) se agregan si no aparecen en las fotos                                                               | El cliente los declaró                                                                                                                      | `volume/calc.ts`                               |
| Constantes de precio: 2,5 m³ por hombre-hora, descarga 1,25× más rápida, factores de acceso, camiones de 3 t a 10 t con 90% de eficiencia, redondeo a 15 min  | Valores razonables, **no validados con datos reales**                                                                                       | `pricing/estimate.ts`                          |
| Tarifas de la empresa con GST incluido; precios de los planes sin GST (+10% en Stripe)                                                                        | Práctica habitual en Australia (consumidor ve precio final; B2B ve precio + GST)                                                            | `settings`, `billing/plans.ts`                 |
| La prueba gratis tiene funciones de Pro (logo); `past_due` mantiene el servicio durante los reintentos de Stripe                                              | Mejor experiencia de prueba; evita cortar por un pago fallido puntual                                                                       | `billing/plans.ts`                             |
| El logo propio solo se muestra a clientes y en PDFs si el plan lo incluye                                                                                     | Requisito del plan Pro                                                                                                                      | `server/customer.ts`, `quote-workflow.ts`      |
| La retención cuenta desde el envío del cliente; se borran fotos y audio, se conservan cotización, inventario, transcripción y PDF                             | Registros comerciales                                                                                                                       | `retention/purge.ts`                           |
| Modelo por defecto `claude-opus-5-5`, esfuerzo `high`, salida estructurada y fallback por rechazo                                                             | Recomendación actual de la API de Anthropic                                                                                                 | `ai/providers/claude.ts`                       |
| TypeScript 6.0.3 (no 7), ESLint 9, Playwright 1.63                                                                                                            | Compatibilidad con typescript-eslint y con el Chromium instalado                                                                            | `package.json`                                 |
| Componentes shadcn escritos a mano                                                                                                                            | Menos dependencias y sin el CLI                                                                                                             | `src/components/ui`                            |
| Facturación mock bloqueada en producción salvo `ALLOW_MOCK_BILLING=1`                                                                                         | Evita planes gratis en un despliegue real                                                                                                   | `billing/actions.ts`                           |
| Migración 0005 de mínimo privilegio                                                                                                                           | Supabase da todos los permisos por defecto a `anon`/`authenticated`; un miembro podía cambiar su plan por la API REST                       | `db/migrations/0005_least_privilege.sql`       |

## 3. Lo que no está probado (riesgo más alto primero)

1. **Nunca se corrió contra Supabase real.** Migraciones (`create schema app`, grants, `alter default privileges`), el flujo de Supabase Auth (registro, confirmación de email, refresco de sesión en `proxy.ts`), Storage y el driver `postgres` sin PGlite. Es lo primero que conviene probar en un proyecto de prueba.
2. **La IA real nunca se llamó.** Los adaptadores de Claude y Gemini solo pasan el typecheck. Verificar que los JSON Schema (con `type: ["string","null"]`) sean aceptados por la salida estructurada de cada proveedor y medir la precisión real con `eval:detection` y fotos reales. Esto define la calidad del producto.
3. **APIs reales sin probar:** Places (New), Routes (`departureTime`), Twilio, Resend (adjuntos), Deepgram/Whisper, Stripe Checkout (`currency`, `tax_id_collection`, precio medido sin `quantity`), eventos del medidor (`stripe_customer_id`), Inngest.
4. **iPhone/Safari no probado** (solo Chromium con el perfil de Pixel 7): fotos HEIC, `createImageBitmap`, `MediaRecorder` en iOS.
5. **Grabación de audio** no probada de punta a punta (no hay micrófono en el entorno).
6. Constantes de tiempo y precio sin calibrar con mudanzas reales.

## 4. Funcionalidades que faltan o son mínimas

- Recuperación de contraseña y cambio de email.
- Varios usuarios por empresa: existe el campo `role`, pero no hay invitaciones.
- Botón para que la empresa vuelva a correr la IA. Hoy solo se recalcula el volumen y el precio desde el inventario.
- Aviso de cotización nueva dentro de la app (hoy es solo por email/SMS).
- Herramienta para atender pedidos de acceso o borrado de datos (Privacy Act). Hoy es manual.
- Baja de SMS (Spam Act): los mensajes son transaccionales e identifican a la empresa, pero conviene confirmarlo.
- Fuente del PDF: Helvetica estándar, así que los caracteres fuera de Latin-1 en nombres o direcciones pueden no verse.
- Subidas pendientes que no sobreviven a cerrar la página.
- Accesibilidad sin auditar.
- Textos fuera de `en-AU.ts` (lista en la sección 1).

## 5. Fuera de alcance (anotado como "después")

Calendario por camión, links diarios para choferes, asistente con IA, pagos anuales y panel de administrador.

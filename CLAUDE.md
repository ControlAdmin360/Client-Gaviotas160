# Plantilla de documentos membretados (Claude Docs)

Cuando se pida un informe, reporte o listado formal dirigido a la Administración
o a la Junta de Propietarios (no reportes internos del sistema como el
"Reporte General" de DATABANK, que es HTML propio en `backend-gav-160/ReporteGeneral.js`),
usar por defecto este formato, sin preguntar, salvo que el usuario pida algo distinto:

## Estructura del membrete (en este orden)

1. **Logo** del sistema (ControlAdmin360): imagen en su propio párrafo, subida
   como asset AL FINAL del proceso (después de llenar todo el texto — "WORDS
   FIRST, UPLOADS LAST"), con tamaño fijo `attrs: {"dims": {"w": 64, "h": 64}}`
   (si se sube más grande, se ve desproporcionado en el PDF).
2. Fecha de hoy (chip de fecha) · Autor — **nunca uses el chip de mención
   `{"type":"mention","user":"me"}`** para el autor: ese chip muestra el nombre
   real de la cuenta de Claude, no el usuario del sistema. Usa el texto plano
   **"PABREU"** (o "Pedro Abreu" si el contexto es más formal/humano — el
   usuario ha corregido esto en ambas direcciones según el caso; por defecto,
   en la firma y en el campo "De:" usar **"Pedro Abreu — Gestión y Soporte,
   ControlAdmin360"**).
3. Bloque **Para / De / Asunto** (y Referencia si aplica), en un solo párrafo,
   con las etiquetas en negrita: `**Para:** ... **De:** Pedro Abreu — Gestión
   y Soporte, ControlAdmin360 **Asunto:** ...`
4. Título del documento como H1.
5. Contenido (secciones H2, tablas, listas).
6. Si el documento es un informe de hallazgos/correcciones (no un simple
   listado), cerrar con una línea horizontal (`---`) y la firma:
   "Pedro Abreu Gestión y Soporte, ControlAdmin360".

## Mecánica técnica

- **IMPORTANTE (confirmado 03/12/2026):** crear el documento con
  `mcp__Claude_Docs__batch` + `container.create` **directo** — NO con el
  flujo de Artifact type "Docs" (`quickstart intent:document` → publicar con
  `type_url`). Un documento creado vía `type_url` falla al exportar a PDF
  cualquier imagen subida como asset: el export devuelve
  `notes: [{"code":"kept_as_text","what":"image (artifact not readable as
  you here)"}]` y el logo sale como texto/alt en vez de la imagen, aunque se
  vea bien en el documento en vivo. Probado con 2 assets distintos (uno
  subido directo, uno copiado de un documento que sí funcionaba) — el
  problema es del documento, no del archivo. Recrear el documento entero con
  `container.create` directo resuelve el problema de inmediato (export sin
  `notes` de error). Si en el futuro esto ya no reproduce, se puede volver a
  usar `type_url`.
- Llenar el esqueleto (título + byline + secciones `pending`) en UNA llamada
  a `batch`, luego cada sección con `update` por separado.
- Exportar a PDF con `mcp__Claude_Docs__export`, `paper: "a4"` (Perú usa A4,
  no Letter). El resultado llega grande (base64): decodificarlo con un script
  Python/Node local (ver patrón ya usado: leer el `.txt` que guarda la
  respuesta, extraer `data.bytes_b64`, decodificar a archivo) y enviarlo con
  `SendUserFile`.
- Si el documento tiene muchas filas (listados de movimientos, etc.), no hay
  problema en que el PDF salga de varias páginas — eso es aceptable para
  informes de datos, a diferencia del informe de hallazgos puntual que el
  usuario sí pidió comprimir a 1 página.

## Colores de referencia (BD_SAFE, campo `05_Codigo_Ref`)

Si un listado muestra el ID de un movimiento y se pide "colorear según la
referencia", Claude Docs NO soporta color de fuente arbitrario (solo fondo de
celda, limitado a 7 colores fijos: gray/red/orange/yellow/green/blue/purple).
Como sustituto práctico, anteponer un emoji de círculo de color al ID, usando
el mismo mapeo que usa `backend-gav-160/utils.js` (`saveReg()`, variable
`color`) y `Client-Gaviotas160/RegistroMov.html` (`updateTipoMovimiento()`):

| Código | Significado | Color original (RegistroMov.html) | Emoji |
|---|---|---|---|
| 1 | Pago de recibo (ID es un depa) | `#034d06` verde oscuro | 🟢 |
| 2 | Gasto / devolución | `#8B0000` rojo oscuro | 🔴 |
| 3 | Pago de servicios (ID es un servicio) | `#FF00FF` magenta | 🟣 (aproximado) |
| 5 | Ingreso a cuenta (sin depa/servicio) | `#800080` púrpura | 🔵 (aproximado) |

Incluir una leyenda breve con este mapeo en cualquier documento que use los
emojis, para que quien lo lea sepa qué significan.

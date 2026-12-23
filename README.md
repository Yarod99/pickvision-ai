# PickVision AI · v0.4

Plataforma web de análisis estadístico de fútbol en español, desarrollada en JavaScript nativo, HTML y CSS. Sin Sofascore, sin servidor propio, sin credenciales de API y sin instalación de dependencias para utilizarla.

## Ejecutar

Publicar la raíz de `main` mediante GitHub Pages o servirla por HTTP desde el directorio del proyecto:

```sh
python -m http.server 8000
```

Abrir `http://localhost:8000`. No abrir el HTML por `file://` porque utiliza módulos ES.

## Fuentes y cobertura

| Fuente | Uso | Límites |
|---|---|---|
| [ESPN](https://www.espn.com/soccer/) | Calendario internacional, marcadores, historial por liga y cuotas si están presentes | Endpoint web no oficial, sin garantía de cobertura, CORS, resultados, profundidad o disponibilidad. Para historial seleccionar liga específica; la consulta «Todas» puede no identificar la competición. |
| [OpenFootball](https://github.com/openfootball/football.json) | Calendario y resultados de competiciones europeas, datos abiertos | Cobertura por liga/temporada variable y resultados comunitarios; no proporciona cuotas. |
| [OpenLigaDB](https://api.openligadb.de/) | Bundesliga y 2. Bundesliga, calendario y resultados | Datos comunitarios y cobertura variable; no proporciona cuotas. |
| CSV propio | Cualquier competición, incluso fuera de los proveedores | El usuario es responsable de la integridad de las fechas, resultados y cuotas. |

Las consultas utilizan caché temporal, un timeout y mensajes de error explícitos. No se rellenan marcadores, cuotas ni resultados ausentes. Un día sin datos no necesariamente significa que no haya partidos. Fútbol solamente en esta versión. Los partidos con fecha sin hora se muestran como fecha; los horarios con timestamp se muestran en Costa Rica (CR).

## Funcionalidad

- Calendario por fecha, fuente, liga, estado y equipo.
- Motor Poisson de goles independiente con forma reciente ponderada, ajuste de localía y regularización hacia la media de liga. Usa hasta 12 partidos por equipo dentro de los 400 días anteriores (mínimo 4 por equipo y 12 partidos de liga). Solo resultados finalizados estrictamente anteriores al día del objetivo; nunca utiliza su marcador ni resultados del mismo día. Son estimaciones de goles, no xG observados, ni aprendizaje profundo.
- Diez mercados, probabilidades, marcadores probables y cuotas justas. Comparación de precios decimales de distintas casas, mejor cuota por mercado y EV teórico; precios manuales guardados por partido, y precios ESPN solo cuando el proveedor entrega campos reconocidos. No existe feed en vivo de Dorado y Bet.
- Picks automáticos **bajo demanda**: modelo para partidos programados futuros del calendario activo, probabilidad 1X2, EV solo si hay una cuota disponible; no envía apuestas ni ejecuta tareas de fondo.
- Backtesting cronológico: mismo estimador, acierto 1X2 y referencia “siempre local”, Brier multiclase (0–2), log loss, detalle y exportación CSV. ROI de una unidad por pronóstico solo si se ha importado una cuota histórica para esa selección con timestamp estrictamente anterior al kickoff. No se inventan cuotas ni rentabilidad.
- Control del bank: Dorado (CRC) y Bet (USD), saldo inicial, pendiente/reservado, ganada, perdida, anulada y cash out, liquidaciones editables, ROI por moneda y exportación CSV. No se convierte ni combina moneda. Se conservan los saldos de la v0.3 y se migra el registro previo cuando se puede leer; el neto original se preserva sin inventar cuotas.
- Calculadoras de valor esperado y cash out.

## Importar partidos

CSV UTF-8 separado por comas, encabezados obligatorios:

```csv
date,league,home,away,hg,ag
2025-01-01,Liga de ejemplo,Equipo A,Equipo B,1,0
2025-01-02,Liga de ejemplo,Equipo B,Equipo C,,
```

Los ejemplos son ficticios. Deja ambos goles vacíos para encuentros programados. Utiliza nombres de equipos y liga consistentes. Las columnas opcionales `odds_home,odds_draw,odds_away,odds_time` permiten analizar ROI histórico: para validar los precios, tanto el inicio como la cotización deben tener fecha y hora ISO con zona horaria. Las cuotas deben haber sido registradas antes del inicio.

## Verificación

```sh
node --test tests/*.test.mjs
```

Pruebas sin dependencias de probabilidades, filtros temporales, cuotas, formato de datos, proveedores y saldos.

## Arquitectura

- `index.html` y `assets/styles.css`: interfaz responsive.
- `assets/app.mjs`: estado, vistas y almacenamiento local.
- `assets/engine.mjs`: matemática, backtesting, contabilidad y CSV.
- `assets/providers.mjs`: adaptadores y normalización de datos.
- `tests/`: pruebas reproducibles.

Los datos de bank, CSV y cuotas manuales se guardan en el navegador mediante localStorage; no se sincronizan entre dispositivos, cuentas o casas. Exporta los registros antes de borrar datos de navegación. Las predicciones deben validarse con datos fuera de muestra y nunca garantizan ganancias. No es un servicio de apuestas ni una recomendación financiera.

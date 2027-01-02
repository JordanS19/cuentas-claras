# Cuentas Claras

App web de finanzas personales para México. Esta primera versión corre completa en tu computadora: sin Docker, sin base de datos que instalar y sin conexión a bancos.

## Correrla

Necesitas [Node.js](https://nodejs.org) 20.9 o posterior.

```bash
npm install
npm run dev
```

Abre http://localhost:3000, crea una cuenta y agrega tu dinero actual, o elige **Probar con datos ficticios** en la pantalla de acceso.

| Comando | Qué hace |
|---|---|
| `npm run dev` | Corre la app en modo desarrollo |
| `npm test` | Corre las pruebas |
| `npm run typecheck` | Revisa los tipos |
| `npm run build` y `npm start` | Compila y corre la versión de producción |

- **Corre una sola instancia a la vez**. Si ya está abierta en otra terminal, la segunda se niega a abrir la base, para no dañarla.
- **Olvidé mi contraseña**: el enlace aparece en la terminal, porque aún no hay servicio de correo. Si usas otro puerto, define `APP_URL`.

## Dónde viven tus datos

Todo está en `.data/`, que Git ignora: nunca se sube a GitHub.

| Ruta | Qué es |
|---|---|
| `.data/pglite/` | La base que usa la app |
| `.data/sesiones/<correo>.json` | Tu sesión completa; se reescribe con cada cambio |
| `.data/sesiones/historial/` | Una copia por día (30) y otra antes de cada carga o importación (20) |

- Al cerrar y volver a abrir la app, todo sigue ahí. Si la base falta o está dañada, se rehace sola desde `sesiones/`; la dañada se aparta como `pglite-danada-…`, no se borra.
- Si la base está bien, manda la base: editar el `.json` a mano no cambia la app. Para usar un archivo, cárgalo desde **Ajustes** o desde **Abrir un archivo de sesión** en la pantalla de acceso.
- **Descargar sesión** da el mismo archivo sin la contraseña. El de `.data/sesiones/` sí incluye su hash, para poder recuperar tu acceso; no lo compartas. Ninguno está cifrado.
- Todo esto vive en el mismo disco. Para cubrirte si falla la computadora, guarda de vez en cuando una sesión descargada en otro lugar.
- Para empezar de cero, borra `.data/` completa.

### Importar movimientos

Acepta el CSV que exporta la app y otros con encabezados `Fecha` y `Monto`, o `Cargo` y `Abono`. También lee `Tipo`, `Categoría`, `Cuenta`, `Desde`, `Hacia`, `Descripción`, `Comercio` y `Moneda`. Antes de guardar muestra qué entra, qué ya estaba y qué renglones no se pueden leer. No importa archivos `.xlsx`: guárdalos como CSV.

Un movimiento con fecha anterior al último saldo capturado de su cuenta no cambia ese saldo.

## Actualizarla

Detén la app y corre:

```bash
git pull
npm install
npm run dev
```

Tus datos no se tocan: `.data/` no está en Git, y los cambios de la base se aplican solos al abrir.

## Qué incluye

| Módulo | Requerimientos |
|---|---|
| Calculadora de neto | CAL-01 a CAL-11 |
| Movimientos, categorías y programados | MOV-01 a MOV-11 |
| Resumen del mes, en Movimientos | RES-01 a RES-09 |
| Presupuestos | PRE-01 a PRE-08 |
| Metas, simulador y proyecciones | MET-01 a MET-09 |
| Cuentas, inversiones y patrimonio | INV-01 a INV-10 |
| Calendario con proyección de saldo y mapa de cuentas | Ideas nuevas del rediseño |

Fuera de esta versión, a propósito: todo el P1.

## Cómo está organizada

```
config/parametros-fiscales.json   Tasas, tarifas y topes con vigencia
db/migrations/                    Esquema SQL (PostgreSQL estándar)
src/domain/                       Cálculos puros: ISR, IMSS, interés compuesto, fechas, dinero
src/server/services/              Reglas de negocio y consultas, siempre por usuario
src/app/                          Pantallas y acciones de servidor
tests/                            Pruebas de cálculos y servicios
```

La base es [PGlite](https://pglite.dev): PostgreSQL dentro del proceso de Node. Para pasar a RDS se escribe otra implementación de la interfaz `Db` (`src/server/db.ts`) con `pg`; las migraciones y consultas se conservan.

## Reglas que conviene conocer

- **Dinero**: centavos enteros, nunca decimales flotantes.
- **Saldos**: último saldo capturado más los movimientos posteriores. Un movimiento con fecha anterior al saldo capturado no lo cambia, porque ese saldo ya lo incluye. Al anotarlo o editarlo se puede elegir lo contrario; un «sí» vale hasta el siguiente saldo capturado.
- **Metas**: aportar es un traspaso. Baja la cuenta, sube la meta y el patrimonio queda igual.
- **Lo que queda al mes** (para avisar si alcanza para las metas): promedio de hasta 6 meses cerrados si hay al menos 3; con menos, lo programado (ingresos − gastos − mensualidades de préstamos). El mes en curso no se usa. El pago de tarjetas no se resta porque sus compras ya son gastos.
- **Resumen del mes**: el mes en curso va hasta hoy y se compara contra los mismos días del mes anterior. Los traspasos no son gasto ni ingreso, y lo pagado con vales va aparte. Las cifras salen de `src/server/services/summary.ts`, para que el chatbot de P1 use las mismas.
- **Presupuestos**: se repiten cada mes desde el mes elegido (hasta 24 adelante) o son para uno solo. Los meses pasados no se editan.
- **Interés**: compuesto mensual con tasa anual *efectiva*, `r = (1 + i)^(1/12) − 1`, y aportaciones a fin de mes. Los escenarios usan ±3 puntos.
- **Programados**: se registran al abrir la app; si pasaron varias fechas, se ponen al corriente.
- **Deudas**: una tarjeta o préstamo es una cuenta con saldo en contra. Se le puede decir con qué cuenta se paga, y programar el pago: baja esa cuenta y baja la deuda, sin contar como gasto.
- **Tarjetas**: el pago del corte es lo que se debía al cerrar ese día menos lo pagado después; las compras del día de corte entran en ese corte. No separa meses sin intereses ni pago mínimo. El crédito disponible nunca se suma a tu dinero. En cada fecha límite el calendario descuenta lo que se debía al corte, sin registrarlo; si ya hay un pago programado en ese periodo, usa ese.
- **Vales de despensa**: cuenta aparte que solo paga las categorías elegidas. No suma a patrimonio, disponible, proyección ni a lo que queda al mes; sus compras sí cuentan en presupuestos.
- **Fecha final**: un programado se registra hasta ese día, incluido. Después aparece como terminado y se puede extender al editarlo.
- **Tasa de una deuda**: nominal anual sin IVA. El interés del mes se estima como saldo × tasa / 12 y nunca se suma solo a la deuda.
- **Simulador de deudas**: mensualidades fijas, interés de cada mes = saldo × tasa / 12, con IVA opcional. No incluye comisiones, seguros ni compras nuevas, y no cambia la deuda.
- **Sin cuenta**: un ingreso o gasto sin cuenta sale en los resúmenes, pero no mueve saldos. Inicio y Cuentas avisan y permiten asignarlos, menos los importados de un archivo.
- **Rendimiento de una cuenta**: débito y ahorro pueden llevar una tasa y siguen siendo dinero disponible. Se estima igual, antes de impuestos, y no se suma solo.
- **Proyección del saldo**: disponible en cuentas más programados y movimientos con fecha futura. Un cargo a la tarjeta cuenta hasta que se paga. Un programado sin cuenta sí cuenta en la proyección, pero al registrarse no mueve ningún saldo.
- **Cambiar una sola fecha**: desde el calendario se cambia el monto o se omite una fecha, sin tocar las demás. Cambiar la frecuencia o la próxima fecha del programado borra esos cambios.
- **Historial de patrimonio**: se calcula con los saldos y valores capturados hasta el cierre de cada mes, con el último tipo de cambio.
- **Ganancia de inversión**: posiciones, ventas y dividendos menos comisiones. Los depósitos no cuentan.

## Actualizar parámetros fiscales

Edita `config/parametros-fiscales.json`; se lee en cada cálculo. Pendientes para 2027:

1. **Tarifa de ISR**: agrega el Anexo 8 de la RMF 2027 cuando se publique y apunta a él los periodos de 2027.
2. **UMA**: cambia `umaDiaria` del periodo `2027-02` cuando INEGI la publique.
3. Quita el texto correspondiente de `provisionales` para que desaparezca el aviso.

El subsidio 2027 (17.82% en enero, 17.13% desde febrero, tope de $12,699.39) ya está capturado, según el decreto del DOF del 28-12-2026. En actividad empresarial, la tarifa acumulada se obtiene multiplicando la mensual por el número de mes; puede diferir centavos de la publicada.

**Falta la validación** de las reglas fiscales por la persona responsable y la comparación con recibos reales.

## Antes de publicarla en internet

`MODO_LOCAL=false` (sin archivos de sesión en disco ni sesión de prueba), HTTPS con `COOKIE_SECURE=true`, límite de intentos de acceso, correo para recuperar contraseña, cifrado en reposo, aviso de privacidad y consentimiento, y una revisión de seguridad.

# Cuentas Claras

App web de finanzas personales para México. Esta primera versión corre completa en tu computadora: sin Docker, sin base de datos que instalar y sin conexión a bancos.

## Correrla

Necesitas [Node.js](https://nodejs.org) 20.9 o posterior.

```bash
npm install
npm run dev
```

Abre http://localhost:3000, crea una cuenta y agrega tu dinero actual, o elige **Cargar datos de ejemplo**.

| Comando | Qué hace |
|---|---|
| `npm run dev` | Corre la app en modo desarrollo |
| `npm test` | Corre las pruebas |
| `npm run typecheck` | Revisa los tipos |
| `npm run build` y `npm start` | Compila y corre la versión de producción |

- **Tus datos** están en `.data/`. Para respaldarlos, detén la app y copia la carpeta. Para empezar de cero, bórrala. No está cifrada.
- **Corre una sola instancia a la vez**: dos procesos sobre la misma carpeta pueden dañar la base.
- **Olvidé mi contraseña**: el enlace aparece en la terminal, porque aún no hay servicio de correo. Si usas otro puerto, define `APP_URL`.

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
| Presupuestos | PRE-01 a PRE-08 |
| Metas, simulador y proyecciones | MET-01 a MET-09 |
| Cuentas, inversiones y patrimonio | INV-01 a INV-10 |
| Calendario con proyección de saldo y mapa de cuentas | Ideas nuevas del rediseño |

Fuera de esta versión, a propósito: resúmenes mensuales (RES) y todo el P1.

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
- **Saldos**: último saldo capturado más los movimientos posteriores. Un movimiento con fecha anterior al saldo capturado no lo cambia, porque ese saldo ya lo incluye.
- **Metas**: aportar es un traspaso. Baja la cuenta, sube la meta y el patrimonio queda igual.
- **Interés**: compuesto mensual con tasa anual *efectiva*, `r = (1 + i)^(1/12) − 1`, y aportaciones a fin de mes. Los escenarios usan ±3 puntos.
- **Programados**: se registran al abrir la app; si pasaron varias fechas, se ponen al corriente.
- **Proyección del saldo**: disponible en cuentas más programados y movimientos con fecha futura. Un cargo a la tarjeta cuenta hasta que se paga.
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

HTTPS con `COOKIE_SECURE=true`, límite de intentos de acceso, correo para recuperar contraseña, cifrado en reposo, aviso de privacidad y consentimiento, y una revisión de seguridad.

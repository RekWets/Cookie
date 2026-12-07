# Cookie — base de datos y migración

## Decisiones confirmadas

- La aplicación es personal y se utilizará desde tres dispositivos, normalmente uno a la vez.
- IndexedDB será el almacenamiento local estructurado.
- Google Drive será el punto central de sincronización cuando se implemente esa etapa.
- No se debe sobrescribir una copia central con una base local antigua sin comparar cambios.
- Los cambios se identificarán por dispositivo y operación para evitar aplicar dos veces una misma modificación.
- Las compras se registran en USD o Bs y se muestran en ambas monedas usando la tasa vigente.
- Una compra suma cantidad al inventario; el artículo conserva como precio vigente el de la compra más reciente. No se usa FIFO ni promedio ponderado.
- Cada producción de una torta terminada se registra individualmente.
- La producción puede continuar aunque el saldo teórico de un ingrediente sea negativo.
- Los lotes guardan una instantánea de cantidades y costos de ingredientes para conservar el costo histórico.
- Las ventas se fijan en USD. Los pagos pueden recibirse en USD o Bs y conservan la tasa aplicada.
- Los pagos de deudas se registran por unidades completas de productos, no por fracciones monetarias arbitrarias.

## Etapas técnicas

1. Crear IndexedDB y su esquema versionado.
2. Implementar una migración no destructiva desde las claves actuales de localStorage y desde el JSON de DulceGestión.
3. Validar recuentos, relaciones y totales antes de activar IndexedDB como almacenamiento principal.
4. Adaptar el contexto y los servicios para que las operaciones de negocio sean transaccionales.
5. Incorporar compras, gastos, planificación, producción individual y pagos por unidades.
6. Implementar sincronización incremental con Google Drive, con registro de operaciones, dispositivo de origen, última sincronización y detección de conflictos.
7. Probar restauración y recuperación antes de considerar Google Drive como copia central oficial.

## Protección de datos

- No borrar ni modificar las claves antiguas de localStorage durante la primera migración.
- No importar automáticamente datos de demostración como si fueran datos reales.
- No ejecutar ni reutilizar el SQL antiguo con instrucciones destructivas.
- Mantener la exportación JSON hasta que la migración y restauración estén verificadas.
- No guardar contraseñas ni PIN en texto plano como mecanismo de autenticación definitivo.

## Estado

La infraestructura inicial de IndexedDB está creada, pero todavía no está conectada al contexto de React. La aplicación continúa usando el almacenamiento anterior hasta completar y probar la migración.

# Cookie — base de datos y migración

## Decisiones confirmadas

- Aplicación personal utilizada desde tres dispositivos, normalmente uno a la vez.
- IndexedDB será el almacenamiento local estructurado; Google Drive será el punto central de sincronización cuando esa etapa esté implementada.
- No sobrescribir la copia central con una base local antigua sin comparar cambios.
- Identificar los cambios por dispositivo y operación para evitar aplicarlos dos veces.
- Compras en USD o Bs, mostradas en ambas monedas con la tasa vigente al registrar la operación.
- Cada compra suma cantidad; el artículo conserva el precio unitario de la compra más reciente. No FIFO ni promedio ponderado.
- La acción de reabastecimiento del inventario suma la nueva cantidad, pero reemplaza el costo unitario vigente por el de la última compra; no mezcla el costo anterior.
- Cada unidad de producto terminado se registrará individualmente.
- La producción puede continuar aunque el saldo teórico de un ingrediente quede negativo.
- Los lotes conservarán instantáneas de cantidades y costos para preservar el costo histórico.
- Ventas fijadas en USD. Pagos en USD o Bs con la tasa aplicada al momento del pago.
- Los pagos de deudas se registran por unidades completas, no por fracciones monetarias arbitrarias.

## Estado técnico verificado

- La infraestructura inicial de IndexedDB existe en `src/db`.
- `AppContext` inicializa IndexedDB al abrir la aplicación, ejecuta la migración heredada y carga desde IndexedDB las colecciones principales.
- El estado actual se persiste en IndexedDB mediante una transacción que reemplaza las colecciones principales y serializa las escrituras.
- El historial de compras está conectado al estado de la aplicación y al almacén IndexedDB `purchases`; se hidrata al iniciar y forma parte de la misma transacción de persistencia.
- El alta inicial de un insumo y cada reabastecimiento generan un registro histórico con fecha, cantidad, unidad, moneda original, tasa aplicada y equivalentes USD/Bs.
- El inventario muestra los últimos 20 movimientos de compra con los importes históricos y la tasa de cada operación; eliminar el insumo no borra su registro histórico.
- Los respaldos JSON incluyen el historial de compras y aceptan archivos anteriores sin ese campo.
- La copia de compatibilidad de compras en `localStorage` también participa en la migración segura si se reconstruye la base IndexedDB.
- El vínculo a proveedores aún no está implementado: por ahora `supplierId` se guarda como `null` y no se ofrece gestión de proveedores en la interfaz.
- `localStorage` se conserva como respaldo compatible; las escrituras de respaldo esperan a que la validación y la carga inicial terminen.
- La interfaz espera a que el almacenamiento esté listo. Si la migración detecta datos inválidos o IndexedDB falla, muestra un error y no permite operar sobre un estado parcial.
- Las colecciones vacías se respetan al recargar; no se reponen datos de demostración por confundir una colección vacía con una inexistente.
- Se creó una rama de endurecimiento para corregir el ciclo de vida de las transacciones y validar la migración antes de importar.
- La migración revisada no marca el proceso como completado si encuentra JSON inválido, colecciones mal formadas o registros sin ID.
- La migración no elimina las claves antiguas de `localStorage`; después de una carga correcta, el respaldo se actualiza con el estado vigente.
- CI ejecuta instalación de dependencias, TypeScript y build de producción; las ejecuciones más recientes de push y pull request terminaron correctamente.
- El flujo de sincronización con Google Drive todavía no está implementado.
- El modelo actual de ventas y lotes sigue siendo el modelo legado; aún no se ha migrado a pagos históricos ni a un registro por unidad terminada.

## Etapas pendientes

1. Añadir pruebas automatizadas de migración, reapertura, colecciones vacías, escrituras y recuperación de errores en navegador.
2. Separar los servicios de negocio de React y hacer transaccionales las operaciones que modifican varias entidades.
3. Definir el mapeo de los tipos legados al nuevo modelo de artículos, compras, producción por unidad, ventas y pagos.
4. Completar proveedores y captura de datos de compra (fecha editable, proveedor y compras con varias líneas); validar las compras iniciales importadas, costos vigentes, inventario negativo y producción individual.
5. Implementar pagos por unidades, tasas históricas y reportes USD/Bs.
6. Incorporar Google Drive con sincronización incremental, control de versiones, resolución de conflictos y restauración.
7. Probar el flujo completo en los tres dispositivos antes de considerar Drive como copia central oficial.

## Protección de datos

- No borrar ni modificar las claves antiguas de `localStorage` durante la primera migración.
- No importar datos de demostración como si fueran datos reales.
- No ejecutar el SQL antiguo con instrucciones destructivas.
- Mantener exportación JSON hasta verificar migración y restauración.
- No considerar el PIN actual un mecanismo de autenticación seguro: el esquema legado lo conserva en configuración y requiere rediseño antes de una publicación multiusuario.

## Seguridad operativa

IndexedDB ya está conectada al contexto de React como almacenamiento local operativo en esta fase de transición. Aún no se debe considerar lista la migración para uso con datos reales hasta completar pruebas de navegador, restauración y transacciones de negocio. Google Drive sigue desactivado; el respaldo central debe conservar versiones anteriores y nunca reemplazarse ciegamente.

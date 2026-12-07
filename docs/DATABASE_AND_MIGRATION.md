# Cookie — base de datos y migración

## Decisiones confirmadas

- Aplicación personal utilizada desde tres dispositivos, normalmente uno a la vez.
- IndexedDB será el almacenamiento local estructurado; Google Drive será el punto central de sincronización cuando esa etapa esté implementada.
- No sobrescribir la copia central con una base local antigua sin comparar cambios.
- Identificar los cambios por dispositivo y operación para evitar aplicarlos dos veces.
- Compras en USD o Bs, mostradas en ambas monedas con la tasa vigente al registrar la operación.
- Cada compra suma cantidad; el artículo conserva el precio unitario de la compra más reciente. No FIFO ni promedio ponderado.
- Cada unidad de producto terminado se registrará individualmente.
- La producción puede continuar aunque el saldo teórico de un ingrediente quede negativo.
- Los lotes conservarán instantáneas de cantidades y costos para preservar el costo histórico.
- Ventas fijadas en USD. Pagos en USD o Bs con la tasa aplicada al momento del pago.
- Los pagos de deudas se registran por unidades completas, no por fracciones monetarias arbitrarias.

## Estado técnico verificado

- La infraestructura inicial de IndexedDB existe en `src/db`.
- La aplicación principal todavía lee y escribe en `localStorage`; IndexedDB no está conectada al contexto de React.
- Se creó una rama de endurecimiento para corregir el ciclo de vida de las transacciones y validar la migración antes de importar.
- La migración revisada no marca el proceso como completado si encuentra JSON inválido, colecciones mal formadas o registros sin ID.
- La migración no elimina ni modifica las claves antiguas de `localStorage`.
- El flujo de sincronización con Google Drive todavía no está implementado.
- El modelo actual de ventas y lotes sigue siendo el modelo legado; aún no se ha migrado a pagos históricos ni a un registro por unidad terminada.

## Etapas pendientes

1. Ejecutar validación TypeScript y build en CI.
2. Definir el mapeo de los tipos legados a las entidades nuevas y probar migración con datos de prueba.
3. Conectar IndexedDB a React con una fase de lectura/escritura controlada y respaldo previo.
4. Adaptar las operaciones de compras, inventario negativo y producción individual.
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

No activar IndexedDB como fuente principal ni sincronizar con Drive hasta que la migración, restauración y pruebas de integridad hayan pasado. El respaldo central debe conservar versiones anteriores y nunca reemplazarse ciegamente.

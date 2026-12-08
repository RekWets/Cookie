import {
  COOKIE_STORES,
  type CookieStoreName,
  type SyncMetadata,
} from './schema';
import { openCookieDatabase } from './database';

const LEGACY_KEYS: Record<string, CookieStoreName> = {
  dg_config_v1: COOKIE_STORES.config,
  dg_insumos_v1: COOKIE_STORES.articles,
  dg_recetas_v1: COOKIE_STORES.recipes,
  dg_lotes_v1: COOKIE_STORES.productionBatches,
  dg_ventas_v1: COOKIE_STORES.sales,
  dg_clientes_v1: COOKIE_STORES.customers,
  dg_purchases_v1: COOKIE_STORES.purchases,
  dg_suppliers_v1: COOKIE_STORES.suppliers,
  dg_inventory_movements_v1: COOKIE_STORES.inventoryMovements,
  dg_production_records_v1: COOKIE_STORES.productionRecords,
  dg_expenses_v1: COOKIE_STORES.expenses,
  dg_payments_v1: COOKIE_STORES.payments,
  dg_equipment_v1: COOKIE_STORES.equipment,
  dg_production_plans_v1: COOKIE_STORES.productionPlans,
};

const PREVIOUS_MIGRATION_KEY = 'legacyLocalStorageMigrationV1';
const MIGRATION_KEY = 'legacyLocalStorageMigrationV2';
const PREVIOUSLY_MIGRATED_KEYS = new Set([
  'dg_config_v1', 'dg_insumos_v1', 'dg_recetas_v1', 'dg_lotes_v1',
  'dg_ventas_v1', 'dg_clientes_v1', 'dg_purchases_v1',
]);

export interface MigrationResult {
  status: 'migrated' | 'already-migrated' | 'no-legacy-data' | 'needs-review';
  imported: Record<string, number>;
  warnings: string[];
}

type PreparedEntry = {
  key: string;
  store: CookieStoreName;
  records: Array<Record<string, unknown>>;
};

/**
 * Valida todas las claves antes de escribir. Si encuentra registros mal formados,
 * no importa parcialmente ni marca la migración como completada. localStorage
 * permanece intacto para permitir revisar o repetir la operación.
 */
export async function migrateLegacyLocalStorage(): Promise<MigrationResult> {
  if (typeof localStorage === 'undefined') {
    throw new Error('localStorage no está disponible en este entorno.');
  }

  const db = await openCookieDatabase();
  const checkTx = db.transaction(COOKIE_STORES.syncMetadata, 'readonly');
  const checkDone = new Promise<void>((resolve, reject) => {
    checkTx.oncomplete = () => resolve();
    checkTx.onabort = () => reject(checkTx.error ?? new Error('No se pudo consultar el estado de migración.'));
    checkTx.onerror = () => reject(checkTx.error ?? new Error('Error consultando la migración.'));
  });
  const metadataStore = checkTx.objectStore(COOKIE_STORES.syncMetadata);
  const readMarker = (key: string) => new Promise<SyncMetadata | undefined>((resolve, reject) => {
    const request = metadataStore.get(key);
    request.onsuccess = () => resolve(request.result as SyncMetadata | undefined);
    request.onerror = () => reject(request.error ?? new Error('No se pudo leer el marcador de migración.'));
  });
  const [marker, previousMarker] = await Promise.all([
    readMarker(MIGRATION_KEY),
    readMarker(PREVIOUS_MIGRATION_KEY),
  ]);
  await checkDone;

  if (marker?.value === 'completed') {
    return { status: 'already-migrated', imported: {}, warnings: [] };
  }
  // Si V1 ya se ejecutó, no reimportar colecciones antiguas desde localStorage:
  // podrían estar desactualizadas respecto a IndexedDB. Solo importar los módulos
  // que V1 todavía no almacenaba.
  const keysToMigrate = previousMarker?.value === 'completed'
    ? Object.entries(LEGACY_KEYS).filter(([key]) => !PREVIOUSLY_MIGRATED_KEYS.has(key))
    : Object.entries(LEGACY_KEYS);

  const warnings: string[] = [];
  const prepared: PreparedEntry[] = [];

  for (const [key, store] of keysToMigrate) {
    let raw: string | null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      warnings.push(`No se pudo leer la clave ${key} del almacenamiento anterior.`);
      continue;
    }
    if (raw === null) continue;

    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      warnings.push(`La clave ${key} contiene JSON inválido.`);
      continue;
    }

    if (store === COOKIE_STORES.config) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        warnings.push(`La configuración ${key} no tiene un objeto válido.`);
        continue;
      }
      prepared.push({ key, store, records: [{ ...(value as Record<string, unknown>), id: 'app-config' }] });
      continue;
    }

    if (!Array.isArray(value)) {
      warnings.push(`La clave ${key} no contiene una colección.`);
      continue;
    }

    const records: Array<Record<string, unknown>> = [];
    value.forEach((record, index) => {
      if (!record || typeof record !== 'object' || Array.isArray(record) || typeof record.id !== 'string' || !record.id.trim()) {
        warnings.push(`Registro ${index + 1} de ${key}: falta un ID válido.`);
        return;
      }
      records.push(record as Record<string, unknown>);
    });

    if (records.length !== value.length) continue;
    prepared.push({ key, store, records });
  }

  if (warnings.length > 0) {
    return { status: 'needs-review', imported: {}, warnings };
  }
  if (prepared.length === 0) {
    return { status: 'no-legacy-data', imported: {}, warnings: [] };
  }

  const storeNames = [...new Set([
    COOKIE_STORES.syncMetadata,
    ...prepared.map((entry) => entry.store),
  ])];

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeNames, 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Migración cancelada.'));
    tx.onerror = () => reject(tx.error ?? new Error('Falló la migración.'));

    try {
      for (const entry of prepared) {
        const store = tx.objectStore(entry.store);
        for (const record of entry.records) store.put(record);
      }
      tx.objectStore(COOKIE_STORES.syncMetadata).put({
        key: MIGRATION_KEY,
        value: 'completed',
        updatedAt: new Date().toISOString(),
      } satisfies SyncMetadata);
    } catch (error) {
      try { tx.abort(); } catch { /* Ya abortada. */ }
      reject(error);
    }
  });

  const imported = Object.fromEntries(prepared.map((entry) => [entry.key, entry.records.length]));
  return { status: 'migrated', imported, warnings: [] };
}

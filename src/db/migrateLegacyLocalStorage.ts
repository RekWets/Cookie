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
};

const MIGRATION_KEY = 'legacyLocalStorageMigrationV1';

export interface MigrationResult {
  status: 'migrated' | 'already-migrated' | 'no-legacy-data';
  imported: Record<string, number>;
  warnings: string[];
}

/**
 * Copia datos antiguos a IndexedDB sin borrar ni modificar localStorage.
 * Esta función no activa IndexedDB como fuente de lectura de la interfaz:
 * esa activación debe hacerse después de validar los datos importados.
 */
export async function migrateLegacyLocalStorage(): Promise<MigrationResult> {
  const db = await openCookieDatabase();
  const checkTx = db.transaction(COOKIE_STORES.syncMetadata, 'readonly');
  const marker = await new Promise<SyncMetadata | undefined>((resolve, reject) => {
    const request = checkTx.objectStore(COOKIE_STORES.syncMetadata).get(MIGRATION_KEY);
    request.onsuccess = () => resolve(request.result as SyncMetadata | undefined);
    request.onerror = () => reject(request.error);
  });

  if (marker?.value === 'completed') {
    return { status: 'already-migrated', imported: {}, warnings: [] };
  }

  const rawEntries = Object.entries(LEGACY_KEYS)
    .map(([key, store]) => ({ key, store, raw: localStorage.getItem(key) }))
    .filter((entry): entry is { key: string; store: CookieStoreName; raw: string } => entry.raw !== null);

  if (rawEntries.length === 0) {
    return { status: 'no-legacy-data', imported: {}, warnings: [] };
  }

  const parsedEntries = rawEntries.map((entry) => ({
    ...entry,
    value: JSON.parse(entry.raw) as unknown,
  }));

  const imported: Record<string, number> = {};
  const warnings: string[] = [];
  const storeNames = [...new Set([
    COOKIE_STORES.syncMetadata,
    ...parsedEntries.map((entry) => entry.store),
  ])];

  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(storeNames, 'readwrite');

    try {
      for (const entry of parsedEntries) {
        const store = transaction.objectStore(entry.store);

        if (entry.store === COOKIE_STORES.config) {
          store.put({ ...(entry.value as Record<string, unknown>), id: 'app-config' });
          imported[entry.key] = 1;
          continue;
        }

        if (!Array.isArray(entry.value)) {
          warnings.push(`La clave ${entry.key} no contiene una colección; no se importó.`);
          imported[entry.key] = 0;
          continue;
        }

        const records = entry.value as Array<Record<string, unknown>>;
        for (const record of records) {
          if (!record || typeof record.id !== 'string') {
            warnings.push(`Se omitió un registro sin ID válido en ${entry.key}.`);
            continue;
          }
          store.put(record);
        }
        imported[entry.key] = records.length;
      }

      transaction.objectStore(COOKIE_STORES.syncMetadata).put({
        key: MIGRATION_KEY,
        value: 'completed',
        updatedAt: new Date().toISOString(),
      } satisfies SyncMetadata);
    } catch (error) {
      transaction.abort();
      reject(error);
      return;
    }

    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Falló la migración'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Migración cancelada'));
  });

  return { status: 'migrated', imported, warnings };
}

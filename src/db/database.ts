import {
  COOKIE_DB_NAME,
  COOKIE_DB_VERSION,
  COOKIE_STORES,
  type CookieStoreName,
  type IdentifiedRecord,
  type SyncMetadata,
  type SyncOperation,
} from './schema';

type StoreRecord = IdentifiedRecord | SyncMetadata | SyncOperation;
type StoreMap = Partial<Record<CookieStoreName, IDBObjectStore>>;

const STORE_NAMES = Object.values(COOKIE_STORES) as CookieStoreName[];
let databasePromise: Promise<IDBDatabase> | null = null;

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Error de IndexedDB'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Transacción cancelada'));
    transaction.onerror = () => reject(transaction.error ?? new Error('Error en transacción'));
  });
}

export function openCookieDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB no está disponible en este entorno.'));
  }

  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(COOKIE_DB_NAME, COOKIE_DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        for (const storeName of STORE_NAMES) {
          if (db.objectStoreNames.contains(storeName)) continue;
          const keyPath = storeName === COOKIE_STORES.syncMetadata ? 'key' : 'id';
          const store = db.createObjectStore(storeName, { keyPath });

          if (storeName === COOKIE_STORES.syncOperations) {
            store.createIndex('by-status', 'syncStatus', { unique: false });
            store.createIndex('by-created-at', 'occurredAt', { unique: false });
            store.createIndex('by-device', 'deviceId', { unique: false });
          }
          if (storeName === COOKIE_STORES.productionRecords) {
            store.createIndex('by-batch', 'batchId', { unique: false });
            store.createIndex('by-customer', 'customerId', { unique: false });
            store.createIndex('by-status', 'status', { unique: false });
          }
          if (storeName === COOKIE_STORES.productionBatches) {
            store.createIndex('by-recipe', 'recipeId', { unique: false });
            store.createIndex('by-customer', 'customerId', { unique: false });
            store.createIndex('by-status', 'status', { unique: false });
          }
          if (storeName === COOKIE_STORES.sales) {
            store.createIndex('by-customer', 'customerId', { unique: false });
            store.createIndex('by-date', 'soldAt', { unique: false });
          }
          if (storeName === COOKIE_STORES.purchases) {
            store.createIndex('by-date', 'purchasedAt', { unique: false });
            store.createIndex('by-supplier', 'supplierId', { unique: false });
          }
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          databasePromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        databasePromise = null;
        reject(request.error ?? new Error('No se pudo abrir la base de datos de Cookie.'));
      };
      request.onblocked = () => {
        databasePromise = null;
        reject(new Error('La actualización de Cookie está bloqueada por otra pestaña abierta.'));
      };
    });
  }
  return databasePromise;
}

export async function getRecord<T extends StoreRecord>(
  storeName: CookieStoreName,
  id: string
): Promise<T | undefined> {
  const db = await openCookieDatabase();
  const tx = db.transaction(storeName, 'readonly');
  const done = transactionDone(tx);
  const result = await requestResult(tx.objectStore(storeName).get(id)) as T | undefined;
  await done;
  return result;
}

export async function getAllRecords<T extends StoreRecord>(storeName: CookieStoreName): Promise<T[]> {
  const db = await openCookieDatabase();
  const tx = db.transaction(storeName, 'readonly');
  const done = transactionDone(tx);
  const result = await requestResult(tx.objectStore(storeName).getAll()) as T[];
  await done;
  return result;
}

export async function putRecord<T extends StoreRecord>(storeName: CookieStoreName, record: T): Promise<void> {
  const db = await openCookieDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  const done = transactionDone(tx);
  tx.objectStore(storeName).put(record);
  await done;
}

export async function putRecords<T extends StoreRecord>(storeName: CookieStoreName, records: T[]): Promise<void> {
  if (records.length === 0) return;
  const db = await openCookieDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  const done = transactionDone(tx);
  const store = tx.objectStore(storeName);
  for (const record of records) store.put(record);
  await done;
}

export async function deleteRecord(storeName: CookieStoreName, id: string): Promise<void> {
  const db = await openCookieDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  const done = transactionDone(tx);
  tx.objectStore(storeName).delete(id);
  await done;
}

/**
 * La función recibida debe ser síncrona: IndexedDB puede cerrar una transacción
 * cuando el hilo queda libre entre awaits. Encola todas las peticiones antes de
 * devolver el control y espera el evento de finalización por separado.
 */
export async function runCookieTransaction<T>(
  storeNames: CookieStoreName[],
  operation: (stores: StoreMap) => T
): Promise<T> {
  if (storeNames.length === 0) throw new Error('La transacción necesita al menos un almacén.');
  const db = await openCookieDatabase();
  const tx = db.transaction(storeNames, 'readwrite');
  const done = transactionDone(tx);
  const stores: StoreMap = {};
  for (const name of storeNames) stores[name] = tx.objectStore(name);

  try {
    const result = operation(stores);
    await done;
    return result;
  } catch (error) {
    try { tx.abort(); } catch { /* La transacción ya pudo haber terminado. */ }
    throw error;
  }
}

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await getRecord<SyncMetadata>(COOKIE_STORES.syncMetadata, 'deviceId');
  if (existing?.value) return existing.value;
  const deviceId = crypto.randomUUID();
  await putRecord(COOKIE_STORES.syncMetadata, {
    key: 'deviceId',
    value: deviceId,
    updatedAt: new Date().toISOString(),
  });
  return deviceId;
}

export async function getPendingSyncOperations(): Promise<SyncOperation[]> {
  const db = await openCookieDatabase();
  const tx = db.transaction(COOKIE_STORES.syncOperations, 'readonly');
  const done = transactionDone(tx);
  const index = tx.objectStore(COOKIE_STORES.syncOperations).index('by-status');
  const result = await requestResult(index.getAll('pending')) as SyncOperation[];
  await done;
  return result;
}


/**
 * Reemplaza el contenido de un almacén en una sola transacción.
 * Se utiliza para mantener un espejo local íntegro del estado legado mientras
 * migramos gradualmente las operaciones a servicios transaccionales.
 */
export async function replaceAllRecords<T extends IdentifiedRecord>(
  storeName: CookieStoreName,
  records: T[]
): Promise<void> {
  const db = await openCookieDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  const done = transactionDone(tx);
  const store = tx.objectStore(storeName);

  try {
    store.clear();
    for (const record of records) store.put(record);
  } catch (error) {
    try { tx.abort(); } catch { /* La transacción ya pudo haber terminado. */ }
    throw error;
  }

  await done;
}


type ApplicationSnapshot = {
  config: IdentifiedRecord;
  articles: IdentifiedRecord[];
  recipes: IdentifiedRecord[];
  productionBatches: IdentifiedRecord[];
  productionRecords: IdentifiedRecord[];
  sales: IdentifiedRecord[];
  customers: IdentifiedRecord[];
  purchases: IdentifiedRecord[];
  suppliers: IdentifiedRecord[];
  inventoryMovements: IdentifiedRecord[];
  payments: IdentifiedRecord[];
  expenses: IdentifiedRecord[];
  equipment: IdentifiedRecord[];
  productionPlans: IdentifiedRecord[];
};

let snapshotWriteQueue: Promise<void> = Promise.resolve();

/**
 * Guarda la configuración y las colecciones operativas, incluido el historial de compras, en una única transacción IndexedDB.
 * Las escrituras se serializan para que una actualización anterior no termine
 * sobrescribiendo una más reciente.
 */
export function persistApplicationSnapshot(snapshot: ApplicationSnapshot): Promise<void> {
  const write = () => runCookieTransaction(
    [
      COOKIE_STORES.config,
      COOKIE_STORES.articles,
      COOKIE_STORES.recipes,
      COOKIE_STORES.productionBatches,
      COOKIE_STORES.productionRecords,
      COOKIE_STORES.sales,
      COOKIE_STORES.customers,
      COOKIE_STORES.purchases,
      COOKIE_STORES.suppliers,
      COOKIE_STORES.inventoryMovements,
      COOKIE_STORES.payments,
      COOKIE_STORES.expenses,
      COOKIE_STORES.equipment,
      COOKIE_STORES.productionPlans,
    ],
    (stores) => {
      const collections: Array<[CookieStoreName, IdentifiedRecord[]]> = [
        [COOKIE_STORES.config, [snapshot.config]],
        [COOKIE_STORES.articles, snapshot.articles],
        [COOKIE_STORES.recipes, snapshot.recipes],
        [COOKIE_STORES.productionBatches, snapshot.productionBatches],
        [COOKIE_STORES.productionRecords, snapshot.productionRecords],
        [COOKIE_STORES.sales, snapshot.sales],
        [COOKIE_STORES.customers, snapshot.customers],
        [COOKIE_STORES.purchases, snapshot.purchases],
        [COOKIE_STORES.suppliers, snapshot.suppliers],
        [COOKIE_STORES.inventoryMovements, snapshot.inventoryMovements],
        [COOKIE_STORES.payments, snapshot.payments],
        [COOKIE_STORES.expenses, snapshot.expenses],
        [COOKIE_STORES.equipment, snapshot.equipment],
        [COOKIE_STORES.productionPlans, snapshot.productionPlans],
      ];

      for (const [name, records] of collections) {
        const store = stores[name];
        if (!store) throw new Error(`No se pudo abrir el almacén ${name}.`);
        store.clear();
        for (const record of records) store.put(record);
      }
    }
  );

  snapshotWriteQueue = snapshotWriteQueue.catch(() => undefined).then(write);
  return snapshotWriteQueue;
}

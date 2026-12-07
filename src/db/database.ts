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
          if (!db.objectStoreNames.contains(storeName)) {
            const keyPath = storeName === COOKIE_STORES.syncMetadata ? 'key' : 'id';
            const store = db.createObjectStore(storeName, { keyPath });

            if (storeName === COOKIE_STORES.syncOperations) {
              store.createIndex('by-status', 'syncStatus', { unique: false });
              store.createIndex('by-created-at', 'occurredAt', { unique: false });
              store.createIndex('by-device', 'deviceId', { unique: false });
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
  const transaction = db.transaction(storeName, 'readonly');
  const result = await requestResult(transaction.objectStore(storeName).get(id)) as T | undefined;
  await transactionDone(transaction);
  return result;
}

export async function getAllRecords<T extends StoreRecord>(
  storeName: CookieStoreName
): Promise<T[]> {
  const db = await openCookieDatabase();
  const transaction = db.transaction(storeName, 'readonly');
  const result = await requestResult(transaction.objectStore(storeName).getAll()) as T[];
  await transactionDone(transaction);
  return result;
}

export async function putRecord<T extends StoreRecord>(
  storeName: CookieStoreName,
  record: T
): Promise<void> {
  const db = await openCookieDatabase();
  const transaction = db.transaction(storeName, 'readwrite');
  transaction.objectStore(storeName).put(record);
  await transactionDone(transaction);
}

export async function putRecords<T extends StoreRecord>(
  storeName: CookieStoreName,
  records: T[]
): Promise<void> {
  if (records.length === 0) return;
  const db = await openCookieDatabase();
  const transaction = db.transaction(storeName, 'readwrite');
  const objectStore = transaction.objectStore(storeName);
  for (const record of records) objectStore.put(record);
  await transactionDone(transaction);
}

export async function deleteRecord(
  storeName: CookieStoreName,
  id: string
): Promise<void> {
  const db = await openCookieDatabase();
  const transaction = db.transaction(storeName, 'readwrite');
  transaction.objectStore(storeName).delete(id);
  await transactionDone(transaction);
}

export async function runCookieTransaction<T>(
  storeNames: CookieStoreName[],
  operation: (stores: Record<CookieStoreName, IDBObjectStore>) => Promise<T> | T
): Promise<T> {
  const db = await openCookieDatabase();
  const transaction = db.transaction(storeNames, 'readwrite');
  const stores = {} as Record<CookieStoreName, IDBObjectStore>;

  for (const storeName of storeNames) {
    stores[storeName] = transaction.objectStore(storeName);
  }

  try {
    const result = await operation(stores);
    await transactionDone(transaction);
    return result;
  } catch (error) {
    transaction.abort();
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
  const transaction = db.transaction(COOKIE_STORES.syncOperations, 'readonly');
  const index = transaction.objectStore(COOKIE_STORES.syncOperations).index('by-status');
  const result = await requestResult(index.getAll('pending')) as SyncOperation[];
  await transactionDone(transaction);
  return result;
}

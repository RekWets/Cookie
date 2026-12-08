/**
 * Esquema local de Cookie.
 *
 * La base local usa IndexedDB. Google Drive será la fuente central de sincronización,
 * pero ningún módulo debe escribir directamente en archivos de Drive.
 */

export const COOKIE_DB_NAME = 'cookie-local';
export const COOKIE_DB_VERSION = 2;

export const COOKIE_STORES = {
  config: 'config',
  articles: 'articles',
  suppliers: 'suppliers',
  purchases: 'purchases',
  inventoryMovements: 'inventoryMovements',
  recipes: 'recipes',
  productionPlans: 'productionPlans',
  productionBatches: 'productionBatches',
  productionRecords: 'productionRecords',
  customers: 'customers',
  sales: 'sales',
  payments: 'payments',
  expenses: 'expenses',
  equipment: 'equipment',
  exchangeRates: 'exchangeRates',
  activities: 'activities',
  syncOperations: 'syncOperations',
  syncMetadata: 'syncMetadata',
} as const;

export type CookieStoreName = (typeof COOKIE_STORES)[keyof typeof COOKIE_STORES];

export interface IdentifiedRecord {
  id: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SyncOperation extends IdentifiedRecord {
  id: string;
  deviceId: string;
  entity: CookieStoreName;
  entityId: string;
  action: 'create' | 'update' | 'delete';
  payload: unknown;
  occurredAt: string;
  syncStatus: 'pending' | 'synced' | 'conflict';
  syncedAt?: string;
}

export interface SyncMetadata {
  key: string;
  value: string;
  updatedAt: string;
}

export interface MoneySnapshot {
  amountUsd: number;
  amountBs: number;
  exchangeRate: number;
  currencyPaid?: 'USD' | 'VES';
}

/**
 * Cada registro de producción representa una unidad terminada individual.
 * Para tres tortas se crean tres registros, aunque compartan receta y fecha.
 */
export interface ProductionRecord extends IdentifiedRecord {
  /** Lote que agrupa las unidades producidas en una misma elaboración. */
  batchId: string;
  recipeId: string;
  productName: string;
  quantity: 1;
  purpose: 'stock' | 'customer_order';
  customerId: string | null;
  customerNameSnapshot: string | null;
  deliveryDate: string | null;
  ingredientsSnapshot: Array<{
    articleId: string;
    articleName: string;
    quantity: number;
    unit: string;
    unitCostUsd: number;
    totalCostUsd: number;
  }>;
  totalCostUsd: number;
  salePriceUsd: number;
  status: 'available' | 'reserved' | 'sold' | 'wasted';
  wasteReason?: string;
}

/**
 * Las compras guardan la moneda y tasa originales. El artículo mantiene
 * el precio vigente de la compra más reciente, no un promedio ponderado.
 */
export interface SupplierRecord extends IdentifiedRecord {
  name: string;
  phone: string;
  notes: string;
}

export interface InventoryMovement extends IdentifiedRecord {
  articleId: string;
  articleNameSnapshot: string;
  unit: string;
  previousRemaining: number;
  countedRemaining: number;
  difference: number;
  reason: string;
  occurredAt: string;
}

export interface PaymentRecord extends IdentifiedRecord {
  saleId: string;
  customerId: string;
  customerNameSnapshot: string;
  productUnitIds: string[];
  unitCount: number;
  currency: 'USD' | 'VES';
  amountOriginal: number;
  exchangeRate: number;
  amountUsd: number;
  amountBs: number;
  method: string;
  reference: string;
  paidAt: string;
  notes?: string;
}

export interface ExpenseRecord extends IdentifiedRecord {
  batchId: string;
  batchNameSnapshot: string;
  category: 'Gas' | 'Agua' | 'Electricidad' | 'Empaque' | 'Transporte' | 'Otro';
  description: string;
  currency: 'USD' | 'VES';
  amountOriginal: number;
  exchangeRate: number;
  amountUsd: number;
  amountBs: number;
  occurredAt: string;
  notes?: string;
}

export interface EquipmentRecord extends IdentifiedRecord {
  name: string;
  category: string;
  quantity: number;
  condition: 'Nuevo' | 'Bueno' | 'Requiere mantenimiento' | 'Fuera de servicio';
  availability: 'Disponible' | 'En uso' | 'Prestado' | 'Fuera de servicio';
  location?: string;
  notes?: string;
}

export interface ProductionPlan extends IdentifiedRecord {
  recipeId: string;
  recipeNameSnapshot: string;
  plannedUnits: number;
  plannedFor: string;
  customerId: string | null;
  customerNameSnapshot: string | null;
  notes?: string;
  status: 'planned' | 'cancelled';
}

export interface PurchaseRecord extends IdentifiedRecord {
  supplierId: string | null;
  /** Nombre preservado para consultar el historial aunque el proveedor sea eliminado. */
  supplierNameSnapshot?: string | null;
  purchasedAt: string;
  currency: 'USD' | 'VES';
  exchangeRate: number;
  totalUsd: number;
  totalBs: number;
  lines: Array<{
    articleId: string;
    /** Nombre histórico del insumo, independiente del catálogo actual. */
    articleNameSnapshot?: string;
    quantity: number;
    unit: string;
    unitPriceUsd: number;
    unitPriceBs: number;
    lineTotalUsd: number;
    lineTotalBs: number;
  }>;
}

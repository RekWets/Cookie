import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  Insumo,
  Receta,
  LoteProducto,
  Venta,
  Cliente,
  ConfiguracionApp,
  MaterialGastado,
  VentaStatus,
  MetodoPago,
} from '../types';
import type { EquipmentRecord, ExpenseRecord, InventoryMovement, PaymentRecord, ProductionPlan, ProductionRecord, PurchaseRecord, SupplierRecord } from '../db/schema';
import { convertUnit, isWeightUnit, isVolumeUnit } from '../utils/units';
import { COOKIE_STORES } from '../db/schema';
import { getAllRecords, persistApplicationSnapshot } from '../db/database';
import { migrateLegacyLocalStorage } from '../db/migrateLegacyLocalStorage';

interface AppContextType {
  // Estado
  config: ConfiguracionApp;
  insumos: Insumo[];
  recetas: Receta[];
  lotes: LoteProducto[];
  productionRecords: ProductionRecord[];
  expenses: ExpenseRecord[];
  payments: PaymentRecord[];
  equipment: EquipmentRecord[];
  productionPlans: ProductionPlan[];
  ventas: Venta[];
  clientes: Cliente[];
  purchases: PurchaseRecord[];
  suppliers: SupplierRecord[];
  addSupplier: (supplier: Omit<SupplierRecord, 'id' | 'createdAt'>) => SupplierRecord;
  addPurchase: (input: { supplierId: string | null; supplierNameSnapshot?: string | null; currency: 'USD' | 'VES'; purchasedAt?: string; lines: Array<{ articleId: string; quantity: number; totalCost: number }> }) => { success: boolean; error?: string };
  inventoryMovements: InventoryMovement[];
  adjustPhysicalStock: (articleId: string, countedRemaining: number, reason: string) => { success: boolean; error?: string };
  isAdminUnlocked: boolean;
  selectedLoteId: string | null;
  activeNavTab: string;
  isDarkMode: boolean;

  // Acciones de Navegación y UI
  setActiveNavTab: (tab: string) => void;
  setSelectedLoteId: (id: string | null) => void;
  toggleDarkMode: () => void;

  // Formato monetario
  formatMoney: (amount: number, forceCurrency?: 'Bs' | '$') => string;
  convertCurrency: (amount: number, from: 'Bs' | '$', to: 'Bs' | '$') => number;

  // Seguridad / Clave Admin
  verifyAdminPin: (pin: string) => boolean;
  lockAdmin: () => void;
  unlockAdmin: (pin: string) => boolean;
  executeWithAdminAuth: (action: () => void, actionDescription?: string) => void;

  // Operaciones Insumos
  addInsumo: (insumo: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>, purchaseCurrency?: 'USD' | 'VES') => void;
  updateInsumo: (insumo: Insumo) => void;
  deleteInsumo: (id: string) => { success: boolean; error?: string };
  restockInsumo: (id: string, additionalAmount: number, additionalCost: number, purchaseCurrency?: 'USD' | 'VES') => void;

  // Operaciones Recetas
  addReceta: (receta: Omit<Receta, 'id' | 'createdAt'>) => void;
  updateReceta: (receta: Receta) => void;
  deleteReceta: (id: string) => void;

  // Elaboración / Producción
  elaborarReceta: (
    recetaId: string,
    unidadesReales: number,
    escalaEtiqueta: string,
    multiplicador: number,
    orderDetails?: { purpose: 'stock' | 'customer_order'; customerId?: string | null; customerName?: string | null; deliveryDate?: string | null }
  ) => { success: boolean; error?: string; lote?: LoteProducto; records?: ProductionRecord[] };
  markProductionRecordWasted: (id: string, reason: string) => { success: boolean; error?: string };
  releaseProductionRecord: (id: string) => { success: boolean; error?: string };
  addExpense: (input: Omit<ExpenseRecord, 'id' | 'createdAt' | 'updatedAt' | 'batchNameSnapshot' | 'amountUsd' | 'amountBs' | 'exchangeRate'>) => { success: boolean; error?: string };
  deleteExpense: (id: string) => { success: boolean; error?: string };
  addEquipment: (input: Omit<EquipmentRecord, 'id' | 'createdAt' | 'updatedAt'>) => { success: boolean; error?: string };
  updateEquipment: (record: EquipmentRecord) => { success: boolean; error?: string };
  deleteEquipment: (id: string) => { success: boolean; error?: string };
  addProductionPlan: (input: { recipeId: string; plannedUnits: number; plannedFor: string; customerId?: string | null; customerName?: string | null; notes?: string }) => { success: boolean; error?: string };
  cancelProductionPlan: (id: string) => { success: boolean; error?: string };
  deleteProductionPlan: (id: string) => { success: boolean; error?: string };

  // Operaciones Lotes
  updateLote: (lote: LoteProducto) => void;
  deleteLote: (id: string) => { success: boolean; error?: string };

  // Operaciones Ventas
  addVenta: (venta: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => { success: boolean; error?: string };
  updateVentaStatus: (ventaId: string, newStatus: VentaStatus, pagadasCount?: number) => void;
  editVentaPayment: (
    ventaId: string,
    updates: {
      unidadesPagadas: number;
      paidProductUnitIds?: string[];
      paymentCurrency?: 'USD' | 'VES';
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => { success: boolean; error?: string };
  deleteVenta: (id: string) => { success: boolean; error?: string };

  // Operaciones Clientes
  addCliente: (cliente: Omit<Cliente, 'id' | 'totalComprado' | 'totalDeuda' | 'createdAt'>) => Cliente;
  updateCliente: (cliente: Cliente) => void;
  deleteCliente: (id: string) => void;

  // Configuración & Backup
  updateConfig: (newConfig: Partial<ConfiguracionApp>) => void;
  resetToDefaults: () => void;
  exportDatabaseJson: () => string;
  importDatabaseJson: (jsonString: string) => boolean;

  // Modal Auth Admin
  adminAuthModalOpen: boolean;
  adminAuthDescription: string;
  closeAdminAuthModal: () => void;

  // Recuperación de PIN por Correo
  recoveryEmailNotification: {
    to: string;
    pin: string;
    timestamp: string;
    subject: string;
  } | null;
  sendRecoveryEmail: (customEmail?: string) => { success: boolean; pin: string; email: string };
  dismissRecoveryNotification: () => void;
  assignedRecoveryPin: string | null;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

function readStoredValue<T>(key: string, fallback: T): T {
  try {
    const saved = localStorage.getItem(key);
    return saved ? (JSON.parse(saved) as T) : fallback;
  } catch {
    return fallback;
  }
}

const STORAGE_KEYS = {
  CONFIG: 'dg_config_v1',
  INSUMOS: 'dg_insumos_v1',
  RECETAS: 'dg_recetas_v1',
  LOTES: 'dg_lotes_v1',
  VENTAS: 'dg_ventas_v1',
  CLIENTES: 'dg_clientes_v1',
  DARK_MODE: 'dg_dark_mode_v1',
  EXPENSES: 'dg_expenses_v1',
  EQUIPMENT: 'dg_equipment_v1',
  PAYMENTS: 'dg_payments_v1',
  PRODUCTION_PLANS: 'dg_production_plans_v1',
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [storageReady, setStorageReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  // Configuración
  const [config, setConfig] = useState<ConfiguracionApp>(() => readStoredValue(STORAGE_KEYS.CONFIG, {
    nombreNegocio: '',
    nombreUsuario: '',
    emailAdmin: '',
    monedaPrincipal: ', setInsumos] = useState<Insumo[]>(() => readStoredValue(STORAGE_KEYS.INSUMOS, []));

  // Recetas
  const [recetas, setRecetas] = useState<Receta[]>(() => readStoredValue(STORAGE_KEYS.RECETAS, []));

  // Lotes en Venta
  const [lotes, setLotes] = useState<LoteProducto[]>(() => readStoredValue(STORAGE_KEYS.LOTES, []));
  const [productionRecords, setProductionRecords] = useState<ProductionRecord[]>(() => readStoredValue('dg_production_records_v1', []));
  const [expenses, setExpenses] = useState<ExpenseRecord[]>(() => readStoredValue(STORAGE_KEYS.EXPENSES, []));
  const [payments, setPayments] = useState<PaymentRecord[]>(() => readStoredValue(STORAGE_KEYS.PAYMENTS, []));
  const [equipment, setEquipment] = useState<EquipmentRecord[]>(() => readStoredValue(STORAGE_KEYS.EQUIPMENT, []));
  const [productionPlans, setProductionPlans] = useState<ProductionPlan[]>(() => readStoredValue(STORAGE_KEYS.PRODUCTION_PLANS, []));

  // Ventas
  const [ventas, setVentas] = useState<Venta[]>(() => readStoredValue(STORAGE_KEYS.VENTAS, []));

  // Clientes
  const [clientes, setClientes] = useState<Cliente[]>(() => readStoredValue(STORAGE_KEYS.CLIENTES, []));
  const [purchases, setPurchases] = useState<PurchaseRecord[]>(() => readStoredValue('dg_purchases_v1', []));
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>(() => readStoredValue('dg_suppliers_v1', []));
  const [inventoryMovements, setInventoryMovements] = useState<InventoryMovement[]>(() => readStoredValue('dg_inventory_movements_v1', []));

  // UI State
  const [activeNavTab, setActiveNavTab] = useState<string>('ventas');
  const [selectedLoteId, setSelectedLoteId] = useState<string | null>('lote-1');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => readStoredValue(STORAGE_KEYS.DARK_MODE, false));

  // Admin PIN Auth State
  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(false);
  const [adminAuthModalOpen, setAdminAuthModalOpen] = useState<boolean>(false);
  const [adminAuthDescription, setAdminAuthDescription] = useState<string>('');
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  // Recuperación de PIN por Correo
  const [assignedRecoveryPin, setAssignedRecoveryPin] = useState<string | null>(null);
  const [recoveryEmailNotification, setRecoveryEmailNotification] = useState<{
    to: string;
    pin: string;
    timestamp: string;
    subject: string;
  } | null>(null);

  // Inicializar IndexedDB y migrar sin borrar el respaldo legado.
  useEffect(() => {
    let cancelled = false;

    const initializeStorage = async () => {
      try {
        const migration = await migrateLegacyLocalStorage();
        if (migration.status === 'needs-review') {
          throw new Error(
            `Los datos anteriores necesitan revisión antes de abrir Cookie:\\n- ${migration.warnings.join('\\n- ')}`
          );
        }

        const [savedConfig, savedInsumos, savedRecetas, savedLotes, savedProductionRecords, savedVentas, savedClientes, savedPurchases, savedSuppliers, savedMovements, savedPayments, savedExpenses, savedEquipment, savedProductionPlans] =
          await Promise.all([
            getAllRecords<ConfiguracionApp & { id: string }>(COOKIE_STORES.config),
            getAllRecords<Insumo>(COOKIE_STORES.articles),
            getAllRecords<Receta>(COOKIE_STORES.recipes),
            getAllRecords<LoteProducto>(COOKIE_STORES.productionBatches),
            getAllRecords<ProductionRecord>(COOKIE_STORES.productionRecords),
            getAllRecords<Venta>(COOKIE_STORES.sales),
            getAllRecords<Cliente>(COOKIE_STORES.customers),
            getAllRecords<PurchaseRecord>(COOKIE_STORES.purchases),
            getAllRecords<SupplierRecord>(COOKIE_STORES.suppliers),
            getAllRecords<InventoryMovement>(COOKIE_STORES.inventoryMovements),
            getAllRecords<PaymentRecord>(COOKIE_STORES.payments),
            getAllRecords<ExpenseRecord>(COOKIE_STORES.expenses),
            getAllRecords<EquipmentRecord>(COOKIE_STORES.equipment),
            getAllRecords<ProductionPlan>(COOKIE_STORES.productionPlans),
          ]);

        if (cancelled) return;

        const hasStoredData =
          savedConfig.length > 0 ||
          savedInsumos.length > 0 ||
          savedRecetas.length > 0 ||
          savedLotes.length > 0 ||
          savedProductionRecords.length > 0 ||
          savedPayments.length > 0 ||
          savedExpenses.length > 0 ||
          savedEquipment.length > 0 ||
          savedProductionPlans.length > 0 ||
          savedVentas.length > 0 ||
          savedClientes.length > 0 ||
          savedPurchases.length > 0 ||
          savedSuppliers.length > 0 ||
          savedMovements.length > 0;

        if (hasStoredData) {
          if (savedConfig[0]) {
            const configData = Object.fromEntries(
              Object.entries(savedConfig[0]).filter(([key]) => key !== 'id')
            ) as ConfiguracionApp;
            setConfig(configData);
          }
          // Aplicar también colecciones vacías: pueden ser resultado de que el
          // usuario haya eliminado todos sus registros intencionalmente.
          setInsumos(savedInsumos);
          setRecetas(savedRecetas);
          setLotes(savedLotes);
          setProductionRecords(savedProductionRecords);
          setPayments(savedPayments);
          setExpenses(savedExpenses);
          setEquipment(savedEquipment);
          setProductionPlans(savedProductionPlans);
          setVentas(savedVentas);
          setClientes(savedClientes);
        }
        setPurchases(savedPurchases);
        setSuppliers(savedSuppliers);
        setInventoryMovements(savedMovements);

        setStorageReady(true);
      } catch (error) {
        if (!cancelled) {
          setStorageError(
            error instanceof Error ? error.message : 'No se pudo inicializar el almacenamiento local.'
          );
        }
      }
    };

    void initializeStorage();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persistir una copia estructurada en IndexedDB. localStorage se conserva
  // como respaldo compatible durante esta etapa de transición.
  useEffect(() => {
    if (!storageReady || storageError) return;

    const persist = async () => {
      await persistApplicationSnapshot({
        config: { ...config, id: 'app-config' },
        articles: insumos,
        recipes: recetas,
        productionBatches: lotes,
        productionRecords,
        sales: ventas,
        customers: clientes,
        purchases,
        suppliers,
        inventoryMovements,
        payments,
        expenses,
        equipment,
        productionPlans,
      });
    };

    void persist().catch((error: unknown) => {
      setStorageError(
        error instanceof Error ? `No se pudieron guardar los datos en IndexedDB: ${error.message}` : 'No se pudieron guardar los datos en IndexedDB.'
      );
    });
  }, [storageReady, storageError, config, insumos, recetas, lotes, productionRecords, ventas, clientes, purchases, suppliers, inventoryMovements, payments, expenses, equipment, productionPlans]);

  // Guardar en localStorage
  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(config));
  }, [config]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.INSUMOS, JSON.stringify(insumos));
  }, [insumos]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.RECETAS, JSON.stringify(recetas));
  }, [recetas]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(lotes));
  }, [lotes]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_production_records_v1', JSON.stringify(productionRecords));
  }, [storageReady, productionRecords]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(expenses));
  }, [storageReady, expenses]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.PAYMENTS, JSON.stringify(payments));
  }, [storageReady, payments]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.EQUIPMENT, JSON.stringify(equipment));
  }, [storageReady, equipment]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.PRODUCTION_PLANS, JSON.stringify(productionPlans));
  }, [storageReady, productionPlans]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.VENTAS, JSON.stringify(ventas));
  }, [ventas]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.CLIENTES, JSON.stringify(clientes));
  }, [clientes]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_purchases_v1', JSON.stringify(purchases));
  }, [storageReady, purchases]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_suppliers_v1', JSON.stringify(suppliers));
  }, [storageReady, suppliers]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_inventory_movements_v1', JSON.stringify(inventoryMovements));
  }, [storageReady, inventoryMovements]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.DARK_MODE, JSON.stringify(isDarkMode));
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  const toggleDarkMode = () => setIsDarkMode((prev) => !prev);

  // Formato monetario
  const formatMoney = useCallback(
    (amount: number, forceCurrency?: 'Bs' | '$'): string => {
      const curr = forceCurrency || config.monedaPrincipal;
      const numStr = amount.toLocaleString('es-VE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      if (curr === '$') {
        return `$ ${numStr}`;
      }
      return `${numStr} Bs`;
    },
    [config.monedaPrincipal]
  );

  const convertCurrency = useCallback(
    (amount: number, from: 'Bs' | '$', to: 'Bs' | '$'): number => {
      if (from === to) return amount;
      const rate = config.tasaCambioBsUSD || 40.0;
      if (from === 'Bs' && to === '$') return amount / rate;
      return amount * rate;
    },
    [config.tasaCambioBsUSD]
  );

  // Enviar PIN asignado al correo electrónico del Administrador
  const sendRecoveryEmail = useCallback(
    (customEmail?: string) => {
      const targetEmail = (customEmail || config.emailAdmin || 'thewest201013@gmail.com').trim();
      // Generar PIN asignado de 6 dígitos
      const generatedPin = Math.floor(100000 + Math.random() * 900000).toString();
      setAssignedRecoveryPin(generatedPin);

      const now = new Date();
      const timeStr = now.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
      const notif = {
        to: targetEmail,
        pin: generatedPin,
        timestamp: timeStr,
        subject: 'Clave / PIN Asignado de Administrador - DulceGestión',
      };
      setRecoveryEmailNotification(notif);

      return {
        success: true,
        pin: generatedPin,
        email: targetEmail,
      };
    },
    [config.emailAdmin]
  );

  const dismissRecoveryNotification = useCallback(() => {
    setRecoveryEmailNotification(null);
  }, []);

  // Seguridad Admin
  const verifyAdminPin = useCallback(
    (pin: string): boolean => {
      const cleanInput = pin.trim();
      const isMasterPin = cleanInput === config.claveAdmin.trim();
      const isAssignedPin = Boolean(assignedRecoveryPin && cleanInput === assignedRecoveryPin.trim());
      return isMasterPin || isAssignedPin;
    },
    [config.claveAdmin, assignedRecoveryPin]
  );

  const unlockAdmin = useCallback(
    (pin: string): boolean => {
      if (verifyAdminPin(pin)) {
        setIsAdminUnlocked(true);
        if (pendingAction) {
          pendingAction();
          setPendingAction(null);
        }
        setAdminAuthModalOpen(false);
        return true;
      }
      return false;
    },
    [verifyAdminPin, pendingAction]
  );

  const lockAdmin = () => {
    setIsAdminUnlocked(false);
  };

  const executeWithAdminAuth = useCallback(
    (action: () => void, actionDescription?: string) => {
      if (isAdminUnlocked) {
        action();
      } else {
        setPendingAction(() => action);
        setAdminAuthDescription(actionDescription || 'autorizar esta operación en el sistema');
        setAdminAuthModalOpen(true);
      }
    },
    [isAdminUnlocked]
  );

  const closeAdminAuthModal = () => {
    setAdminAuthModalOpen(false);
    setPendingAction(null);
  };

  // Helper para recalcular status de insumo
  const calculateInsumoStatus = (restante: number, cantidad: number) => {
    if (restante <= 0) return 'Agotado';
    if (restante <= cantidad * 0.25 || restante <= 2) return 'Por agotarse';
    return 'Disponible';
  };

  // Inventario y compras
  const createPurchaseRecord = (
    articleId: string,
    quantity: number,
    totalCost: number,
    unit: Insumo['unidad'],
    currency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES',
    articleNameSnapshot = '',
    supplierNameSnapshot: string | null = null
  ): PurchaseRecord => {
    const exchangeRate = config.tasaCambioBsUSD;
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) throw new Error('Configura una tasa de cambio válida antes de registrar la compra.');
    const totalUsd = currency === 'USD' ? totalCost : totalCost / exchangeRate;
    const totalBs = currency === 'VES' ? totalCost : totalCost * exchangeRate;

    return {
      id: `purchase-${crypto.randomUUID()}`,
      supplierId: null,
      supplierNameSnapshot: supplierNameSnapshot?.trim() || null,
      purchasedAt: new Date().toISOString(),
      currency,
      exchangeRate,
      totalUsd,
      totalBs,
      lines: [{
        articleId,
        articleNameSnapshot,
        quantity,
        unit,
        unitPriceUsd: quantity > 0 ? totalUsd / quantity : 0,
        unitPriceBs: quantity > 0 ? totalBs / quantity : 0,
        lineTotalUsd: totalUsd,
        lineTotalBs: totalBs,
      }],
    };
  };

  const convertPurchaseAmountToMainCurrency = (amount: number, currency: PurchaseRecord['currency']) => {
    const exchangeRate = config.tasaCambioBsUSD;
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) throw new Error('Configura una tasa de cambio válida antes de registrar la compra.');
    const mainCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES';
    if (currency === mainCurrency) return amount;
    return mainCurrency === 'USD' ? amount / exchangeRate : amount * exchangeRate;
  };

  const addInsumo = (
    newInsumoData: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>,
    purchaseCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES'
  ) => {
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const precioPrincipal = convertPurchaseAmountToMainCurrency(newInsumoData.precio, purchaseCurrency);
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = precioPrincipal / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      precio: precioPrincipal,
      costoPorPaquete: newInsumoData.costoPorPaquete === undefined
        ? undefined
        : convertPurchaseAmountToMainCurrency(newInsumoData.costoPorPaquete, purchaseCurrency),
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumoData.precio, newInsumo.unidad, purchaseCurrency, newInsumo.nombre, newInsumo.proveedor?.trim() || null),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // La edición de datos descriptivos no debe alterar el saldo físico ni el consumo acumulado.
    const restante = updated.restante;
    const status = calculateInsumoStatus(restante, updated.cantidad);
    setInsumos((prev) =>
      prev.map((item) =>
        item.id === updated.id
          ? {
              ...updated,
              restante,
              status,
              costoPorUnidadBase:
                updated.cantidad > 0 ? updated.precio / updated.cantidad : updated.costoPorUnidadBase,
            }
          : item
      )
    );
  };

  const deleteInsumo = (id: string): { success: boolean; error?: string } => {
    const article = insumos.find((item) => item.id === id);
    if (!article) return { success: false, error: 'El insumo ya no existe.' };
    const dependentRecipe = recetas.find((recipe) => recipe.ingredientes.some((ingredient) => ingredient.insumoId === id));
    if (dependentRecipe) return { success: false, error: `No se puede eliminar: la receta «${dependentRecipe.nombre}» todavía utiliza este insumo. Edita primero la receta.` };
    // Se conservan compras y movimientos históricos mediante sus snapshots.
    setInsumos((prev) => prev.filter((item) => item.id !== id));
    return { success: true };
  };

  const restockInsumo = (
    id: string,
    additionalAmount: number,
    additionalCost: number,
    purchaseCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES'
  ) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad, purchaseCurrency, currentItem.nombre, currentItem.proveedor?.trim() || null);
    const purchaseCostInMainCurrency = convertPurchaseAmountToMainCurrency(additionalCost, purchaseCurrency);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = purchaseCostInMainCurrency / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: purchaseCostInMainCurrency,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  const addSupplier = (data: Omit<SupplierRecord, 'id' | 'createdAt'>): SupplierRecord => {
    const name = data.name.trim();
    if (!name) throw new Error('El proveedor necesita un nombre.');
    const existing = suppliers.find((supplier) => supplier.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (existing) return existing;
    const supplier: SupplierRecord = {
      ...data,
      name,
      phone: data.phone.trim(),
      notes: data.notes.trim(),
      id: 'sup-' + crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    setSuppliers((prev) => [supplier, ...prev]);
    return supplier;
  };

  const addPurchase = (input: {
    supplierId: string | null;
    supplierNameSnapshot?: string | null;
    currency: 'USD' | 'VES';
    purchasedAt?: string;
    lines: Array<{ articleId: string; quantity: number; totalCost: number }>;
  }): { success: boolean; error?: string } => {
    if (!input.lines.length) return { success: false, error: 'Agrega al menos un insumo a la compra.' };
    if (input.supplierId && !suppliers.some((supplier) => supplier.id === input.supplierId) && !input.supplierNameSnapshot) return { success: false, error: 'El proveedor seleccionado ya no existe.' };
    const purchaseDate = input.purchasedAt ? new Date(input.purchasedAt) : new Date();
    if (Number.isNaN(purchaseDate.getTime())) return { success: false, error: 'La fecha de compra no es válida.' };
    const validated = input.lines.map((line) => {
      const article = insumos.find((item) => item.id === line.articleId);
      if (!article) throw new Error('Uno de los insumos seleccionados ya no existe.');
      if (!Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.totalCost) || line.totalCost < 0) {
        throw new Error('Revisa las cantidades y costos de la compra.');
      }
      return { line, article };
    });
    const ids = validated.map(({ line }) => line.articleId);
    if (new Set(ids).size !== ids.length) {
      return { success: false, error: 'No repitas el mismo insumo en una compra; combina sus cantidades en una sola línea.' };
    }
    const exchangeRate = config.tasaCambioBsUSD;
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      return { success: false, error: 'Configura una tasa de cambio válida antes de registrar la compra.' };
    }
    const lines = validated.map(({ line, article }) => {
      const totalUsd = input.currency === 'USD' ? line.totalCost : line.totalCost / exchangeRate;
      const totalBs = input.currency === 'VES' ? line.totalCost : line.totalCost * exchangeRate;
      return { article, quantity: line.quantity, totalUsd, totalBs, unitPriceUsd: totalUsd / line.quantity, unitPriceBs: totalBs / line.quantity };
    });
    const purchase: PurchaseRecord = {
      id: 'purchase-' + crypto.randomUUID(),
      supplierId: input.supplierId,
      supplierNameSnapshot: input.supplierId ? input.supplierNameSnapshot ?? suppliers.find((supplier) => supplier.id === input.supplierId)?.name ?? null : null,
      purchasedAt: purchaseDate.toISOString(),
      currency: input.currency,
      exchangeRate,
      totalUsd: lines.reduce((sum, line) => sum + line.totalUsd, 0),
      totalBs: lines.reduce((sum, line) => sum + line.totalBs, 0),
      lines: lines.map(({ article, quantity, totalUsd, totalBs, unitPriceUsd, unitPriceBs }) => ({
        articleId: article.id, articleNameSnapshot: article.nombre, quantity, unit: article.unidad, unitPriceUsd, unitPriceBs,
        lineTotalUsd: totalUsd, lineTotalBs: totalBs,
      })),
    };
    const mainCurrency: 'USD' | 'VES' = config.monedaPrincipal === '$' ? 'USD' : 'VES';
    setInsumos((previous) => previous.map((article) => {
      const line = lines.find((entry) => entry.article.id === article.id);
      if (!line) return article;
      const latestCost = mainCurrency === 'USD' ? line.totalUsd : line.totalBs;
      const newQuantity = article.cantidad + line.quantity;
      const newRemaining = article.restante + line.quantity;
      return {
        ...article, cantidad: newQuantity, restante: newRemaining, precio: latestCost,
        costoPorUnidadBase: latestCost / line.quantity,
        status: calculateInsumoStatus(newRemaining, newQuantity),
      };
    }));
    setPurchases((previous) => [purchase, ...previous]);
    return { success: true };
  };

  const adjustPhysicalStock = (
    articleId: string,
    countedRemaining: number,
    reason: string
  ): { success: boolean; error?: string } => {
    const article = insumos.find((item) => item.id === articleId);
    if (!article) return { success: false, error: 'El insumo ya no existe.' };
    if (!Number.isFinite(countedRemaining) || countedRemaining < 0) {
      return { success: false, error: 'La existencia física debe ser un número igual o mayor que cero.' };
    }
    if (!reason.trim()) return { success: false, error: 'Indica el motivo del ajuste físico.' };
    const occurredAt = new Date().toISOString();
    const movement: InventoryMovement = {
      id: 'movement-' + crypto.randomUUID(),
      articleId,
      articleNameSnapshot: article.nombre,
      unit: article.unidad,
      previousRemaining: article.restante,
      countedRemaining,
      difference: countedRemaining - article.restante,
      reason: reason.trim(),
      occurredAt,
    };
    setInsumos((previous) => previous.map((item) => item.id === articleId
      ? { ...item, restante: countedRemaining, status: calculateInsumoStatus(countedRemaining, item.cantidad) }
      : item
    ));
    setInventoryMovements((previous) => [movement, ...previous]);
    return { success: true };
  };

  // Recetas CRUD
  const isValidRecipe = (recipe: Pick<Receta, 'nombre' | 'porcionesBase' | 'precioSugeridoVenta' | 'ingredientes' | 'escalas' | 'precioSugeridoVentaUsd'>) => {
    const scales = recipe.escalas ?? [];
    if (!recipe.nombre.trim() || !Number.isFinite(recipe.porcionesBase) || recipe.porcionesBase <= 0 ||
      !Number.isFinite(recipe.precioSugeridoVenta) || recipe.precioSugeridoVenta < 0 ||
      (recipe.precioSugeridoVentaUsd !== undefined && (!Number.isFinite(recipe.precioSugeridoVentaUsd) || recipe.precioSugeridoVentaUsd < 0)) || recipe.ingredientes.length === 0 ||
      scales.some((scale) => !scale.etiqueta.trim() || !Number.isFinite(scale.multiplicador) || scale.multiplicador <= 0) ||
      new Set(scales.map((scale) => scale.multiplicador)).size !== scales.length) return false;
    return recipe.ingredientes.every((ingredient) => {
      const article = insumos.find((item) => item.id === ingredient.insumoId);
      const compatible = article && (ingredient.unidad === article.unidad ||
        (isWeightUnit(ingredient.unidad) && isWeightUnit(article.unidad)) ||
        (isVolumeUnit(ingredient.unidad) && isVolumeUnit(article.unidad)));
      return Boolean(compatible) && Number.isFinite(ingredient.cantidad) && ingredient.cantidad > 0;
    });
  };

  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    if (!isValidRecipe(newRecetaData)) return;
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
    if (!isValidRecipe(updated)) return;
    setRecetas((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const deleteReceta = (id: string) => {
    setRecetas((prev) => prev.filter((r) => r.id !== id));
  };

  // Elaboración / Hornear Receta
  const elaborarReceta = (
    recetaId: string,
    unidadesReales: number,
    escalaEtiqueta: string,
    multiplicador: number,
    orderDetails?: { purpose: 'stock' | 'customer_order'; customerId?: string | null; customerName?: string | null; deliveryDate?: string | null }
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };
    if (!Number.isInteger(unidadesReales) || unidadesReales <= 0) return { success: false, error: 'La cantidad producida debe ser un número entero mayor que cero.' };
    const purpose = orderDetails?.purpose ?? 'stock';
    const selectedCustomer = orderDetails?.customerId ? clientes.find((customer) => customer.id === orderDetails.customerId) : null;
    if (orderDetails?.customerId && !selectedCustomer) return { success: false, error: 'El cliente seleccionado ya no existe.' };
    const customerNameSnapshot = (orderDetails?.customerName || selectedCustomer?.nombre || '').trim();
    if (purpose === 'customer_order' && !customerNameSnapshot) return { success: false, error: 'Indica el nombre del cliente para este encargo.' };
    const matchingCustomer = selectedCustomer ?? clientes.find((customer) => customer.nombre.trim().toLocaleLowerCase() === customerNameSnapshot.toLocaleLowerCase()) ?? null;
    const orderCustomerId = purpose === 'customer_order' ? matchingCustomer?.id ?? `cli-${crypto.randomUUID()}` : null;
    const deliveryDate = orderDetails?.deliveryDate || null;
    if (deliveryDate && Number.isNaN(new Date(deliveryDate).getTime())) return { success: false, error: 'La fecha de entrega no es válida.' };
    if (!Number.isFinite(multiplicador) || multiplicador <= 0) return { success: false, error: 'El multiplicador de la receta no es válido.' };
    if (!receta.ingredientes.length) return { success: false, error: 'La receta no tiene ingredientes configurados.' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;
      if (!Number.isFinite(cantidadNecesaria) || cantidadNecesaria <= 0) {
        faltantes.push(`${ing.nombre} (cantidad de ingrediente no válida)`);
        continue;
      }

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // No se permite convertir entre dimensiones distintas (masa, volumen y unidades).
      const unidadesCompatibles = ing.unidad === insumo.unidad ||
        (isWeightUnit(ing.unidad) && isWeightUnit(insumo.unidad)) ||
        (isVolumeUnit(ing.unidad) && isVolumeUnit(insumo.unidad));
      if (!unidadesCompatibles) {
        faltantes.push(`${ing.nombre} (unidad incompatible con el insumo del inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad del insumo.
      const cantidadEnUnidadInsumo = convertUnit(cantidadNecesaria, ing.unidad, insumo.unidad);

      // Costo por unidad base de inventario
      const costoItem = cantidadEnUnidadInsumo * insumo.costoPorUnidadBase;
      costoTotalMateriales += costoItem;
      materialesGastados.push({
        insumoId: insumo.id,
        nombre: insumo.nombre,
        cantidadGastada: cantidadNecesaria,
        unidad: ing.unidad,
        cantidadDeducidaInsumo: cantidadEnUnidadInsumo,
        unidadInsumo: insumo.unidad,
        costo: costoItem,
      });
    }

    if (faltantes.length > 0) {
      return {
        success: false,
        error: `Insumos insuficientes:\n• ${faltantes.join('\n• ')}`,
      };
    }

    // Crear el cliente solo después de validar por completo la elaboración.
    if (purpose === 'customer_order' && !matchingCustomer) {
      const newCustomer: Cliente = {
        id: orderCustomerId!, nombre: customerNameSnapshot, telefono: '', referencia: 'Cliente registrado desde encargo',
        totalComprado: 0, totalDeuda: 0, createdAt: new Date().toISOString(),
      };
      setClientes((previous) => [newCustomer, ...previous]);
    }

    // Deducir el consumo real aunque el saldo teórico quede negativo.
    // Agrupar por insumo evita descontar solo la primera línea si una receta
    // referencia el mismo artículo más de una vez.
    const consumoPorInsumo = new Map<string, number>();
    for (const material of materialesGastados) {
      const cantidad = material.cantidadDeducidaInsumo ?? material.cantidadGastada;
      consumoPorInsumo.set(
        material.insumoId,
        (consumoPorInsumo.get(material.insumoId) ?? 0) + cantidad
      );
    }

    setInsumos((prevInsumos) =>
      prevInsumos.map((ins) => {
        const deduccion = consumoPorInsumo.get(ins.id);
        if (deduccion === undefined) return ins;

        const newGastada = ins.gastada + deduccion;
        const newRestante = ins.restante - deduccion;
        const newStatus = calculateInsumoStatus(newRestante, ins.cantidad);
        return {
          ...ins,
          gastada: newGastada,
          restante: newRestante,
          status: newStatus,
        };
      })
    );

    // Calcular finanzas
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
    const meses = [
      'Enero',
      'Febrero',
      'Marzo',
      'Abril',
      'Mayo',
      'Junio',
      'Julio',
      'Agosto',
      'Septiembre',
      'Octubre',
      'Noviembre',
      'Diciembre',
    ];
    const mesCarpeta = meses[now.getMonth()];

    const precioVentaUsd = receta.precioSugeridoVentaUsd ?? convertCurrency(receta.precioSugeridoVenta, config.monedaPrincipal, '$');
    const precioVenta = config.monedaPrincipal === '$' ? precioVentaUsd : precioVentaUsd * config.tasaCambioBsUSD;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${crypto.randomUUID()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: purpose === 'customer_order' ? 0 : unidadesReales,
      unidadesReservadas: purpose === 'customer_order' ? unidadesReales : 0,
      precioVenta,
      precioVentaUsd,
      costoTotalMateriales,
      costoTotalMaterialesUsd: convertCurrency(costoTotalMateriales, config.monedaPrincipal, '$'),
      costoUnitario,
      gananciaEstimada,
      status: purpose === 'customer_order' ? 'Reservadas' : 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    const unitCostUsd = convertCurrency(costoUnitario, config.monedaPrincipal, '$');
    const records: ProductionRecord[] = Array.from({ length: unidadesReales }, () => ({
      id: `product-${crypto.randomUUID()}`,
      batchId: newLote.id,
      recipeId: receta.id,
      productName: receta.nombre,
      quantity: 1,
      purpose,
      customerId: purpose === 'customer_order' ? orderCustomerId : null,
      customerNameSnapshot: purpose === 'customer_order' ? customerNameSnapshot : null,
      deliveryDate: purpose === 'customer_order' ? deliveryDate : null,
      ingredientsSnapshot: materialesGastados.map((material) => {
        const consumedQuantity = material.cantidadDeducidaInsumo ?? material.cantidadGastada;
        const unitCostMain = consumedQuantity > 0 ? material.costo / consumedQuantity : 0;
        const totalCostMain = material.costo / unidadesReales;
        return {
          articleId: material.insumoId,
          articleName: material.nombre,
          quantity: consumedQuantity / unidadesReales,
          unit: material.unidadInsumo ?? material.unidad,
          unitCostUsd: convertCurrency(unitCostMain, config.monedaPrincipal, '$'),
          totalCostUsd: convertCurrency(totalCostMain, config.monedaPrincipal, '$'),
        };
      }),
      totalCostUsd: unitCostUsd,
      salePriceUsd: newLote.precioVentaUsd ?? 0,
      status: purpose === 'customer_order' ? 'reserved' : 'available',
      createdAt: now.toISOString(),
    }));

    setLotes((prev) => [newLote, ...prev]);
    setProductionRecords((prev) => [...records, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab(purpose === 'customer_order' ? 'productos' : 'ventas');

    return { success: true, lote: newLote, records };
  };

  const markProductionRecordWasted = (id: string, reason: string): { success: boolean; error?: string } => {
    const record = productionRecords.find((item) => item.id === id);
    if (!record) return { success: false, error: 'La unidad producida ya no existe.' };
    if (record.status === 'sold' || record.status === 'wasted') return { success: false, error: 'Esta unidad ya fue vendida o marcada como merma.' };
    if (!reason.trim()) return { success: false, error: 'Indica el motivo de la merma.' };
    setProductionRecords((previous) => previous.map((item) => item.id === id
      ? { ...item, status: 'wasted', wasteReason: reason.trim(), updatedAt: new Date().toISOString() }
      : item
    ));
    setLotes((previous) => previous.map((lote) => {
      if (lote.id !== record.batchId) return lote;
      const unidadesRestantes = record.status === 'available' ? Math.max(0, lote.unidadesRestantes - 1) : lote.unidadesRestantes;
      const unidadesReservadas = record.status === 'reserved' ? Math.max(0, (lote.unidadesReservadas ?? 0) - 1) : (lote.unidadesReservadas ?? 0);
      const batchRecords = productionRecords.filter((item) => item.batchId === lote.id);
      const allUnitsWasted = batchRecords.length > 0 && batchRecords.every((item) => item.status === 'wasted' || item.id === id);
      const status = unidadesRestantes > 0 ? 'En Venta' : unidadesReservadas > 0 ? 'Reservadas' : lote.unidadesVendidas > 0 ? 'Vendidas' : allUnitsWasted ? 'Merma' : 'En proceso';
      return { ...lote, unidadesRestantes, unidadesReservadas, status };
    }));
    return { success: true };
  };

  const releaseProductionRecord = (id: string): { success: boolean; error?: string } => {
    const record = productionRecords.find((item) => item.id === id);
    if (!record) return { success: false, error: 'La unidad producida ya no existe.' };
    if (record.status !== 'reserved') return { success: false, error: 'Solo puedes liberar unidades reservadas para encargos.' };
    setProductionRecords((previous) => previous.map((item) => item.id === id
      ? { ...item, status: 'available', updatedAt: new Date().toISOString() }
      : item
    ));
    setLotes((previous) => previous.map((lote) => lote.id === record.batchId ? {
      ...lote,
      unidadesRestantes: lote.unidadesRestantes + 1,
      unidadesReservadas: Math.max(0, (lote.unidadesReservadas ?? 0) - 1),
      status: 'En Venta',
    } : lote));
    return { success: true };
  };

  const addExpense = (input: Omit<ExpenseRecord, 'id' | 'createdAt' | 'updatedAt' | 'batchNameSnapshot' | 'amountUsd' | 'amountBs' | 'exchangeRate'>): { success: boolean; error?: string } => {
    const batch = lotes.find((item) => item.id === input.batchId);
    if (!batch) return { success: false, error: 'Selecciona un lote de producción válido para asignar este gasto.' };
    if (!input.description.trim()) return { success: false, error: 'Describe el gasto.' };
    if (!Number.isFinite(input.amountOriginal) || input.amountOriginal <= 0) return { success: false, error: 'El importe debe ser mayor que cero.' };
    const exchangeRate = config.tasaCambioBsUSD > 0 ? config.tasaCambioBsUSD : 0;
    if (exchangeRate <= 0) return { success: false, error: 'Configura una tasa de cambio válida antes de registrar el gasto.' };
    const occurredDate = /^\d{4}-\d{2}-\d{2}$/.test(input.occurredAt) ? new Date(`${input.occurredAt}T12:00:00`) : new Date(input.occurredAt);
    if (Number.isNaN(occurredDate.getTime())) return { success: false, error: 'La fecha del gasto no es válida.' };
    const amountUsd = input.currency === 'USD' ? input.amountOriginal : input.amountOriginal / exchangeRate;
    const amountBs = input.currency === 'VES' ? input.amountOriginal : input.amountOriginal * exchangeRate;
    const record: ExpenseRecord = {
      ...input,
      id: `expense-${crypto.randomUUID()}`,
      batchNameSnapshot: batch.nombre,
      exchangeRate,
      amountUsd,
      amountBs,
      occurredAt: occurredDate.toISOString(),
      createdAt: new Date().toISOString(),
    };
    setExpenses((previous) => [record, ...previous]);
    return { success: true };
  };

  const deleteExpense = (id: string): { success: boolean; error?: string } => {
    if (!expenses.some((item) => item.id === id)) return { success: false, error: 'El gasto ya no existe.' };
    setExpenses((previous) => previous.filter((item) => item.id !== id));
    return { success: true };
  };

  const addEquipment = (input: Omit<EquipmentRecord, 'id' | 'createdAt' | 'updatedAt'>): { success: boolean; error?: string } => {
    if (!input.name.trim()) return { success: false, error: 'Indica el nombre del utensilio o equipo.' };
    if (!Number.isInteger(input.quantity) || input.quantity <= 0) return { success: false, error: 'La cantidad debe ser un número entero mayor que cero.' };
    const record: EquipmentRecord = {
      ...input,
      name: input.name.trim(),
      id: `equipment-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
    };
    setEquipment((previous) => [record, ...previous]);
    return { success: true };
  };

  const updateEquipment = (record: EquipmentRecord): { success: boolean; error?: string } => {
    if (!equipment.some((item) => item.id === record.id)) return { success: false, error: 'El equipo ya no existe.' };
    if (!record.name.trim() || !Number.isInteger(record.quantity) || record.quantity <= 0) return { success: false, error: 'Revisa el nombre y la cantidad del equipo.' };
    setEquipment((previous) => previous.map((item) => item.id === record.id ? { ...record, name: record.name.trim(), updatedAt: new Date().toISOString() } : item));
    return { success: true };
  };

  const deleteEquipment = (id: string): { success: boolean; error?: string } => {
    if (!equipment.some((item) => item.id === id)) return { success: false, error: 'El equipo ya no existe.' };
    setEquipment((previous) => previous.filter((item) => item.id !== id));
    return { success: true };
  };

  const addProductionPlan = (input: { recipeId: string; plannedUnits: number; plannedFor: string; customerId?: string | null; customerName?: string | null; notes?: string }): { success: boolean; error?: string } => {
    const recipe = recetas.find((item) => item.id === input.recipeId);
    if (!recipe) return { success: false, error: 'Selecciona una receta válida para planificar.' };
    if (!Number.isInteger(input.plannedUnits) || input.plannedUnits <= 0) return { success: false, error: 'La cantidad planificada debe ser un número entero mayor que cero.' };
    const plannedDate = /^\d{4}-\d{2}-\d{2}$/.test(input.plannedFor) ? new Date(`${input.plannedFor}T12:00:00`) : new Date(input.plannedFor);
    if (Number.isNaN(plannedDate.getTime())) return { success: false, error: 'La fecha planificada no es válida.' };
    const customer = input.customerId ? clientes.find((item) => item.id === input.customerId) : null;
    if (input.customerId && !customer) return { success: false, error: 'El cliente seleccionado ya no existe.' };
    const record: ProductionPlan = {
      id: `plan-${crypto.randomUUID()}`,
      recipeId: recipe.id,
      recipeNameSnapshot: recipe.nombre,
      plannedUnits: input.plannedUnits,
      plannedFor: plannedDate.toISOString(),
      customerId: customer?.id ?? null,
      customerNameSnapshot: (input.customerName || customer?.nombre || '').trim() || null,
      notes: input.notes?.trim() || '',
      status: 'planned',
      createdAt: new Date().toISOString(),
    };
    // La planificación no descuenta inventario ni crea lotes o ventas.
    setProductionPlans((previous) => [record, ...previous]);
    return { success: true };
  };

  const cancelProductionPlan = (id: string): { success: boolean; error?: string } => {
    const plan = productionPlans.find((item) => item.id === id);
    if (!plan) return { success: false, error: 'La planificación ya no existe.' };
    if (plan.status !== 'planned') return { success: false, error: 'Esta planificación ya fue cancelada.' };
    setProductionPlans((previous) => previous.map((item) => item.id === id ? { ...item, status: 'cancelled', updatedAt: new Date().toISOString() } : item));
    return { success: true };
  };

  const deleteProductionPlan = (id: string): { success: boolean; error?: string } => {
    if (!productionPlans.some((item) => item.id === id)) return { success: false, error: 'La planificación ya no existe.' };
    setProductionPlans((previous) => previous.filter((item) => item.id !== id));
    return { success: true };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string): { success: boolean; error?: string } => {
    if (!lotes.some((lote) => lote.id === id)) return { success: false, error: 'El lote ya no existe.' };
    if (productionRecords.some((record) => record.batchId === id)) return { success: false, error: 'No se puede eliminar un lote que conserva unidades individuales. Registra las ventas o mermas para conservar su trazabilidad.' };
    if (expenses.some((expense) => expense.batchId === id)) return { success: false, error: 'No se puede eliminar un lote que tiene gastos asignados; conserva la trazabilidad de sus costos.' };
    if (ventas.some((sale) => sale.loteId === id)) return { success: false, error: 'No se puede eliminar un lote con ventas registradas; conserva el historial y corrige la venta si es necesario.' };
    setLotes((prev) => prev.filter((l) => l.id !== id));
    if (selectedLoteId === id) setSelectedLoteId(null);
    return { success: true };
  };

  // Operaciones Clientes
  const addCliente = (
    data: Omit<Cliente, 'id' | 'totalComprado' | 'totalDeuda' | 'createdAt'>
  ): Cliente => {
    const newCliente: Cliente = {
      ...data,
      id: `cli-${Date.now()}`,
      totalComprado: 0,
      totalDeuda: 0,
      createdAt: new Date().toISOString(),
    };
    setClientes((prev) => [...prev, newCliente]);
    return newCliente;
  };

  const updateCliente = (updated: Cliente) => {
    setClientes((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const deleteCliente = (id: string) => {
    setClientes((prev) => prev.filter((c) => c.id !== id));
  };

  // Operaciones Ventas
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>): { success: boolean; error?: string } => {
    if (!Number.isInteger(newVentaData.cantidadComprada) || newVentaData.cantidadComprada <= 0) return { success: false, error: 'La cantidad vendida debe ser un número entero mayor que cero.' };
    if (!Number.isInteger(newVentaData.unidadesPagadas) || newVentaData.unidadesPagadas < 0 || newVentaData.unidadesPagadas > newVentaData.cantidadComprada) return { success: false, error: 'La cantidad pagada debe corresponder a unidades completas de la venta.' };
    const batchHasUnitRecords = productionRecords.some((record) => record.batchId === newVentaData.loteId);
    const availableUnitRecords = productionRecords
      .filter((record) => record.batchId === newVentaData.loteId && record.status === 'available')
      .sort((a, b) => new Date(a.createdAt || '').getTime() - new Date(b.createdAt || '').getTime());
    let selectedUnitIds: string[] = [];
    if (batchHasUnitRecords) {
      const requestedIds = newVentaData.productUnitIds;
      const selectedRecords = requestedIds
        ? requestedIds.map((id) => availableUnitRecords.find((record) => record.id === id)).filter((record): record is ProductionRecord => Boolean(record))
        : availableUnitRecords.slice(0, newVentaData.cantidadComprada);
      if (selectedRecords.length !== newVentaData.cantidadComprada || (requestedIds && (requestedIds.length !== newVentaData.cantidadComprada || new Set(requestedIds).size !== requestedIds.length))) {
        return { success: false, error: 'No hay suficientes unidades individuales disponibles para completar esta venta.' };
      }
      const assignedToAnotherCustomer = selectedRecords.find((record) => record.purpose === 'customer_order' && (
        record.customerId ? record.customerId !== newVentaData.clienteId :
          (record.customerNameSnapshot || '').trim().toLocaleLowerCase() !== newVentaData.clienteNombre.trim().toLocaleLowerCase()
      ));
      if (assignedToAnotherCustomer) return { success: false, error: `La unidad ${assignedToAnotherCustomer.id.slice(-8)} está asignada al encargo de ${assignedToAnotherCustomer.customerNameSnapshot}.` };
      selectedUnitIds = selectedRecords.map((record) => record.id);
      const paidIds = newVentaData.paidProductUnitIds ?? [];
      if (paidIds.length !== newVentaData.unidadesPagadas || new Set(paidIds).size !== paidIds.length || paidIds.some((id) => !selectedUnitIds.includes(id))) {
        return { success: false, error: 'Selecciona exactamente qué unidades de esta venta quedan pagadas.' };
      }
    }
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const exchangeRateAtPayment = config.tasaCambioBsUSD;
    if (newVentaData.unidadesPagadas > 0 && newVentaData.metodoPago === 'Ninguno') return { success: false, error: 'Selecciona un método de pago si vas a registrar unidades pagadas.' };
    if (newVentaData.unidadesPagadas > 0 && (!Number.isFinite(exchangeRateAtPayment) || exchangeRateAtPayment <= 0)) {
      return { success: false, error: 'Configura una tasa de cambio válida para registrar el cobro.' };
    }
    const saleBatch = lotes.find((batch) => batch.id === newVentaData.loteId);
    if (!saleBatch?.precioVentaUsd && config.monedaPrincipal !== '$' && (!Number.isFinite(exchangeRateAtPayment) || exchangeRateAtPayment <= 0)) {
      return { success: false, error: 'Configura una tasa de cambio válida para convertir el precio histórico a USD.' };
    }
    const priceUsd = saleBatch?.precioVentaUsd ?? (config.monedaPrincipal === '$' ? newVentaData.precioUnitario : newVentaData.precioUnitario / Math.max(exchangeRateAtPayment, 0.000001));
    const totalUsd = priceUsd * newVentaData.cantidadComprada;
    const paymentCurrency = newVentaData.paymentCurrency ?? (config.monedaPrincipal === '$' ? 'USD' : 'VES');
    const newVenta: Venta = {
      ...newVentaData,
      precioUnitarioUsd: priceUsd,
      montoTotalUsd: totalUsd,
      montoPagadoUsd: priceUsd * newVentaData.unidadesPagadas,
      montoPendienteUsd: priceUsd * (newVentaData.cantidadComprada - newVentaData.unidadesPagadas),
      paymentCurrency,
      productUnitIds: selectedUnitIds,
      paidProductUnitIds: newVentaData.paidProductUnitIds ?? [],
      id: `ven-${crypto.randomUUID()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);
    if (newVentaData.unidadesPagadas > 0) {
      const amountUsd = priceUsd * newVentaData.unidadesPagadas;
      const paymentRecord: PaymentRecord = {
        id: `payment-${crypto.randomUUID()}`,
        saleId: newVenta.id,
        customerId: newVenta.clienteId,
        customerNameSnapshot: newVenta.clienteNombre,
        productUnitIds: newVenta.paidProductUnitIds ?? [],
        unitCount: newVentaData.unidadesPagadas,
        currency: paymentCurrency,
        amountOriginal: paymentCurrency === 'USD' ? amountUsd : amountUsd * exchangeRateAtPayment,
        exchangeRate: exchangeRateAtPayment,
        amountUsd,
        amountBs: amountUsd * exchangeRateAtPayment,
        method: newVentaData.metodoPago || 'Efectivo',
        reference: newVentaData.referenciaPago || '',
        paidAt: now.toISOString(),
        createdAt: now.toISOString(),
      };
      setPayments((previous) => [paymentRecord, ...previous]);
    }
    if (selectedUnitIds.length > 0) {
      setProductionRecords((previous) => previous.map((record) => selectedUnitIds.includes(record.id)
        ? { ...record, status: 'sold', updatedAt: now.toISOString() }
        : record
      ));
    }

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesRestantes - newVentaData.cantidadComprada);
        const newStatus = newRestantes > 0 ? 'En Venta' : (lote.unidadesReservadas ?? 0) > 0 ? 'Reservadas' : 'Vendidas';
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newStatus,
        };
      })
    );

    // Actualizar totales y deuda del cliente
    setClientes((prevClientes) =>
      prevClientes.map((cli) => {
        if (cli.id !== newVentaData.clienteId) return cli;
        const newComprado = cli.totalComprado + newVentaData.montoTotal;
        const newDeuda = cli.totalDeuda + newVentaData.montoPendiente;
        return {
          ...cli,
          totalComprado: newComprado,
          totalDeuda: Math.max(0, newDeuda),
          totalCompradoUsd: (cli.totalCompradoUsd ?? (config.monedaPrincipal === '$' ? cli.totalComprado : cli.totalComprado / Math.max(config.tasaCambioBsUSD, 0.000001))) + totalUsd,
          totalDeudaUsd: Math.max(0, (cli.totalDeudaUsd ?? (config.monedaPrincipal === '$' ? cli.totalDeuda : cli.totalDeuda / Math.max(config.tasaCambioBsUSD, 0.000001))) + (newVenta.montoPendienteUsd ?? 0)),
        };
      })
    );
    return { success: true };
  };

  const updateVentaStatus = (ventaId: string, newStatus: VentaStatus, pagadasCount?: number) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        let unidadesPagadas = pagadasCount !== undefined ? pagadasCount : v.unidadesPagadas;

        if (newStatus === 'Pagado') {
          unidadesPagadas = totalUnidades;
        } else if (newStatus === 'No Pagado' || newStatus === 'Sin pagar') {
          unidadesPagadas = 0;
        }

        const unidadesSinPagar = Math.max(0, totalUnidades - unidadesPagadas);
        const montoPagado = unidadesPagadas * v.precioUnitario;
        const montoPendiente = unidadesSinPagar * v.precioUnitario;
        const productUnitIds = v.productUnitIds ?? [];
        const paidProductUnitIds = productUnitIds.length > 0
          ? newStatus === 'Pagado' ? productUnitIds
            : newStatus === 'No Pagado' || newStatus === 'Sin pagar' ? []
            : productUnitIds.slice(0, unidadesPagadas)
          : (v.paidProductUnitIds ?? []);

        // Actualizar deuda en el cliente
        const diferenciaDeuda = montoPendiente - v.montoPendiente;
        setClientes((prevCli) =>
          prevCli.map((c) =>
            c.id === v.clienteId
              ? {
                  ...c,
                  totalDeuda: Math.max(0, c.totalDeuda + diferenciaDeuda),
                }
              : c
          )
        );

        return {
          ...v,
          status: newStatus,
          unidadesPagadas,
          paidProductUnitIds,
          unidadesSinPagar,
          montoPagado,
          montoPendiente,
        };
      })
    );
  };

  const editVentaPayment = (
    ventaId: string,
    updates: {
      unidadesPagadas: number;
      paidProductUnitIds?: string[];
      paymentCurrency?: 'USD' | 'VES';
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ): { success: boolean; error?: string } => {
    const targetSale = ventas.find((sale) => sale.id === ventaId);
    if (!targetSale) return { success: false, error: 'La venta no existe.' };
    if (!Number.isInteger(updates.unidadesPagadas) || updates.unidadesPagadas < targetSale.unidadesPagadas || updates.unidadesPagadas > targetSale.cantidadComprada) return { success: false, error: 'El pago debe corresponder a unidades completas pendientes y no puede reducir cobros anteriores.' };
    const productUnitIds = targetSale.productUnitIds ?? [];
    const previouslyPaidIds = targetSale.paidProductUnitIds ?? [];
    const paidIds = updates.paidProductUnitIds ?? previouslyPaidIds;
    if (productUnitIds.length > 0 && (paidIds.length !== updates.unidadesPagadas || new Set(paidIds).size !== paidIds.length || paidIds.some((id) => !productUnitIds.includes(id)))) {
      return { success: false, error: 'Selecciona las unidades completas que quedan pagadas.' };
    }
    if (productUnitIds.length > 0 && previouslyPaidIds.some((id) => !paidIds.includes(id))) {
      return { success: false, error: 'No se pueden retirar unidades de un pago ya registrado. Registra un ajuste por separado si hubo un error.' };
    }
    if (productUnitIds.length === 0 && updates.unidadesPagadas < targetSale.unidadesPagadas) {
      return { success: false, error: 'No se puede reducir el total de unidades ya cobradas.' };
    }
    const newPaidIds = productUnitIds.length > 0 ? paidIds.filter((id) => !previouslyPaidIds.includes(id)) : [];
    const newlyPaidCount = productUnitIds.length > 0 ? newPaidIds.length : Math.max(0, updates.unidadesPagadas - targetSale.unidadesPagadas);
    const paymentRate = config.tasaCambioBsUSD;
    const effectivePaymentMethod = updates.metodoPago ?? targetSale.metodoPago;
    if (newlyPaidCount > 0 && effectivePaymentMethod === 'Ninguno') return { success: false, error: 'Selecciona un método de pago para registrar el cobro.' };
    if (newlyPaidCount > 0 && (!Number.isFinite(paymentRate) || paymentRate <= 0)) return { success: false, error: 'Configura una tasa de cambio válida para registrar el cobro.' };
    const unitPriceUsd = targetSale.precioUnitarioUsd ?? (config.monedaPrincipal === '$' ? targetSale.precioUnitario : targetSale.precioUnitario / Math.max(paymentRate, 0.000001));
    const paymentCurrency = updates.paymentCurrency ?? (config.monedaPrincipal === '$' ? 'USD' : 'VES');
    if (newlyPaidCount > 0) {
      const amountUsd = unitPriceUsd * newlyPaidCount;
      const paymentRecord: PaymentRecord = {
        id: `payment-${crypto.randomUUID()}`,
        saleId: targetSale.id,
        customerId: targetSale.clienteId,
        customerNameSnapshot: targetSale.clienteNombre,
        productUnitIds: newPaidIds,
        unitCount: newlyPaidCount,
        currency: paymentCurrency,
        amountOriginal: paymentCurrency === 'USD' ? amountUsd : amountUsd * paymentRate,
        exchangeRate: paymentRate,
        amountUsd,
        amountBs: amountUsd * paymentRate,
        method: effectivePaymentMethod,
        reference: updates.referenciaPago ?? targetSale.referenciaPago ?? '',
        paidAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      setPayments((previous) => [paymentRecord, ...previous]);
    }
    const totalUnidades = targetSale.cantidadComprada;
    const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
    const validSinPagar = Math.max(0, totalUnidades - validPagadas);
    const newMontoPagado = validPagadas * targetSale.precioUnitario;
    const newMontoPendiente = validSinPagar * targetSale.precioUnitario;
    const newMontoPagadoUsd = validPagadas * unitPriceUsd;
    const newMontoPendienteUsd = validSinPagar * unitPriceUsd;
    const newStatus: VentaStatus = validSinPagar === totalUnidades ? 'Sin pagar' : validSinPagar > 0 ? 'Debe' : 'Pagado';
    const diferenciaDeuda = newMontoPendiente - targetSale.montoPendiente;
    const oldPendingUsd = targetSale.montoPendienteUsd ?? Math.max(0, (targetSale.montoTotalUsd ?? unitPriceUsd * totalUnidades) - (targetSale.montoPagadoUsd ?? unitPriceUsd * targetSale.unidadesPagadas));
    const diferenciaDeudaUsd = newMontoPendienteUsd - oldPendingUsd;

    setClientes((previous) => previous.map((customer) => customer.id === targetSale.clienteId
      ? {
          ...customer,
          totalDeuda: Math.max(0, customer.totalDeuda + diferenciaDeuda),
          totalDeudaUsd: Math.max(0, (customer.totalDeudaUsd ?? (config.monedaPrincipal === '$' ? customer.totalDeuda : customer.totalDeuda / Math.max(config.tasaCambioBsUSD, 0.000001))) + diferenciaDeudaUsd),
        }
      : customer
    ));

    setVentas((previous) => previous.map((sale) => sale.id === ventaId ? {
      ...sale,
      unidadesPagadas: validPagadas,
      paidProductUnitIds: productUnitIds.length > 0 ? paidIds : (sale.paidProductUnitIds ?? []),
      paymentCurrency: newlyPaidCount > 0 ? paymentCurrency : sale.paymentCurrency,
      unidadesSinPagar: validSinPagar,
      montoPagado: newMontoPagado,
      montoPendiente: newMontoPendiente,
      montoPagadoUsd: newMontoPagadoUsd,
      montoPendienteUsd: newMontoPendienteUsd,
      status: newStatus,
      metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : sale.metodoPago,
      referenciaPago: updates.referenciaPago !== undefined ? updates.referenciaPago : sale.referenciaPago,
      nota: updates.nota !== undefined ? updates.nota : sale.nota,
    } : sale));
    return { success: true };
  };

  const deleteVenta = (id: string): { success: boolean; error?: string } => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return { success: false, error: 'La venta ya no existe.' };
    if (payments.some((payment) => payment.saleId === id) || ventaToDelete.unidadesPagadas > 0) {
      return { success: false, error: 'No se puede eliminar una venta con cobros registrados. Conserva el historial de pagos y registra una corrección por separado.' };
    }

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = Math.min(lote.unidadesProducidas - newVendidas - (lote.unidadesReservadas ?? 0), lote.unidadesRestantes + ventaToDelete.cantidadComprada);
        const status = newRestantes > 0 ? 'En Venta' : (lote.unidadesReservadas ?? 0) > 0 ? 'Reservadas' : newVendidas > 0 ? 'Vendidas' : 'En proceso';
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: Math.max(0, newRestantes),
          status,
        };
      })
    );

    // Restaurar las unidades individuales vinculadas a esta venta.
    const soldUnitIds = ventaToDelete.productUnitIds ?? [];
    if (soldUnitIds.length > 0) {
      setProductionRecords((previous) => previous.map((record) => soldUnitIds.includes(record.id)
        ? { ...record, status: 'available', updatedAt: new Date().toISOString() }
        : record
      ));
    }

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
              totalCompradoUsd: Math.max(0, (c.totalCompradoUsd ?? (config.monedaPrincipal === '$' ? c.totalComprado : c.totalComprado / Math.max(config.tasaCambioBsUSD, 0.000001))) - (ventaToDelete.montoTotalUsd ?? (config.monedaPrincipal === '$' ? ventaToDelete.montoTotal : ventaToDelete.montoTotal / Math.max(config.tasaCambioBsUSD, 0.000001)))),
              totalDeudaUsd: Math.max(0, (c.totalDeudaUsd ?? (config.monedaPrincipal === '$' ? c.totalDeuda : c.totalDeuda / Math.max(config.tasaCambioBsUSD, 0.000001))) - (ventaToDelete.montoPendienteUsd ?? (config.monedaPrincipal === '$' ? ventaToDelete.montoPendiente : ventaToDelete.montoPendiente / Math.max(config.tasaCambioBsUSD, 0.000001)))),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
    return { success: true };
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  // Reinicio de datos operativos: conserva exclusivamente el PIN administrador.
  // El resto de la configuración queda vacío para que el usuario la complete.
  const resetToDefaults = () => {
    setConfig({
      nombreNegocio: '',
      nombreUsuario: '',
      emailAdmin: '',
      monedaPrincipal: '

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      productionRecords,
      expenses,
      payments,
      equipment,
      productionPlans,
      ventas,
      clientes,
      purchases,
      suppliers,
      inventoryMovements,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      const isRecordArray = (value: unknown): boolean =>
        Array.isArray(value) && value.every((record) =>
          record !== null && typeof record === 'object' && !Array.isArray(record) &&
          typeof (record as { id?: unknown }).id === 'string' && Boolean((record as { id: string }).id.trim())
        );
      const requiredCollections = ['insumos', 'recetas', 'lotes'];
      const optionalCollections = [
        'productionRecords', 'expenses', 'payments', 'equipment', 'productionPlans',
        'ventas', 'clientes', 'purchases', 'suppliers', 'inventoryMovements',
      ];
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
      if (!requiredCollections.every((key) => isRecordArray(parsed[key]))) return false;
      if (!optionalCollections.every((key) => parsed[key] === undefined || isRecordArray(parsed[key]))) return false;
      if (parsed.config !== undefined && (!parsed.config || typeof parsed.config !== 'object' || Array.isArray(parsed.config))) return false;

      if (parsed.config) setConfig(parsed.config);
      setInsumos(parsed.insumos);
      setRecetas(parsed.recetas);
      setLotes(parsed.lotes);
      setProductionRecords(parsed.productionRecords ?? []);
      setExpenses(parsed.expenses ?? []);
      setPayments(parsed.payments ?? []);
      setEquipment(parsed.equipment ?? []);
      setProductionPlans(parsed.productionPlans ?? []);
      setVentas(parsed.ventas ?? []);
      setClientes(parsed.clientes ?? []);
      setPurchases(parsed.purchases ?? []);
      setSuppliers(parsed.suppliers ?? []);
      setInventoryMovements(parsed.inventoryMovements ?? []);
      return true;
    } catch {
      return false;
    }
  };

  if (storageError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBF9F6] p-6 text-[#2C1810]">
        <div className="max-w-xl rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-semibold">No se pudo abrir Cookie de forma segura</h1>
          <p className="mt-3 whitespace-pre-wrap text-sm text-gray-700">{storageError}</p>
          <p className="mt-3 text-sm text-gray-600">
            Los datos anteriores de localStorage no se han eliminado. Corrige el problema y vuelve a cargar la aplicación.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-lg bg-[#3E2010] px-4 py-2 text-sm font-semibold text-white"
          >
            Volver a intentar
          </button>
        </div>
      </div>
    );
  }

  if (!storageReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBF9F6] text-[#5C3D2E]">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-[#E8DFD3] border-t-[#3E2010]" />
          <p className="mt-4 text-sm font-medium">Preparando almacenamiento seguro…</p>
        </div>
      </div>
    );
  }

  return (
    <AppContext.Provider
      value={{
        config,
        insumos,
        recetas,
        lotes,
        productionRecords,
        expenses,
        payments,
        equipment,
        productionPlans,
        ventas,
        clientes,
        purchases,
        suppliers,
        addSupplier,
        addPurchase,
        inventoryMovements,
        adjustPhysicalStock,
        isAdminUnlocked,
        selectedLoteId,
        activeNavTab,
        isDarkMode,
        setActiveNavTab,
        setSelectedLoteId,
        toggleDarkMode,
        formatMoney,
        convertCurrency,
        verifyAdminPin,
        lockAdmin,
        unlockAdmin,
        executeWithAdminAuth,
        addInsumo,
        updateInsumo,
        deleteInsumo,
        restockInsumo,
        addReceta,
        updateReceta,
        deleteReceta,
        elaborarReceta,
        markProductionRecordWasted,
        releaseProductionRecord,
        addExpense,
        deleteExpense,
        addEquipment,
        updateEquipment,
        deleteEquipment,
        addProductionPlan,
        cancelProductionPlan,
        deleteProductionPlan,
        updateLote,
        deleteLote,
        addVenta,
        updateVentaStatus,
        editVentaPayment,
        deleteVenta,
        addCliente,
        updateCliente,
        deleteCliente,
        updateConfig,
        resetToDefaults,
        exportDatabaseJson,
        importDatabaseJson,
        adminAuthModalOpen,
        adminAuthDescription,
        closeAdminAuthModal,
        recoveryEmailNotification,
        sendRecoveryEmail,
        dismissRecoveryNotification,
        assignedRecoveryPin,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp debe ser usado dentro de un AppProvider');
  }
  return context;
};
,
    tasaCambioBsUSD: 0,
    claveAdmin: '1234',
    avatarUrl: '',
  }));

  // Insumos
  const [insumos, setInsumos] = useState<Insumo[]>(() => readStoredValue(STORAGE_KEYS.INSUMOS, []));

  // Recetas
  const [recetas, setRecetas] = useState<Receta[]>(() => readStoredValue(STORAGE_KEYS.RECETAS, []));

  // Lotes en Venta
  const [lotes, setLotes] = useState<LoteProducto[]>(() => readStoredValue(STORAGE_KEYS.LOTES, []));
  const [productionRecords, setProductionRecords] = useState<ProductionRecord[]>(() => readStoredValue('dg_production_records_v1', []));
  const [expenses, setExpenses] = useState<ExpenseRecord[]>(() => readStoredValue(STORAGE_KEYS.EXPENSES, []));
  const [payments, setPayments] = useState<PaymentRecord[]>(() => readStoredValue(STORAGE_KEYS.PAYMENTS, []));
  const [equipment, setEquipment] = useState<EquipmentRecord[]>(() => readStoredValue(STORAGE_KEYS.EQUIPMENT, []));
  const [productionPlans, setProductionPlans] = useState<ProductionPlan[]>(() => readStoredValue(STORAGE_KEYS.PRODUCTION_PLANS, []));

  // Ventas
  const [ventas, setVentas] = useState<Venta[]>(() => readStoredValue(STORAGE_KEYS.VENTAS, []));

  // Clientes
  const [clientes, setClientes] = useState<Cliente[]>(() => readStoredValue(STORAGE_KEYS.CLIENTES, []));
  const [purchases, setPurchases] = useState<PurchaseRecord[]>(() => readStoredValue('dg_purchases_v1', []));
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>(() => readStoredValue('dg_suppliers_v1', []));
  const [inventoryMovements, setInventoryMovements] = useState<InventoryMovement[]>(() => readStoredValue('dg_inventory_movements_v1', []));

  // UI State
  const [activeNavTab, setActiveNavTab] = useState<string>('ventas');
  const [selectedLoteId, setSelectedLoteId] = useState<string | null>('lote-1');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => readStoredValue(STORAGE_KEYS.DARK_MODE, false));

  // Admin PIN Auth State
  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(false);
  const [adminAuthModalOpen, setAdminAuthModalOpen] = useState<boolean>(false);
  const [adminAuthDescription, setAdminAuthDescription] = useState<string>('');
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  // Recuperación de PIN por Correo
  const [assignedRecoveryPin, setAssignedRecoveryPin] = useState<string | null>(null);
  const [recoveryEmailNotification, setRecoveryEmailNotification] = useState<{
    to: string;
    pin: string;
    timestamp: string;
    subject: string;
  } | null>(null);

  // Inicializar IndexedDB y migrar sin borrar el respaldo legado.
  useEffect(() => {
    let cancelled = false;

    const initializeStorage = async () => {
      try {
        const migration = await migrateLegacyLocalStorage();
        if (migration.status === 'needs-review') {
          throw new Error(
            `Los datos anteriores necesitan revisión antes de abrir Cookie:\\n- ${migration.warnings.join('\\n- ')}`
          );
        }

        const [savedConfig, savedInsumos, savedRecetas, savedLotes, savedProductionRecords, savedVentas, savedClientes, savedPurchases, savedSuppliers, savedMovements, savedPayments, savedExpenses, savedEquipment, savedProductionPlans] =
          await Promise.all([
            getAllRecords<ConfiguracionApp & { id: string }>(COOKIE_STORES.config),
            getAllRecords<Insumo>(COOKIE_STORES.articles),
            getAllRecords<Receta>(COOKIE_STORES.recipes),
            getAllRecords<LoteProducto>(COOKIE_STORES.productionBatches),
            getAllRecords<ProductionRecord>(COOKIE_STORES.productionRecords),
            getAllRecords<Venta>(COOKIE_STORES.sales),
            getAllRecords<Cliente>(COOKIE_STORES.customers),
            getAllRecords<PurchaseRecord>(COOKIE_STORES.purchases),
            getAllRecords<SupplierRecord>(COOKIE_STORES.suppliers),
            getAllRecords<InventoryMovement>(COOKIE_STORES.inventoryMovements),
            getAllRecords<PaymentRecord>(COOKIE_STORES.payments),
            getAllRecords<ExpenseRecord>(COOKIE_STORES.expenses),
            getAllRecords<EquipmentRecord>(COOKIE_STORES.equipment),
            getAllRecords<ProductionPlan>(COOKIE_STORES.productionPlans),
          ]);

        if (cancelled) return;

        const hasStoredData =
          savedConfig.length > 0 ||
          savedInsumos.length > 0 ||
          savedRecetas.length > 0 ||
          savedLotes.length > 0 ||
          savedProductionRecords.length > 0 ||
          savedPayments.length > 0 ||
          savedExpenses.length > 0 ||
          savedEquipment.length > 0 ||
          savedProductionPlans.length > 0 ||
          savedVentas.length > 0 ||
          savedClientes.length > 0 ||
          savedPurchases.length > 0 ||
          savedSuppliers.length > 0 ||
          savedMovements.length > 0;

        if (hasStoredData) {
          if (savedConfig[0]) {
            const configData = Object.fromEntries(
              Object.entries(savedConfig[0]).filter(([key]) => key !== 'id')
            ) as ConfiguracionApp;
            setConfig(configData);
          }
          // Aplicar también colecciones vacías: pueden ser resultado de que el
          // usuario haya eliminado todos sus registros intencionalmente.
          setInsumos(savedInsumos);
          setRecetas(savedRecetas);
          setLotes(savedLotes);
          setProductionRecords(savedProductionRecords);
          setPayments(savedPayments);
          setExpenses(savedExpenses);
          setEquipment(savedEquipment);
          setProductionPlans(savedProductionPlans);
          setVentas(savedVentas);
          setClientes(savedClientes);
        }
        setPurchases(savedPurchases);
        setSuppliers(savedSuppliers);
        setInventoryMovements(savedMovements);

        setStorageReady(true);
      } catch (error) {
        if (!cancelled) {
          setStorageError(
            error instanceof Error ? error.message : 'No se pudo inicializar el almacenamiento local.'
          );
        }
      }
    };

    void initializeStorage();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persistir una copia estructurada en IndexedDB. localStorage se conserva
  // como respaldo compatible durante esta etapa de transición.
  useEffect(() => {
    if (!storageReady || storageError) return;

    const persist = async () => {
      await persistApplicationSnapshot({
        config: { ...config, id: 'app-config' },
        articles: insumos,
        recipes: recetas,
        productionBatches: lotes,
        productionRecords,
        sales: ventas,
        customers: clientes,
        purchases,
        suppliers,
        inventoryMovements,
        payments,
        expenses,
        equipment,
        productionPlans,
      });
    };

    void persist().catch((error: unknown) => {
      setStorageError(
        error instanceof Error ? `No se pudieron guardar los datos en IndexedDB: ${error.message}` : 'No se pudieron guardar los datos en IndexedDB.'
      );
    });
  }, [storageReady, storageError, config, insumos, recetas, lotes, productionRecords, ventas, clientes, purchases, suppliers, inventoryMovements, payments, expenses, equipment, productionPlans]);

  // Guardar en localStorage
  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(config));
  }, [config]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.INSUMOS, JSON.stringify(insumos));
  }, [insumos]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.RECETAS, JSON.stringify(recetas));
  }, [recetas]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(lotes));
  }, [lotes]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_production_records_v1', JSON.stringify(productionRecords));
  }, [storageReady, productionRecords]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(expenses));
  }, [storageReady, expenses]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.PAYMENTS, JSON.stringify(payments));
  }, [storageReady, payments]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.EQUIPMENT, JSON.stringify(equipment));
  }, [storageReady, equipment]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.PRODUCTION_PLANS, JSON.stringify(productionPlans));
  }, [storageReady, productionPlans]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.VENTAS, JSON.stringify(ventas));
  }, [ventas]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.CLIENTES, JSON.stringify(clientes));
  }, [clientes]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_purchases_v1', JSON.stringify(purchases));
  }, [storageReady, purchases]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_suppliers_v1', JSON.stringify(suppliers));
  }, [storageReady, suppliers]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_inventory_movements_v1', JSON.stringify(inventoryMovements));
  }, [storageReady, inventoryMovements]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.DARK_MODE, JSON.stringify(isDarkMode));
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  const toggleDarkMode = () => setIsDarkMode((prev) => !prev);

  // Formato monetario
  const formatMoney = useCallback(
    (amount: number, forceCurrency?: 'Bs' | '$'): string => {
      const curr = forceCurrency || config.monedaPrincipal;
      const numStr = amount.toLocaleString('es-VE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      if (curr === '$') {
        return `$ ${numStr}`;
      }
      return `${numStr} Bs`;
    },
    [config.monedaPrincipal]
  );

  const convertCurrency = useCallback(
    (amount: number, from: 'Bs' | '$', to: 'Bs' | '$'): number => {
      if (from === to) return amount;
      const rate = config.tasaCambioBsUSD || 40.0;
      if (from === 'Bs' && to === '$') return amount / rate;
      return amount * rate;
    },
    [config.tasaCambioBsUSD]
  );

  // Enviar PIN asignado al correo electrónico del Administrador
  const sendRecoveryEmail = useCallback(
    (customEmail?: string) => {
      const targetEmail = (customEmail || config.emailAdmin || 'thewest201013@gmail.com').trim();
      // Generar PIN asignado de 6 dígitos
      const generatedPin = Math.floor(100000 + Math.random() * 900000).toString();
      setAssignedRecoveryPin(generatedPin);

      const now = new Date();
      const timeStr = now.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
      const notif = {
        to: targetEmail,
        pin: generatedPin,
        timestamp: timeStr,
        subject: 'Clave / PIN Asignado de Administrador - DulceGestión',
      };
      setRecoveryEmailNotification(notif);

      return {
        success: true,
        pin: generatedPin,
        email: targetEmail,
      };
    },
    [config.emailAdmin]
  );

  const dismissRecoveryNotification = useCallback(() => {
    setRecoveryEmailNotification(null);
  }, []);

  // Seguridad Admin
  const verifyAdminPin = useCallback(
    (pin: string): boolean => {
      const cleanInput = pin.trim();
      const isMasterPin = cleanInput === config.claveAdmin.trim();
      const isAssignedPin = Boolean(assignedRecoveryPin && cleanInput === assignedRecoveryPin.trim());
      return isMasterPin || isAssignedPin;
    },
    [config.claveAdmin, assignedRecoveryPin]
  );

  const unlockAdmin = useCallback(
    (pin: string): boolean => {
      if (verifyAdminPin(pin)) {
        setIsAdminUnlocked(true);
        if (pendingAction) {
          pendingAction();
          setPendingAction(null);
        }
        setAdminAuthModalOpen(false);
        return true;
      }
      return false;
    },
    [verifyAdminPin, pendingAction]
  );

  const lockAdmin = () => {
    setIsAdminUnlocked(false);
  };

  const executeWithAdminAuth = useCallback(
    (action: () => void, actionDescription?: string) => {
      if (isAdminUnlocked) {
        action();
      } else {
        setPendingAction(() => action);
        setAdminAuthDescription(actionDescription || 'autorizar esta operación en el sistema');
        setAdminAuthModalOpen(true);
      }
    },
    [isAdminUnlocked]
  );

  const closeAdminAuthModal = () => {
    setAdminAuthModalOpen(false);
    setPendingAction(null);
  };

  // Helper para recalcular status de insumo
  const calculateInsumoStatus = (restante: number, cantidad: number) => {
    if (restante <= 0) return 'Agotado';
    if (restante <= cantidad * 0.25 || restante <= 2) return 'Por agotarse';
    return 'Disponible';
  };

  // Inventario y compras
  const createPurchaseRecord = (
    articleId: string,
    quantity: number,
    totalCost: number,
    unit: Insumo['unidad'],
    currency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES',
    articleNameSnapshot = '',
    supplierNameSnapshot: string | null = null
  ): PurchaseRecord => {
    const exchangeRate = config.tasaCambioBsUSD;
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) throw new Error('Configura una tasa de cambio válida antes de registrar la compra.');
    const totalUsd = currency === 'USD' ? totalCost : totalCost / exchangeRate;
    const totalBs = currency === 'VES' ? totalCost : totalCost * exchangeRate;

    return {
      id: `purchase-${crypto.randomUUID()}`,
      supplierId: null,
      supplierNameSnapshot: supplierNameSnapshot?.trim() || null,
      purchasedAt: new Date().toISOString(),
      currency,
      exchangeRate,
      totalUsd,
      totalBs,
      lines: [{
        articleId,
        articleNameSnapshot,
        quantity,
        unit,
        unitPriceUsd: quantity > 0 ? totalUsd / quantity : 0,
        unitPriceBs: quantity > 0 ? totalBs / quantity : 0,
        lineTotalUsd: totalUsd,
        lineTotalBs: totalBs,
      }],
    };
  };

  const convertPurchaseAmountToMainCurrency = (amount: number, currency: PurchaseRecord['currency']) => {
    const exchangeRate = config.tasaCambioBsUSD;
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) throw new Error('Configura una tasa de cambio válida antes de registrar la compra.');
    const mainCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES';
    if (currency === mainCurrency) return amount;
    return mainCurrency === 'USD' ? amount / exchangeRate : amount * exchangeRate;
  };

  const addInsumo = (
    newInsumoData: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>,
    purchaseCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES'
  ) => {
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const precioPrincipal = convertPurchaseAmountToMainCurrency(newInsumoData.precio, purchaseCurrency);
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = precioPrincipal / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      precio: precioPrincipal,
      costoPorPaquete: newInsumoData.costoPorPaquete === undefined
        ? undefined
        : convertPurchaseAmountToMainCurrency(newInsumoData.costoPorPaquete, purchaseCurrency),
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumoData.precio, newInsumo.unidad, purchaseCurrency, newInsumo.nombre, newInsumo.proveedor?.trim() || null),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // La edición de datos descriptivos no debe alterar el saldo físico ni el consumo acumulado.
    const restante = updated.restante;
    const status = calculateInsumoStatus(restante, updated.cantidad);
    setInsumos((prev) =>
      prev.map((item) =>
        item.id === updated.id
          ? {
              ...updated,
              restante,
              status,
              costoPorUnidadBase:
                updated.cantidad > 0 ? updated.precio / updated.cantidad : updated.costoPorUnidadBase,
            }
          : item
      )
    );
  };

  const deleteInsumo = (id: string): { success: boolean; error?: string } => {
    const article = insumos.find((item) => item.id === id);
    if (!article) return { success: false, error: 'El insumo ya no existe.' };
    const dependentRecipe = recetas.find((recipe) => recipe.ingredientes.some((ingredient) => ingredient.insumoId === id));
    if (dependentRecipe) return { success: false, error: `No se puede eliminar: la receta «${dependentRecipe.nombre}» todavía utiliza este insumo. Edita primero la receta.` };
    // Se conservan compras y movimientos históricos mediante sus snapshots.
    setInsumos((prev) => prev.filter((item) => item.id !== id));
    return { success: true };
  };

  const restockInsumo = (
    id: string,
    additionalAmount: number,
    additionalCost: number,
    purchaseCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES'
  ) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad, purchaseCurrency, currentItem.nombre, currentItem.proveedor?.trim() || null);
    const purchaseCostInMainCurrency = convertPurchaseAmountToMainCurrency(additionalCost, purchaseCurrency);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = purchaseCostInMainCurrency / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: purchaseCostInMainCurrency,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  const addSupplier = (data: Omit<SupplierRecord, 'id' | 'createdAt'>): SupplierRecord => {
    const name = data.name.trim();
    if (!name) throw new Error('El proveedor necesita un nombre.');
    const existing = suppliers.find((supplier) => supplier.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (existing) return existing;
    const supplier: SupplierRecord = {
      ...data,
      name,
      phone: data.phone.trim(),
      notes: data.notes.trim(),
      id: 'sup-' + crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    setSuppliers((prev) => [supplier, ...prev]);
    return supplier;
  };

  const addPurchase = (input: {
    supplierId: string | null;
    supplierNameSnapshot?: string | null;
    currency: 'USD' | 'VES';
    purchasedAt?: string;
    lines: Array<{ articleId: string; quantity: number; totalCost: number }>;
  }): { success: boolean; error?: string } => {
    if (!input.lines.length) return { success: false, error: 'Agrega al menos un insumo a la compra.' };
    if (input.supplierId && !suppliers.some((supplier) => supplier.id === input.supplierId) && !input.supplierNameSnapshot) return { success: false, error: 'El proveedor seleccionado ya no existe.' };
    const purchaseDate = input.purchasedAt ? new Date(input.purchasedAt) : new Date();
    if (Number.isNaN(purchaseDate.getTime())) return { success: false, error: 'La fecha de compra no es válida.' };
    const validated = input.lines.map((line) => {
      const article = insumos.find((item) => item.id === line.articleId);
      if (!article) throw new Error('Uno de los insumos seleccionados ya no existe.');
      if (!Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.totalCost) || line.totalCost < 0) {
        throw new Error('Revisa las cantidades y costos de la compra.');
      }
      return { line, article };
    });
    const ids = validated.map(({ line }) => line.articleId);
    if (new Set(ids).size !== ids.length) {
      return { success: false, error: 'No repitas el mismo insumo en una compra; combina sus cantidades en una sola línea.' };
    }
    const exchangeRate = config.tasaCambioBsUSD;
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      return { success: false, error: 'Configura una tasa de cambio válida antes de registrar la compra.' };
    }
    const lines = validated.map(({ line, article }) => {
      const totalUsd = input.currency === 'USD' ? line.totalCost : line.totalCost / exchangeRate;
      const totalBs = input.currency === 'VES' ? line.totalCost : line.totalCost * exchangeRate;
      return { article, quantity: line.quantity, totalUsd, totalBs, unitPriceUsd: totalUsd / line.quantity, unitPriceBs: totalBs / line.quantity };
    });
    const purchase: PurchaseRecord = {
      id: 'purchase-' + crypto.randomUUID(),
      supplierId: input.supplierId,
      supplierNameSnapshot: input.supplierId ? input.supplierNameSnapshot ?? suppliers.find((supplier) => supplier.id === input.supplierId)?.name ?? null : null,
      purchasedAt: purchaseDate.toISOString(),
      currency: input.currency,
      exchangeRate,
      totalUsd: lines.reduce((sum, line) => sum + line.totalUsd, 0),
      totalBs: lines.reduce((sum, line) => sum + line.totalBs, 0),
      lines: lines.map(({ article, quantity, totalUsd, totalBs, unitPriceUsd, unitPriceBs }) => ({
        articleId: article.id, articleNameSnapshot: article.nombre, quantity, unit: article.unidad, unitPriceUsd, unitPriceBs,
        lineTotalUsd: totalUsd, lineTotalBs: totalBs,
      })),
    };
    const mainCurrency: 'USD' | 'VES' = config.monedaPrincipal === '$' ? 'USD' : 'VES';
    setInsumos((previous) => previous.map((article) => {
      const line = lines.find((entry) => entry.article.id === article.id);
      if (!line) return article;
      const latestCost = mainCurrency === 'USD' ? line.totalUsd : line.totalBs;
      const newQuantity = article.cantidad + line.quantity;
      const newRemaining = article.restante + line.quantity;
      return {
        ...article, cantidad: newQuantity, restante: newRemaining, precio: latestCost,
        costoPorUnidadBase: latestCost / line.quantity,
        status: calculateInsumoStatus(newRemaining, newQuantity),
      };
    }));
    setPurchases((previous) => [purchase, ...previous]);
    return { success: true };
  };

  const adjustPhysicalStock = (
    articleId: string,
    countedRemaining: number,
    reason: string
  ): { success: boolean; error?: string } => {
    const article = insumos.find((item) => item.id === articleId);
    if (!article) return { success: false, error: 'El insumo ya no existe.' };
    if (!Number.isFinite(countedRemaining) || countedRemaining < 0) {
      return { success: false, error: 'La existencia física debe ser un número igual o mayor que cero.' };
    }
    if (!reason.trim()) return { success: false, error: 'Indica el motivo del ajuste físico.' };
    const occurredAt = new Date().toISOString();
    const movement: InventoryMovement = {
      id: 'movement-' + crypto.randomUUID(),
      articleId,
      articleNameSnapshot: article.nombre,
      unit: article.unidad,
      previousRemaining: article.restante,
      countedRemaining,
      difference: countedRemaining - article.restante,
      reason: reason.trim(),
      occurredAt,
    };
    setInsumos((previous) => previous.map((item) => item.id === articleId
      ? { ...item, restante: countedRemaining, status: calculateInsumoStatus(countedRemaining, item.cantidad) }
      : item
    ));
    setInventoryMovements((previous) => [movement, ...previous]);
    return { success: true };
  };

  // Recetas CRUD
  const isValidRecipe = (recipe: Pick<Receta, 'nombre' | 'porcionesBase' | 'precioSugeridoVenta' | 'ingredientes' | 'escalas' | 'precioSugeridoVentaUsd'>) => {
    const scales = recipe.escalas ?? [];
    if (!recipe.nombre.trim() || !Number.isFinite(recipe.porcionesBase) || recipe.porcionesBase <= 0 ||
      !Number.isFinite(recipe.precioSugeridoVenta) || recipe.precioSugeridoVenta < 0 ||
      (recipe.precioSugeridoVentaUsd !== undefined && (!Number.isFinite(recipe.precioSugeridoVentaUsd) || recipe.precioSugeridoVentaUsd < 0)) || recipe.ingredientes.length === 0 ||
      scales.some((scale) => !scale.etiqueta.trim() || !Number.isFinite(scale.multiplicador) || scale.multiplicador <= 0) ||
      new Set(scales.map((scale) => scale.multiplicador)).size !== scales.length) return false;
    return recipe.ingredientes.every((ingredient) => {
      const article = insumos.find((item) => item.id === ingredient.insumoId);
      const compatible = article && (ingredient.unidad === article.unidad ||
        (isWeightUnit(ingredient.unidad) && isWeightUnit(article.unidad)) ||
        (isVolumeUnit(ingredient.unidad) && isVolumeUnit(article.unidad)));
      return Boolean(compatible) && Number.isFinite(ingredient.cantidad) && ingredient.cantidad > 0;
    });
  };

  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    if (!isValidRecipe(newRecetaData)) return;
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
    if (!isValidRecipe(updated)) return;
    setRecetas((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const deleteReceta = (id: string) => {
    setRecetas((prev) => prev.filter((r) => r.id !== id));
  };

  // Elaboración / Hornear Receta
  const elaborarReceta = (
    recetaId: string,
    unidadesReales: number,
    escalaEtiqueta: string,
    multiplicador: number,
    orderDetails?: { purpose: 'stock' | 'customer_order'; customerId?: string | null; customerName?: string | null; deliveryDate?: string | null }
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };
    if (!Number.isInteger(unidadesReales) || unidadesReales <= 0) return { success: false, error: 'La cantidad producida debe ser un número entero mayor que cero.' };
    const purpose = orderDetails?.purpose ?? 'stock';
    const selectedCustomer = orderDetails?.customerId ? clientes.find((customer) => customer.id === orderDetails.customerId) : null;
    if (orderDetails?.customerId && !selectedCustomer) return { success: false, error: 'El cliente seleccionado ya no existe.' };
    const customerNameSnapshot = (orderDetails?.customerName || selectedCustomer?.nombre || '').trim();
    if (purpose === 'customer_order' && !customerNameSnapshot) return { success: false, error: 'Indica el nombre del cliente para este encargo.' };
    const matchingCustomer = selectedCustomer ?? clientes.find((customer) => customer.nombre.trim().toLocaleLowerCase() === customerNameSnapshot.toLocaleLowerCase()) ?? null;
    const orderCustomerId = purpose === 'customer_order' ? matchingCustomer?.id ?? `cli-${crypto.randomUUID()}` : null;
    const deliveryDate = orderDetails?.deliveryDate || null;
    if (deliveryDate && Number.isNaN(new Date(deliveryDate).getTime())) return { success: false, error: 'La fecha de entrega no es válida.' };
    if (!Number.isFinite(multiplicador) || multiplicador <= 0) return { success: false, error: 'El multiplicador de la receta no es válido.' };
    if (!receta.ingredientes.length) return { success: false, error: 'La receta no tiene ingredientes configurados.' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;
      if (!Number.isFinite(cantidadNecesaria) || cantidadNecesaria <= 0) {
        faltantes.push(`${ing.nombre} (cantidad de ingrediente no válida)`);
        continue;
      }

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // No se permite convertir entre dimensiones distintas (masa, volumen y unidades).
      const unidadesCompatibles = ing.unidad === insumo.unidad ||
        (isWeightUnit(ing.unidad) && isWeightUnit(insumo.unidad)) ||
        (isVolumeUnit(ing.unidad) && isVolumeUnit(insumo.unidad));
      if (!unidadesCompatibles) {
        faltantes.push(`${ing.nombre} (unidad incompatible con el insumo del inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad del insumo.
      const cantidadEnUnidadInsumo = convertUnit(cantidadNecesaria, ing.unidad, insumo.unidad);

      // Costo por unidad base de inventario
      const costoItem = cantidadEnUnidadInsumo * insumo.costoPorUnidadBase;
      costoTotalMateriales += costoItem;
      materialesGastados.push({
        insumoId: insumo.id,
        nombre: insumo.nombre,
        cantidadGastada: cantidadNecesaria,
        unidad: ing.unidad,
        cantidadDeducidaInsumo: cantidadEnUnidadInsumo,
        unidadInsumo: insumo.unidad,
        costo: costoItem,
      });
    }

    if (faltantes.length > 0) {
      return {
        success: false,
        error: `Insumos insuficientes:\n• ${faltantes.join('\n• ')}`,
      };
    }

    // Crear el cliente solo después de validar por completo la elaboración.
    if (purpose === 'customer_order' && !matchingCustomer) {
      const newCustomer: Cliente = {
        id: orderCustomerId!, nombre: customerNameSnapshot, telefono: '', referencia: 'Cliente registrado desde encargo',
        totalComprado: 0, totalDeuda: 0, createdAt: new Date().toISOString(),
      };
      setClientes((previous) => [newCustomer, ...previous]);
    }

    // Deducir el consumo real aunque el saldo teórico quede negativo.
    // Agrupar por insumo evita descontar solo la primera línea si una receta
    // referencia el mismo artículo más de una vez.
    const consumoPorInsumo = new Map<string, number>();
    for (const material of materialesGastados) {
      const cantidad = material.cantidadDeducidaInsumo ?? material.cantidadGastada;
      consumoPorInsumo.set(
        material.insumoId,
        (consumoPorInsumo.get(material.insumoId) ?? 0) + cantidad
      );
    }

    setInsumos((prevInsumos) =>
      prevInsumos.map((ins) => {
        const deduccion = consumoPorInsumo.get(ins.id);
        if (deduccion === undefined) return ins;

        const newGastada = ins.gastada + deduccion;
        const newRestante = ins.restante - deduccion;
        const newStatus = calculateInsumoStatus(newRestante, ins.cantidad);
        return {
          ...ins,
          gastada: newGastada,
          restante: newRestante,
          status: newStatus,
        };
      })
    );

    // Calcular finanzas
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
    const meses = [
      'Enero',
      'Febrero',
      'Marzo',
      'Abril',
      'Mayo',
      'Junio',
      'Julio',
      'Agosto',
      'Septiembre',
      'Octubre',
      'Noviembre',
      'Diciembre',
    ];
    const mesCarpeta = meses[now.getMonth()];

    const precioVentaUsd = receta.precioSugeridoVentaUsd ?? convertCurrency(receta.precioSugeridoVenta, config.monedaPrincipal, '$');
    const precioVenta = config.monedaPrincipal === '$' ? precioVentaUsd : precioVentaUsd * config.tasaCambioBsUSD;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${crypto.randomUUID()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: purpose === 'customer_order' ? 0 : unidadesReales,
      unidadesReservadas: purpose === 'customer_order' ? unidadesReales : 0,
      precioVenta,
      precioVentaUsd,
      costoTotalMateriales,
      costoTotalMaterialesUsd: convertCurrency(costoTotalMateriales, config.monedaPrincipal, '$'),
      costoUnitario,
      gananciaEstimada,
      status: purpose === 'customer_order' ? 'Reservadas' : 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    const unitCostUsd = convertCurrency(costoUnitario, config.monedaPrincipal, '$');
    const records: ProductionRecord[] = Array.from({ length: unidadesReales }, () => ({
      id: `product-${crypto.randomUUID()}`,
      batchId: newLote.id,
      recipeId: receta.id,
      productName: receta.nombre,
      quantity: 1,
      purpose,
      customerId: purpose === 'customer_order' ? orderCustomerId : null,
      customerNameSnapshot: purpose === 'customer_order' ? customerNameSnapshot : null,
      deliveryDate: purpose === 'customer_order' ? deliveryDate : null,
      ingredientsSnapshot: materialesGastados.map((material) => {
        const consumedQuantity = material.cantidadDeducidaInsumo ?? material.cantidadGastada;
        const unitCostMain = consumedQuantity > 0 ? material.costo / consumedQuantity : 0;
        const totalCostMain = material.costo / unidadesReales;
        return {
          articleId: material.insumoId,
          articleName: material.nombre,
          quantity: consumedQuantity / unidadesReales,
          unit: material.unidadInsumo ?? material.unidad,
          unitCostUsd: convertCurrency(unitCostMain, config.monedaPrincipal, '$'),
          totalCostUsd: convertCurrency(totalCostMain, config.monedaPrincipal, '$'),
        };
      }),
      totalCostUsd: unitCostUsd,
      salePriceUsd: newLote.precioVentaUsd ?? 0,
      status: purpose === 'customer_order' ? 'reserved' : 'available',
      createdAt: now.toISOString(),
    }));

    setLotes((prev) => [newLote, ...prev]);
    setProductionRecords((prev) => [...records, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab(purpose === 'customer_order' ? 'productos' : 'ventas');

    return { success: true, lote: newLote, records };
  };

  const markProductionRecordWasted = (id: string, reason: string): { success: boolean; error?: string } => {
    const record = productionRecords.find((item) => item.id === id);
    if (!record) return { success: false, error: 'La unidad producida ya no existe.' };
    if (record.status === 'sold' || record.status === 'wasted') return { success: false, error: 'Esta unidad ya fue vendida o marcada como merma.' };
    if (!reason.trim()) return { success: false, error: 'Indica el motivo de la merma.' };
    setProductionRecords((previous) => previous.map((item) => item.id === id
      ? { ...item, status: 'wasted', wasteReason: reason.trim(), updatedAt: new Date().toISOString() }
      : item
    ));
    setLotes((previous) => previous.map((lote) => {
      if (lote.id !== record.batchId) return lote;
      const unidadesRestantes = record.status === 'available' ? Math.max(0, lote.unidadesRestantes - 1) : lote.unidadesRestantes;
      const unidadesReservadas = record.status === 'reserved' ? Math.max(0, (lote.unidadesReservadas ?? 0) - 1) : (lote.unidadesReservadas ?? 0);
      const batchRecords = productionRecords.filter((item) => item.batchId === lote.id);
      const allUnitsWasted = batchRecords.length > 0 && batchRecords.every((item) => item.status === 'wasted' || item.id === id);
      const status = unidadesRestantes > 0 ? 'En Venta' : unidadesReservadas > 0 ? 'Reservadas' : lote.unidadesVendidas > 0 ? 'Vendidas' : allUnitsWasted ? 'Merma' : 'En proceso';
      return { ...lote, unidadesRestantes, unidadesReservadas, status };
    }));
    return { success: true };
  };

  const releaseProductionRecord = (id: string): { success: boolean; error?: string } => {
    const record = productionRecords.find((item) => item.id === id);
    if (!record) return { success: false, error: 'La unidad producida ya no existe.' };
    if (record.status !== 'reserved') return { success: false, error: 'Solo puedes liberar unidades reservadas para encargos.' };
    setProductionRecords((previous) => previous.map((item) => item.id === id
      ? { ...item, status: 'available', updatedAt: new Date().toISOString() }
      : item
    ));
    setLotes((previous) => previous.map((lote) => lote.id === record.batchId ? {
      ...lote,
      unidadesRestantes: lote.unidadesRestantes + 1,
      unidadesReservadas: Math.max(0, (lote.unidadesReservadas ?? 0) - 1),
      status: 'En Venta',
    } : lote));
    return { success: true };
  };

  const addExpense = (input: Omit<ExpenseRecord, 'id' | 'createdAt' | 'updatedAt' | 'batchNameSnapshot' | 'amountUsd' | 'amountBs' | 'exchangeRate'>): { success: boolean; error?: string } => {
    const batch = lotes.find((item) => item.id === input.batchId);
    if (!batch) return { success: false, error: 'Selecciona un lote de producción válido para asignar este gasto.' };
    if (!input.description.trim()) return { success: false, error: 'Describe el gasto.' };
    if (!Number.isFinite(input.amountOriginal) || input.amountOriginal <= 0) return { success: false, error: 'El importe debe ser mayor que cero.' };
    const exchangeRate = config.tasaCambioBsUSD > 0 ? config.tasaCambioBsUSD : 0;
    if (exchangeRate <= 0) return { success: false, error: 'Configura una tasa de cambio válida antes de registrar el gasto.' };
    const occurredDate = /^\d{4}-\d{2}-\d{2}$/.test(input.occurredAt) ? new Date(`${input.occurredAt}T12:00:00`) : new Date(input.occurredAt);
    if (Number.isNaN(occurredDate.getTime())) return { success: false, error: 'La fecha del gasto no es válida.' };
    const amountUsd = input.currency === 'USD' ? input.amountOriginal : input.amountOriginal / exchangeRate;
    const amountBs = input.currency === 'VES' ? input.amountOriginal : input.amountOriginal * exchangeRate;
    const record: ExpenseRecord = {
      ...input,
      id: `expense-${crypto.randomUUID()}`,
      batchNameSnapshot: batch.nombre,
      exchangeRate,
      amountUsd,
      amountBs,
      occurredAt: occurredDate.toISOString(),
      createdAt: new Date().toISOString(),
    };
    setExpenses((previous) => [record, ...previous]);
    return { success: true };
  };

  const deleteExpense = (id: string): { success: boolean; error?: string } => {
    if (!expenses.some((item) => item.id === id)) return { success: false, error: 'El gasto ya no existe.' };
    setExpenses((previous) => previous.filter((item) => item.id !== id));
    return { success: true };
  };

  const addEquipment = (input: Omit<EquipmentRecord, 'id' | 'createdAt' | 'updatedAt'>): { success: boolean; error?: string } => {
    if (!input.name.trim()) return { success: false, error: 'Indica el nombre del utensilio o equipo.' };
    if (!Number.isInteger(input.quantity) || input.quantity <= 0) return { success: false, error: 'La cantidad debe ser un número entero mayor que cero.' };
    const record: EquipmentRecord = {
      ...input,
      name: input.name.trim(),
      id: `equipment-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
    };
    setEquipment((previous) => [record, ...previous]);
    return { success: true };
  };

  const updateEquipment = (record: EquipmentRecord): { success: boolean; error?: string } => {
    if (!equipment.some((item) => item.id === record.id)) return { success: false, error: 'El equipo ya no existe.' };
    if (!record.name.trim() || !Number.isInteger(record.quantity) || record.quantity <= 0) return { success: false, error: 'Revisa el nombre y la cantidad del equipo.' };
    setEquipment((previous) => previous.map((item) => item.id === record.id ? { ...record, name: record.name.trim(), updatedAt: new Date().toISOString() } : item));
    return { success: true };
  };

  const deleteEquipment = (id: string): { success: boolean; error?: string } => {
    if (!equipment.some((item) => item.id === id)) return { success: false, error: 'El equipo ya no existe.' };
    setEquipment((previous) => previous.filter((item) => item.id !== id));
    return { success: true };
  };

  const addProductionPlan = (input: { recipeId: string; plannedUnits: number; plannedFor: string; customerId?: string | null; customerName?: string | null; notes?: string }): { success: boolean; error?: string } => {
    const recipe = recetas.find((item) => item.id === input.recipeId);
    if (!recipe) return { success: false, error: 'Selecciona una receta válida para planificar.' };
    if (!Number.isInteger(input.plannedUnits) || input.plannedUnits <= 0) return { success: false, error: 'La cantidad planificada debe ser un número entero mayor que cero.' };
    const plannedDate = /^\d{4}-\d{2}-\d{2}$/.test(input.plannedFor) ? new Date(`${input.plannedFor}T12:00:00`) : new Date(input.plannedFor);
    if (Number.isNaN(plannedDate.getTime())) return { success: false, error: 'La fecha planificada no es válida.' };
    const customer = input.customerId ? clientes.find((item) => item.id === input.customerId) : null;
    if (input.customerId && !customer) return { success: false, error: 'El cliente seleccionado ya no existe.' };
    const record: ProductionPlan = {
      id: `plan-${crypto.randomUUID()}`,
      recipeId: recipe.id,
      recipeNameSnapshot: recipe.nombre,
      plannedUnits: input.plannedUnits,
      plannedFor: plannedDate.toISOString(),
      customerId: customer?.id ?? null,
      customerNameSnapshot: (input.customerName || customer?.nombre || '').trim() || null,
      notes: input.notes?.trim() || '',
      status: 'planned',
      createdAt: new Date().toISOString(),
    };
    // La planificación no descuenta inventario ni crea lotes o ventas.
    setProductionPlans((previous) => [record, ...previous]);
    return { success: true };
  };

  const cancelProductionPlan = (id: string): { success: boolean; error?: string } => {
    const plan = productionPlans.find((item) => item.id === id);
    if (!plan) return { success: false, error: 'La planificación ya no existe.' };
    if (plan.status !== 'planned') return { success: false, error: 'Esta planificación ya fue cancelada.' };
    setProductionPlans((previous) => previous.map((item) => item.id === id ? { ...item, status: 'cancelled', updatedAt: new Date().toISOString() } : item));
    return { success: true };
  };

  const deleteProductionPlan = (id: string): { success: boolean; error?: string } => {
    if (!productionPlans.some((item) => item.id === id)) return { success: false, error: 'La planificación ya no existe.' };
    setProductionPlans((previous) => previous.filter((item) => item.id !== id));
    return { success: true };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string): { success: boolean; error?: string } => {
    if (!lotes.some((lote) => lote.id === id)) return { success: false, error: 'El lote ya no existe.' };
    if (productionRecords.some((record) => record.batchId === id)) return { success: false, error: 'No se puede eliminar un lote que conserva unidades individuales. Registra las ventas o mermas para conservar su trazabilidad.' };
    if (expenses.some((expense) => expense.batchId === id)) return { success: false, error: 'No se puede eliminar un lote que tiene gastos asignados; conserva la trazabilidad de sus costos.' };
    if (ventas.some((sale) => sale.loteId === id)) return { success: false, error: 'No se puede eliminar un lote con ventas registradas; conserva el historial y corrige la venta si es necesario.' };
    setLotes((prev) => prev.filter((l) => l.id !== id));
    if (selectedLoteId === id) setSelectedLoteId(null);
    return { success: true };
  };

  // Operaciones Clientes
  const addCliente = (
    data: Omit<Cliente, 'id' | 'totalComprado' | 'totalDeuda' | 'createdAt'>
  ): Cliente => {
    const newCliente: Cliente = {
      ...data,
      id: `cli-${Date.now()}`,
      totalComprado: 0,
      totalDeuda: 0,
      createdAt: new Date().toISOString(),
    };
    setClientes((prev) => [...prev, newCliente]);
    return newCliente;
  };

  const updateCliente = (updated: Cliente) => {
    setClientes((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const deleteCliente = (id: string) => {
    setClientes((prev) => prev.filter((c) => c.id !== id));
  };

  // Operaciones Ventas
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>): { success: boolean; error?: string } => {
    if (!Number.isInteger(newVentaData.cantidadComprada) || newVentaData.cantidadComprada <= 0) return { success: false, error: 'La cantidad vendida debe ser un número entero mayor que cero.' };
    if (!Number.isInteger(newVentaData.unidadesPagadas) || newVentaData.unidadesPagadas < 0 || newVentaData.unidadesPagadas > newVentaData.cantidadComprada) return { success: false, error: 'La cantidad pagada debe corresponder a unidades completas de la venta.' };
    const batchHasUnitRecords = productionRecords.some((record) => record.batchId === newVentaData.loteId);
    const availableUnitRecords = productionRecords
      .filter((record) => record.batchId === newVentaData.loteId && record.status === 'available')
      .sort((a, b) => new Date(a.createdAt || '').getTime() - new Date(b.createdAt || '').getTime());
    let selectedUnitIds: string[] = [];
    if (batchHasUnitRecords) {
      const requestedIds = newVentaData.productUnitIds;
      const selectedRecords = requestedIds
        ? requestedIds.map((id) => availableUnitRecords.find((record) => record.id === id)).filter((record): record is ProductionRecord => Boolean(record))
        : availableUnitRecords.slice(0, newVentaData.cantidadComprada);
      if (selectedRecords.length !== newVentaData.cantidadComprada || (requestedIds && (requestedIds.length !== newVentaData.cantidadComprada || new Set(requestedIds).size !== requestedIds.length))) {
        return { success: false, error: 'No hay suficientes unidades individuales disponibles para completar esta venta.' };
      }
      const assignedToAnotherCustomer = selectedRecords.find((record) => record.purpose === 'customer_order' && (
        record.customerId ? record.customerId !== newVentaData.clienteId :
          (record.customerNameSnapshot || '').trim().toLocaleLowerCase() !== newVentaData.clienteNombre.trim().toLocaleLowerCase()
      ));
      if (assignedToAnotherCustomer) return { success: false, error: `La unidad ${assignedToAnotherCustomer.id.slice(-8)} está asignada al encargo de ${assignedToAnotherCustomer.customerNameSnapshot}.` };
      selectedUnitIds = selectedRecords.map((record) => record.id);
      const paidIds = newVentaData.paidProductUnitIds ?? [];
      if (paidIds.length !== newVentaData.unidadesPagadas || new Set(paidIds).size !== paidIds.length || paidIds.some((id) => !selectedUnitIds.includes(id))) {
        return { success: false, error: 'Selecciona exactamente qué unidades de esta venta quedan pagadas.' };
      }
    }
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const exchangeRateAtPayment = config.tasaCambioBsUSD;
    if (newVentaData.unidadesPagadas > 0 && newVentaData.metodoPago === 'Ninguno') return { success: false, error: 'Selecciona un método de pago si vas a registrar unidades pagadas.' };
    if (newVentaData.unidadesPagadas > 0 && (!Number.isFinite(exchangeRateAtPayment) || exchangeRateAtPayment <= 0)) {
      return { success: false, error: 'Configura una tasa de cambio válida para registrar el cobro.' };
    }
    const saleBatch = lotes.find((batch) => batch.id === newVentaData.loteId);
    if (!saleBatch?.precioVentaUsd && config.monedaPrincipal !== '$' && (!Number.isFinite(exchangeRateAtPayment) || exchangeRateAtPayment <= 0)) {
      return { success: false, error: 'Configura una tasa de cambio válida para convertir el precio histórico a USD.' };
    }
    const priceUsd = saleBatch?.precioVentaUsd ?? (config.monedaPrincipal === '$' ? newVentaData.precioUnitario : newVentaData.precioUnitario / Math.max(exchangeRateAtPayment, 0.000001));
    const totalUsd = priceUsd * newVentaData.cantidadComprada;
    const paymentCurrency = newVentaData.paymentCurrency ?? (config.monedaPrincipal === '$' ? 'USD' : 'VES');
    const newVenta: Venta = {
      ...newVentaData,
      precioUnitarioUsd: priceUsd,
      montoTotalUsd: totalUsd,
      montoPagadoUsd: priceUsd * newVentaData.unidadesPagadas,
      montoPendienteUsd: priceUsd * (newVentaData.cantidadComprada - newVentaData.unidadesPagadas),
      paymentCurrency,
      productUnitIds: selectedUnitIds,
      paidProductUnitIds: newVentaData.paidProductUnitIds ?? [],
      id: `ven-${crypto.randomUUID()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);
    if (newVentaData.unidadesPagadas > 0) {
      const amountUsd = priceUsd * newVentaData.unidadesPagadas;
      const paymentRecord: PaymentRecord = {
        id: `payment-${crypto.randomUUID()}`,
        saleId: newVenta.id,
        customerId: newVenta.clienteId,
        customerNameSnapshot: newVenta.clienteNombre,
        productUnitIds: newVenta.paidProductUnitIds ?? [],
        unitCount: newVentaData.unidadesPagadas,
        currency: paymentCurrency,
        amountOriginal: paymentCurrency === 'USD' ? amountUsd : amountUsd * exchangeRateAtPayment,
        exchangeRate: exchangeRateAtPayment,
        amountUsd,
        amountBs: amountUsd * exchangeRateAtPayment,
        method: newVentaData.metodoPago || 'Efectivo',
        reference: newVentaData.referenciaPago || '',
        paidAt: now.toISOString(),
        createdAt: now.toISOString(),
      };
      setPayments((previous) => [paymentRecord, ...previous]);
    }
    if (selectedUnitIds.length > 0) {
      setProductionRecords((previous) => previous.map((record) => selectedUnitIds.includes(record.id)
        ? { ...record, status: 'sold', updatedAt: now.toISOString() }
        : record
      ));
    }

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesRestantes - newVentaData.cantidadComprada);
        const newStatus = newRestantes > 0 ? 'En Venta' : (lote.unidadesReservadas ?? 0) > 0 ? 'Reservadas' : 'Vendidas';
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newStatus,
        };
      })
    );

    // Actualizar totales y deuda del cliente
    setClientes((prevClientes) =>
      prevClientes.map((cli) => {
        if (cli.id !== newVentaData.clienteId) return cli;
        const newComprado = cli.totalComprado + newVentaData.montoTotal;
        const newDeuda = cli.totalDeuda + newVentaData.montoPendiente;
        return {
          ...cli,
          totalComprado: newComprado,
          totalDeuda: Math.max(0, newDeuda),
          totalCompradoUsd: (cli.totalCompradoUsd ?? (config.monedaPrincipal === '$' ? cli.totalComprado : cli.totalComprado / Math.max(config.tasaCambioBsUSD, 0.000001))) + totalUsd,
          totalDeudaUsd: Math.max(0, (cli.totalDeudaUsd ?? (config.monedaPrincipal === '$' ? cli.totalDeuda : cli.totalDeuda / Math.max(config.tasaCambioBsUSD, 0.000001))) + (newVenta.montoPendienteUsd ?? 0)),
        };
      })
    );
    return { success: true };
  };

  const updateVentaStatus = (ventaId: string, newStatus: VentaStatus, pagadasCount?: number) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        let unidadesPagadas = pagadasCount !== undefined ? pagadasCount : v.unidadesPagadas;

        if (newStatus === 'Pagado') {
          unidadesPagadas = totalUnidades;
        } else if (newStatus === 'No Pagado' || newStatus === 'Sin pagar') {
          unidadesPagadas = 0;
        }

        const unidadesSinPagar = Math.max(0, totalUnidades - unidadesPagadas);
        const montoPagado = unidadesPagadas * v.precioUnitario;
        const montoPendiente = unidadesSinPagar * v.precioUnitario;
        const productUnitIds = v.productUnitIds ?? [];
        const paidProductUnitIds = productUnitIds.length > 0
          ? newStatus === 'Pagado' ? productUnitIds
            : newStatus === 'No Pagado' || newStatus === 'Sin pagar' ? []
            : productUnitIds.slice(0, unidadesPagadas)
          : (v.paidProductUnitIds ?? []);

        // Actualizar deuda en el cliente
        const diferenciaDeuda = montoPendiente - v.montoPendiente;
        setClientes((prevCli) =>
          prevCli.map((c) =>
            c.id === v.clienteId
              ? {
                  ...c,
                  totalDeuda: Math.max(0, c.totalDeuda + diferenciaDeuda),
                }
              : c
          )
        );

        return {
          ...v,
          status: newStatus,
          unidadesPagadas,
          paidProductUnitIds,
          unidadesSinPagar,
          montoPagado,
          montoPendiente,
        };
      })
    );
  };

  const editVentaPayment = (
    ventaId: string,
    updates: {
      unidadesPagadas: number;
      paidProductUnitIds?: string[];
      paymentCurrency?: 'USD' | 'VES';
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ): { success: boolean; error?: string } => {
    const targetSale = ventas.find((sale) => sale.id === ventaId);
    if (!targetSale) return { success: false, error: 'La venta no existe.' };
    if (!Number.isInteger(updates.unidadesPagadas) || updates.unidadesPagadas < targetSale.unidadesPagadas || updates.unidadesPagadas > targetSale.cantidadComprada) return { success: false, error: 'El pago debe corresponder a unidades completas pendientes y no puede reducir cobros anteriores.' };
    const productUnitIds = targetSale.productUnitIds ?? [];
    const previouslyPaidIds = targetSale.paidProductUnitIds ?? [];
    const paidIds = updates.paidProductUnitIds ?? previouslyPaidIds;
    if (productUnitIds.length > 0 && (paidIds.length !== updates.unidadesPagadas || new Set(paidIds).size !== paidIds.length || paidIds.some((id) => !productUnitIds.includes(id)))) {
      return { success: false, error: 'Selecciona las unidades completas que quedan pagadas.' };
    }
    if (productUnitIds.length > 0 && previouslyPaidIds.some((id) => !paidIds.includes(id))) {
      return { success: false, error: 'No se pueden retirar unidades de un pago ya registrado. Registra un ajuste por separado si hubo un error.' };
    }
    if (productUnitIds.length === 0 && updates.unidadesPagadas < targetSale.unidadesPagadas) {
      return { success: false, error: 'No se puede reducir el total de unidades ya cobradas.' };
    }
    const newPaidIds = productUnitIds.length > 0 ? paidIds.filter((id) => !previouslyPaidIds.includes(id)) : [];
    const newlyPaidCount = productUnitIds.length > 0 ? newPaidIds.length : Math.max(0, updates.unidadesPagadas - targetSale.unidadesPagadas);
    const paymentRate = config.tasaCambioBsUSD;
    const effectivePaymentMethod = updates.metodoPago ?? targetSale.metodoPago;
    if (newlyPaidCount > 0 && effectivePaymentMethod === 'Ninguno') return { success: false, error: 'Selecciona un método de pago para registrar el cobro.' };
    if (newlyPaidCount > 0 && (!Number.isFinite(paymentRate) || paymentRate <= 0)) return { success: false, error: 'Configura una tasa de cambio válida para registrar el cobro.' };
    const unitPriceUsd = targetSale.precioUnitarioUsd ?? (config.monedaPrincipal === '$' ? targetSale.precioUnitario : targetSale.precioUnitario / Math.max(paymentRate, 0.000001));
    const paymentCurrency = updates.paymentCurrency ?? (config.monedaPrincipal === '$' ? 'USD' : 'VES');
    if (newlyPaidCount > 0) {
      const amountUsd = unitPriceUsd * newlyPaidCount;
      const paymentRecord: PaymentRecord = {
        id: `payment-${crypto.randomUUID()}`,
        saleId: targetSale.id,
        customerId: targetSale.clienteId,
        customerNameSnapshot: targetSale.clienteNombre,
        productUnitIds: newPaidIds,
        unitCount: newlyPaidCount,
        currency: paymentCurrency,
        amountOriginal: paymentCurrency === 'USD' ? amountUsd : amountUsd * paymentRate,
        exchangeRate: paymentRate,
        amountUsd,
        amountBs: amountUsd * paymentRate,
        method: effectivePaymentMethod,
        reference: updates.referenciaPago ?? targetSale.referenciaPago ?? '',
        paidAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      setPayments((previous) => [paymentRecord, ...previous]);
    }
    const totalUnidades = targetSale.cantidadComprada;
    const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
    const validSinPagar = Math.max(0, totalUnidades - validPagadas);
    const newMontoPagado = validPagadas * targetSale.precioUnitario;
    const newMontoPendiente = validSinPagar * targetSale.precioUnitario;
    const newMontoPagadoUsd = validPagadas * unitPriceUsd;
    const newMontoPendienteUsd = validSinPagar * unitPriceUsd;
    const newStatus: VentaStatus = validSinPagar === totalUnidades ? 'Sin pagar' : validSinPagar > 0 ? 'Debe' : 'Pagado';
    const diferenciaDeuda = newMontoPendiente - targetSale.montoPendiente;
    const oldPendingUsd = targetSale.montoPendienteUsd ?? Math.max(0, (targetSale.montoTotalUsd ?? unitPriceUsd * totalUnidades) - (targetSale.montoPagadoUsd ?? unitPriceUsd * targetSale.unidadesPagadas));
    const diferenciaDeudaUsd = newMontoPendienteUsd - oldPendingUsd;

    setClientes((previous) => previous.map((customer) => customer.id === targetSale.clienteId
      ? {
          ...customer,
          totalDeuda: Math.max(0, customer.totalDeuda + diferenciaDeuda),
          totalDeudaUsd: Math.max(0, (customer.totalDeudaUsd ?? (config.monedaPrincipal === '$' ? customer.totalDeuda : customer.totalDeuda / Math.max(config.tasaCambioBsUSD, 0.000001))) + diferenciaDeudaUsd),
        }
      : customer
    ));

    setVentas((previous) => previous.map((sale) => sale.id === ventaId ? {
      ...sale,
      unidadesPagadas: validPagadas,
      paidProductUnitIds: productUnitIds.length > 0 ? paidIds : (sale.paidProductUnitIds ?? []),
      paymentCurrency: newlyPaidCount > 0 ? paymentCurrency : sale.paymentCurrency,
      unidadesSinPagar: validSinPagar,
      montoPagado: newMontoPagado,
      montoPendiente: newMontoPendiente,
      montoPagadoUsd: newMontoPagadoUsd,
      montoPendienteUsd: newMontoPendienteUsd,
      status: newStatus,
      metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : sale.metodoPago,
      referenciaPago: updates.referenciaPago !== undefined ? updates.referenciaPago : sale.referenciaPago,
      nota: updates.nota !== undefined ? updates.nota : sale.nota,
    } : sale));
    return { success: true };
  };

  const deleteVenta = (id: string): { success: boolean; error?: string } => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return { success: false, error: 'La venta ya no existe.' };
    if (payments.some((payment) => payment.saleId === id) || ventaToDelete.unidadesPagadas > 0) {
      return { success: false, error: 'No se puede eliminar una venta con cobros registrados. Conserva el historial de pagos y registra una corrección por separado.' };
    }

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = Math.min(lote.unidadesProducidas - newVendidas - (lote.unidadesReservadas ?? 0), lote.unidadesRestantes + ventaToDelete.cantidadComprada);
        const status = newRestantes > 0 ? 'En Venta' : (lote.unidadesReservadas ?? 0) > 0 ? 'Reservadas' : newVendidas > 0 ? 'Vendidas' : 'En proceso';
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: Math.max(0, newRestantes),
          status,
        };
      })
    );

    // Restaurar las unidades individuales vinculadas a esta venta.
    const soldUnitIds = ventaToDelete.productUnitIds ?? [];
    if (soldUnitIds.length > 0) {
      setProductionRecords((previous) => previous.map((record) => soldUnitIds.includes(record.id)
        ? { ...record, status: 'available', updatedAt: new Date().toISOString() }
        : record
      ));
    }

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
              totalCompradoUsd: Math.max(0, (c.totalCompradoUsd ?? (config.monedaPrincipal === '$' ? c.totalComprado : c.totalComprado / Math.max(config.tasaCambioBsUSD, 0.000001))) - (ventaToDelete.montoTotalUsd ?? (config.monedaPrincipal === '$' ? ventaToDelete.montoTotal : ventaToDelete.montoTotal / Math.max(config.tasaCambioBsUSD, 0.000001)))),
              totalDeudaUsd: Math.max(0, (c.totalDeudaUsd ?? (config.monedaPrincipal === '$' ? c.totalDeuda : c.totalDeuda / Math.max(config.tasaCambioBsUSD, 0.000001))) - (ventaToDelete.montoPendienteUsd ?? (config.monedaPrincipal === '$' ? ventaToDelete.montoPendiente : ventaToDelete.montoPendiente / Math.max(config.tasaCambioBsUSD, 0.000001)))),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
    return { success: true };
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  // Reinicio de datos operativos: conserva exclusivamente el PIN administrador.
  // El resto de la configuración queda vacío para que el usuario la complete.
  const resetToDefaults = () => {
    setConfig({
      nombreNegocio: '',
      nombreUsuario: '',
      emailAdmin: '',
      monedaPrincipal: '

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      productionRecords,
      expenses,
      payments,
      equipment,
      productionPlans,
      ventas,
      clientes,
      purchases,
      suppliers,
      inventoryMovements,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      const isRecordArray = (value: unknown): boolean =>
        Array.isArray(value) && value.every((record) =>
          record !== null && typeof record === 'object' && !Array.isArray(record) &&
          typeof (record as { id?: unknown }).id === 'string' && Boolean((record as { id: string }).id.trim())
        );
      const requiredCollections = ['insumos', 'recetas', 'lotes'];
      const optionalCollections = [
        'productionRecords', 'expenses', 'payments', 'equipment', 'productionPlans',
        'ventas', 'clientes', 'purchases', 'suppliers', 'inventoryMovements',
      ];
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
      if (!requiredCollections.every((key) => isRecordArray(parsed[key]))) return false;
      if (!optionalCollections.every((key) => parsed[key] === undefined || isRecordArray(parsed[key]))) return false;
      if (parsed.config !== undefined && (!parsed.config || typeof parsed.config !== 'object' || Array.isArray(parsed.config))) return false;

      if (parsed.config) setConfig(parsed.config);
      setInsumos(parsed.insumos);
      setRecetas(parsed.recetas);
      setLotes(parsed.lotes);
      setProductionRecords(parsed.productionRecords ?? []);
      setExpenses(parsed.expenses ?? []);
      setPayments(parsed.payments ?? []);
      setEquipment(parsed.equipment ?? []);
      setProductionPlans(parsed.productionPlans ?? []);
      setVentas(parsed.ventas ?? []);
      setClientes(parsed.clientes ?? []);
      setPurchases(parsed.purchases ?? []);
      setSuppliers(parsed.suppliers ?? []);
      setInventoryMovements(parsed.inventoryMovements ?? []);
      return true;
    } catch {
      return false;
    }
  };

  if (storageError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBF9F6] p-6 text-[#2C1810]">
        <div className="max-w-xl rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-semibold">No se pudo abrir Cookie de forma segura</h1>
          <p className="mt-3 whitespace-pre-wrap text-sm text-gray-700">{storageError}</p>
          <p className="mt-3 text-sm text-gray-600">
            Los datos anteriores de localStorage no se han eliminado. Corrige el problema y vuelve a cargar la aplicación.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-lg bg-[#3E2010] px-4 py-2 text-sm font-semibold text-white"
          >
            Volver a intentar
          </button>
        </div>
      </div>
    );
  }

  if (!storageReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBF9F6] text-[#5C3D2E]">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-[#E8DFD3] border-t-[#3E2010]" />
          <p className="mt-4 text-sm font-medium">Preparando almacenamiento seguro…</p>
        </div>
      </div>
    );
  }

  return (
    <AppContext.Provider
      value={{
        config,
        insumos,
        recetas,
        lotes,
        productionRecords,
        expenses,
        payments,
        equipment,
        productionPlans,
        ventas,
        clientes,
        purchases,
        suppliers,
        addSupplier,
        addPurchase,
        inventoryMovements,
        adjustPhysicalStock,
        isAdminUnlocked,
        selectedLoteId,
        activeNavTab,
        isDarkMode,
        setActiveNavTab,
        setSelectedLoteId,
        toggleDarkMode,
        formatMoney,
        convertCurrency,
        verifyAdminPin,
        lockAdmin,
        unlockAdmin,
        executeWithAdminAuth,
        addInsumo,
        updateInsumo,
        deleteInsumo,
        restockInsumo,
        addReceta,
        updateReceta,
        deleteReceta,
        elaborarReceta,
        markProductionRecordWasted,
        releaseProductionRecord,
        addExpense,
        deleteExpense,
        addEquipment,
        updateEquipment,
        deleteEquipment,
        addProductionPlan,
        cancelProductionPlan,
        deleteProductionPlan,
        updateLote,
        deleteLote,
        addVenta,
        updateVentaStatus,
        editVentaPayment,
        deleteVenta,
        addCliente,
        updateCliente,
        deleteCliente,
        updateConfig,
        resetToDefaults,
        exportDatabaseJson,
        importDatabaseJson,
        adminAuthModalOpen,
        adminAuthDescription,
        closeAdminAuthModal,
        recoveryEmailNotification,
        sendRecoveryEmail,
        dismissRecoveryNotification,
        assignedRecoveryPin,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp debe ser usado dentro de un AppProvider');
  }
  return context;
};
,
    tasaCambioBsUSD: 0,
    claveAdmin: '1234',
    avatarUrl: '',
  }));

  // Insumos
  const [insumos, setInsumos] = useState<Insumo[]>(() => readStoredValue(STORAGE_KEYS.INSUMOS, []));

  // Recetas
  const [recetas, setRecetas] = useState<Receta[]>(() => readStoredValue(STORAGE_KEYS.RECETAS, []));

  // Lotes en Venta
  const [lotes, setLotes] = useState<LoteProducto[]>(() => readStoredValue(STORAGE_KEYS.LOTES, []));
  const [productionRecords, setProductionRecords] = useState<ProductionRecord[]>(() => readStoredValue('dg_production_records_v1', []));
  const [expenses, setExpenses] = useState<ExpenseRecord[]>(() => readStoredValue(STORAGE_KEYS.EXPENSES, []));
  const [payments, setPayments] = useState<PaymentRecord[]>(() => readStoredValue(STORAGE_KEYS.PAYMENTS, []));
  const [equipment, setEquipment] = useState<EquipmentRecord[]>(() => readStoredValue(STORAGE_KEYS.EQUIPMENT, []));
  const [productionPlans, setProductionPlans] = useState<ProductionPlan[]>(() => readStoredValue(STORAGE_KEYS.PRODUCTION_PLANS, []));

  // Ventas
  const [ventas, setVentas] = useState<Venta[]>(() => readStoredValue(STORAGE_KEYS.VENTAS, []));

  // Clientes
  const [clientes, setClientes] = useState<Cliente[]>(() => readStoredValue(STORAGE_KEYS.CLIENTES, []));
  const [purchases, setPurchases] = useState<PurchaseRecord[]>(() => readStoredValue('dg_purchases_v1', []));
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>(() => readStoredValue('dg_suppliers_v1', []));
  const [inventoryMovements, setInventoryMovements] = useState<InventoryMovement[]>(() => readStoredValue('dg_inventory_movements_v1', []));

  // UI State
  const [activeNavTab, setActiveNavTab] = useState<string>('ventas');
  const [selectedLoteId, setSelectedLoteId] = useState<string | null>('lote-1');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => readStoredValue(STORAGE_KEYS.DARK_MODE, false));

  // Admin PIN Auth State
  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(false);
  const [adminAuthModalOpen, setAdminAuthModalOpen] = useState<boolean>(false);
  const [adminAuthDescription, setAdminAuthDescription] = useState<string>('');
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  // Recuperación de PIN por Correo
  const [assignedRecoveryPin, setAssignedRecoveryPin] = useState<string | null>(null);
  const [recoveryEmailNotification, setRecoveryEmailNotification] = useState<{
    to: string;
    pin: string;
    timestamp: string;
    subject: string;
  } | null>(null);

  // Inicializar IndexedDB y migrar sin borrar el respaldo legado.
  useEffect(() => {
    let cancelled = false;

    const initializeStorage = async () => {
      try {
        const migration = await migrateLegacyLocalStorage();
        if (migration.status === 'needs-review') {
          throw new Error(
            `Los datos anteriores necesitan revisión antes de abrir Cookie:\\n- ${migration.warnings.join('\\n- ')}`
          );
        }

        const [savedConfig, savedInsumos, savedRecetas, savedLotes, savedProductionRecords, savedVentas, savedClientes, savedPurchases, savedSuppliers, savedMovements, savedPayments, savedExpenses, savedEquipment, savedProductionPlans] =
          await Promise.all([
            getAllRecords<ConfiguracionApp & { id: string }>(COOKIE_STORES.config),
            getAllRecords<Insumo>(COOKIE_STORES.articles),
            getAllRecords<Receta>(COOKIE_STORES.recipes),
            getAllRecords<LoteProducto>(COOKIE_STORES.productionBatches),
            getAllRecords<ProductionRecord>(COOKIE_STORES.productionRecords),
            getAllRecords<Venta>(COOKIE_STORES.sales),
            getAllRecords<Cliente>(COOKIE_STORES.customers),
            getAllRecords<PurchaseRecord>(COOKIE_STORES.purchases),
            getAllRecords<SupplierRecord>(COOKIE_STORES.suppliers),
            getAllRecords<InventoryMovement>(COOKIE_STORES.inventoryMovements),
            getAllRecords<PaymentRecord>(COOKIE_STORES.payments),
            getAllRecords<ExpenseRecord>(COOKIE_STORES.expenses),
            getAllRecords<EquipmentRecord>(COOKIE_STORES.equipment),
            getAllRecords<ProductionPlan>(COOKIE_STORES.productionPlans),
          ]);

        if (cancelled) return;

        const hasStoredData =
          savedConfig.length > 0 ||
          savedInsumos.length > 0 ||
          savedRecetas.length > 0 ||
          savedLotes.length > 0 ||
          savedProductionRecords.length > 0 ||
          savedPayments.length > 0 ||
          savedExpenses.length > 0 ||
          savedEquipment.length > 0 ||
          savedProductionPlans.length > 0 ||
          savedVentas.length > 0 ||
          savedClientes.length > 0 ||
          savedPurchases.length > 0 ||
          savedSuppliers.length > 0 ||
          savedMovements.length > 0;

        if (hasStoredData) {
          if (savedConfig[0]) {
            const configData = Object.fromEntries(
              Object.entries(savedConfig[0]).filter(([key]) => key !== 'id')
            ) as ConfiguracionApp;
            setConfig(configData);
          }
          // Aplicar también colecciones vacías: pueden ser resultado de que el
          // usuario haya eliminado todos sus registros intencionalmente.
          setInsumos(savedInsumos);
          setRecetas(savedRecetas);
          setLotes(savedLotes);
          setProductionRecords(savedProductionRecords);
          setPayments(savedPayments);
          setExpenses(savedExpenses);
          setEquipment(savedEquipment);
          setProductionPlans(savedProductionPlans);
          setVentas(savedVentas);
          setClientes(savedClientes);
        }
        setPurchases(savedPurchases);
        setSuppliers(savedSuppliers);
        setInventoryMovements(savedMovements);

        setStorageReady(true);
      } catch (error) {
        if (!cancelled) {
          setStorageError(
            error instanceof Error ? error.message : 'No se pudo inicializar el almacenamiento local.'
          );
        }
      }
    };

    void initializeStorage();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persistir una copia estructurada en IndexedDB. localStorage se conserva
  // como respaldo compatible durante esta etapa de transición.
  useEffect(() => {
    if (!storageReady || storageError) return;

    const persist = async () => {
      await persistApplicationSnapshot({
        config: { ...config, id: 'app-config' },
        articles: insumos,
        recipes: recetas,
        productionBatches: lotes,
        productionRecords,
        sales: ventas,
        customers: clientes,
        purchases,
        suppliers,
        inventoryMovements,
        payments,
        expenses,
        equipment,
        productionPlans,
      });
    };

    void persist().catch((error: unknown) => {
      setStorageError(
        error instanceof Error ? `No se pudieron guardar los datos en IndexedDB: ${error.message}` : 'No se pudieron guardar los datos en IndexedDB.'
      );
    });
  }, [storageReady, storageError, config, insumos, recetas, lotes, productionRecords, ventas, clientes, purchases, suppliers, inventoryMovements, payments, expenses, equipment, productionPlans]);

  // Guardar en localStorage
  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(config));
  }, [config]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.INSUMOS, JSON.stringify(insumos));
  }, [insumos]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.RECETAS, JSON.stringify(recetas));
  }, [recetas]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(lotes));
  }, [lotes]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_production_records_v1', JSON.stringify(productionRecords));
  }, [storageReady, productionRecords]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(expenses));
  }, [storageReady, expenses]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.PAYMENTS, JSON.stringify(payments));
  }, [storageReady, payments]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.EQUIPMENT, JSON.stringify(equipment));
  }, [storageReady, equipment]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.PRODUCTION_PLANS, JSON.stringify(productionPlans));
  }, [storageReady, productionPlans]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.VENTAS, JSON.stringify(ventas));
  }, [ventas]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.CLIENTES, JSON.stringify(clientes));
  }, [clientes]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_purchases_v1', JSON.stringify(purchases));
  }, [storageReady, purchases]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_suppliers_v1', JSON.stringify(suppliers));
  }, [storageReady, suppliers]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_inventory_movements_v1', JSON.stringify(inventoryMovements));
  }, [storageReady, inventoryMovements]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.DARK_MODE, JSON.stringify(isDarkMode));
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  const toggleDarkMode = () => setIsDarkMode((prev) => !prev);

  // Formato monetario
  const formatMoney = useCallback(
    (amount: number, forceCurrency?: 'Bs' | '$'): string => {
      const curr = forceCurrency || config.monedaPrincipal;
      const numStr = amount.toLocaleString('es-VE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      if (curr === '$') {
        return `$ ${numStr}`;
      }
      return `${numStr} Bs`;
    },
    [config.monedaPrincipal]
  );

  const convertCurrency = useCallback(
    (amount: number, from: 'Bs' | '$', to: 'Bs' | '$'): number => {
      if (from === to) return amount;
      const rate = config.tasaCambioBsUSD || 40.0;
      if (from === 'Bs' && to === '$') return amount / rate;
      return amount * rate;
    },
    [config.tasaCambioBsUSD]
  );

  // Enviar PIN asignado al correo electrónico del Administrador
  const sendRecoveryEmail = useCallback(
    (customEmail?: string) => {
      const targetEmail = (customEmail || config.emailAdmin || 'thewest201013@gmail.com').trim();
      // Generar PIN asignado de 6 dígitos
      const generatedPin = Math.floor(100000 + Math.random() * 900000).toString();
      setAssignedRecoveryPin(generatedPin);

      const now = new Date();
      const timeStr = now.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
      const notif = {
        to: targetEmail,
        pin: generatedPin,
        timestamp: timeStr,
        subject: 'Clave / PIN Asignado de Administrador - DulceGestión',
      };
      setRecoveryEmailNotification(notif);

      return {
        success: true,
        pin: generatedPin,
        email: targetEmail,
      };
    },
    [config.emailAdmin]
  );

  const dismissRecoveryNotification = useCallback(() => {
    setRecoveryEmailNotification(null);
  }, []);

  // Seguridad Admin
  const verifyAdminPin = useCallback(
    (pin: string): boolean => {
      const cleanInput = pin.trim();
      const isMasterPin = cleanInput === config.claveAdmin.trim();
      const isAssignedPin = Boolean(assignedRecoveryPin && cleanInput === assignedRecoveryPin.trim());
      return isMasterPin || isAssignedPin;
    },
    [config.claveAdmin, assignedRecoveryPin]
  );

  const unlockAdmin = useCallback(
    (pin: string): boolean => {
      if (verifyAdminPin(pin)) {
        setIsAdminUnlocked(true);
        if (pendingAction) {
          pendingAction();
          setPendingAction(null);
        }
        setAdminAuthModalOpen(false);
        return true;
      }
      return false;
    },
    [verifyAdminPin, pendingAction]
  );

  const lockAdmin = () => {
    setIsAdminUnlocked(false);
  };

  const executeWithAdminAuth = useCallback(
    (action: () => void, actionDescription?: string) => {
      if (isAdminUnlocked) {
        action();
      } else {
        setPendingAction(() => action);
        setAdminAuthDescription(actionDescription || 'autorizar esta operación en el sistema');
        setAdminAuthModalOpen(true);
      }
    },
    [isAdminUnlocked]
  );

  const closeAdminAuthModal = () => {
    setAdminAuthModalOpen(false);
    setPendingAction(null);
  };

  // Helper para recalcular status de insumo
  const calculateInsumoStatus = (restante: number, cantidad: number) => {
    if (restante <= 0) return 'Agotado';
    if (restante <= cantidad * 0.25 || restante <= 2) return 'Por agotarse';
    return 'Disponible';
  };

  // Inventario y compras
  const createPurchaseRecord = (
    articleId: string,
    quantity: number,
    totalCost: number,
    unit: Insumo['unidad'],
    currency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES',
    articleNameSnapshot = '',
    supplierNameSnapshot: string | null = null
  ): PurchaseRecord => {
    const exchangeRate = config.tasaCambioBsUSD;
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) throw new Error('Configura una tasa de cambio válida antes de registrar la compra.');
    const totalUsd = currency === 'USD' ? totalCost : totalCost / exchangeRate;
    const totalBs = currency === 'VES' ? totalCost : totalCost * exchangeRate;

    return {
      id: `purchase-${crypto.randomUUID()}`,
      supplierId: null,
      supplierNameSnapshot: supplierNameSnapshot?.trim() || null,
      purchasedAt: new Date().toISOString(),
      currency,
      exchangeRate,
      totalUsd,
      totalBs,
      lines: [{
        articleId,
        articleNameSnapshot,
        quantity,
        unit,
        unitPriceUsd: quantity > 0 ? totalUsd / quantity : 0,
        unitPriceBs: quantity > 0 ? totalBs / quantity : 0,
        lineTotalUsd: totalUsd,
        lineTotalBs: totalBs,
      }],
    };
  };

  const convertPurchaseAmountToMainCurrency = (amount: number, currency: PurchaseRecord['currency']) => {
    const exchangeRate = config.tasaCambioBsUSD;
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) throw new Error('Configura una tasa de cambio válida antes de registrar la compra.');
    const mainCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES';
    if (currency === mainCurrency) return amount;
    return mainCurrency === 'USD' ? amount / exchangeRate : amount * exchangeRate;
  };

  const addInsumo = (
    newInsumoData: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>,
    purchaseCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES'
  ) => {
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const precioPrincipal = convertPurchaseAmountToMainCurrency(newInsumoData.precio, purchaseCurrency);
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = precioPrincipal / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      precio: precioPrincipal,
      costoPorPaquete: newInsumoData.costoPorPaquete === undefined
        ? undefined
        : convertPurchaseAmountToMainCurrency(newInsumoData.costoPorPaquete, purchaseCurrency),
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumoData.precio, newInsumo.unidad, purchaseCurrency, newInsumo.nombre, newInsumo.proveedor?.trim() || null),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // La edición de datos descriptivos no debe alterar el saldo físico ni el consumo acumulado.
    const restante = updated.restante;
    const status = calculateInsumoStatus(restante, updated.cantidad);
    setInsumos((prev) =>
      prev.map((item) =>
        item.id === updated.id
          ? {
              ...updated,
              restante,
              status,
              costoPorUnidadBase:
                updated.cantidad > 0 ? updated.precio / updated.cantidad : updated.costoPorUnidadBase,
            }
          : item
      )
    );
  };

  const deleteInsumo = (id: string): { success: boolean; error?: string } => {
    const article = insumos.find((item) => item.id === id);
    if (!article) return { success: false, error: 'El insumo ya no existe.' };
    const dependentRecipe = recetas.find((recipe) => recipe.ingredientes.some((ingredient) => ingredient.insumoId === id));
    if (dependentRecipe) return { success: false, error: `No se puede eliminar: la receta «${dependentRecipe.nombre}» todavía utiliza este insumo. Edita primero la receta.` };
    // Se conservan compras y movimientos históricos mediante sus snapshots.
    setInsumos((prev) => prev.filter((item) => item.id !== id));
    return { success: true };
  };

  const restockInsumo = (
    id: string,
    additionalAmount: number,
    additionalCost: number,
    purchaseCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES'
  ) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad, purchaseCurrency, currentItem.nombre, currentItem.proveedor?.trim() || null);
    const purchaseCostInMainCurrency = convertPurchaseAmountToMainCurrency(additionalCost, purchaseCurrency);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = purchaseCostInMainCurrency / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: purchaseCostInMainCurrency,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  const addSupplier = (data: Omit<SupplierRecord, 'id' | 'createdAt'>): SupplierRecord => {
    const name = data.name.trim();
    if (!name) throw new Error('El proveedor necesita un nombre.');
    const existing = suppliers.find((supplier) => supplier.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (existing) return existing;
    const supplier: SupplierRecord = {
      ...data,
      name,
      phone: data.phone.trim(),
      notes: data.notes.trim(),
      id: 'sup-' + crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    setSuppliers((prev) => [supplier, ...prev]);
    return supplier;
  };

  const addPurchase = (input: {
    supplierId: string | null;
    supplierNameSnapshot?: string | null;
    currency: 'USD' | 'VES';
    purchasedAt?: string;
    lines: Array<{ articleId: string; quantity: number; totalCost: number }>;
  }): { success: boolean; error?: string } => {
    if (!input.lines.length) return { success: false, error: 'Agrega al menos un insumo a la compra.' };
    if (input.supplierId && !suppliers.some((supplier) => supplier.id === input.supplierId) && !input.supplierNameSnapshot) return { success: false, error: 'El proveedor seleccionado ya no existe.' };
    const purchaseDate = input.purchasedAt ? new Date(input.purchasedAt) : new Date();
    if (Number.isNaN(purchaseDate.getTime())) return { success: false, error: 'La fecha de compra no es válida.' };
    const validated = input.lines.map((line) => {
      const article = insumos.find((item) => item.id === line.articleId);
      if (!article) throw new Error('Uno de los insumos seleccionados ya no existe.');
      if (!Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.totalCost) || line.totalCost < 0) {
        throw new Error('Revisa las cantidades y costos de la compra.');
      }
      return { line, article };
    });
    const ids = validated.map(({ line }) => line.articleId);
    if (new Set(ids).size !== ids.length) {
      return { success: false, error: 'No repitas el mismo insumo en una compra; combina sus cantidades en una sola línea.' };
    }
    const exchangeRate = config.tasaCambioBsUSD;
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      return { success: false, error: 'Configura una tasa de cambio válida antes de registrar la compra.' };
    }
    const lines = validated.map(({ line, article }) => {
      const totalUsd = input.currency === 'USD' ? line.totalCost : line.totalCost / exchangeRate;
      const totalBs = input.currency === 'VES' ? line.totalCost : line.totalCost * exchangeRate;
      return { article, quantity: line.quantity, totalUsd, totalBs, unitPriceUsd: totalUsd / line.quantity, unitPriceBs: totalBs / line.quantity };
    });
    const purchase: PurchaseRecord = {
      id: 'purchase-' + crypto.randomUUID(),
      supplierId: input.supplierId,
      supplierNameSnapshot: input.supplierId ? input.supplierNameSnapshot ?? suppliers.find((supplier) => supplier.id === input.supplierId)?.name ?? null : null,
      purchasedAt: purchaseDate.toISOString(),
      currency: input.currency,
      exchangeRate,
      totalUsd: lines.reduce((sum, line) => sum + line.totalUsd, 0),
      totalBs: lines.reduce((sum, line) => sum + line.totalBs, 0),
      lines: lines.map(({ article, quantity, totalUsd, totalBs, unitPriceUsd, unitPriceBs }) => ({
        articleId: article.id, articleNameSnapshot: article.nombre, quantity, unit: article.unidad, unitPriceUsd, unitPriceBs,
        lineTotalUsd: totalUsd, lineTotalBs: totalBs,
      })),
    };
    const mainCurrency: 'USD' | 'VES' = config.monedaPrincipal === '$' ? 'USD' : 'VES';
    setInsumos((previous) => previous.map((article) => {
      const line = lines.find((entry) => entry.article.id === article.id);
      if (!line) return article;
      const latestCost = mainCurrency === 'USD' ? line.totalUsd : line.totalBs;
      const newQuantity = article.cantidad + line.quantity;
      const newRemaining = article.restante + line.quantity;
      return {
        ...article, cantidad: newQuantity, restante: newRemaining, precio: latestCost,
        costoPorUnidadBase: latestCost / line.quantity,
        status: calculateInsumoStatus(newRemaining, newQuantity),
      };
    }));
    setPurchases((previous) => [purchase, ...previous]);
    return { success: true };
  };

  const adjustPhysicalStock = (
    articleId: string,
    countedRemaining: number,
    reason: string
  ): { success: boolean; error?: string } => {
    const article = insumos.find((item) => item.id === articleId);
    if (!article) return { success: false, error: 'El insumo ya no existe.' };
    if (!Number.isFinite(countedRemaining) || countedRemaining < 0) {
      return { success: false, error: 'La existencia física debe ser un número igual o mayor que cero.' };
    }
    if (!reason.trim()) return { success: false, error: 'Indica el motivo del ajuste físico.' };
    const occurredAt = new Date().toISOString();
    const movement: InventoryMovement = {
      id: 'movement-' + crypto.randomUUID(),
      articleId,
      articleNameSnapshot: article.nombre,
      unit: article.unidad,
      previousRemaining: article.restante,
      countedRemaining,
      difference: countedRemaining - article.restante,
      reason: reason.trim(),
      occurredAt,
    };
    setInsumos((previous) => previous.map((item) => item.id === articleId
      ? { ...item, restante: countedRemaining, status: calculateInsumoStatus(countedRemaining, item.cantidad) }
      : item
    ));
    setInventoryMovements((previous) => [movement, ...previous]);
    return { success: true };
  };

  // Recetas CRUD
  const isValidRecipe = (recipe: Pick<Receta, 'nombre' | 'porcionesBase' | 'precioSugeridoVenta' | 'ingredientes' | 'escalas' | 'precioSugeridoVentaUsd'>) => {
    const scales = recipe.escalas ?? [];
    if (!recipe.nombre.trim() || !Number.isFinite(recipe.porcionesBase) || recipe.porcionesBase <= 0 ||
      !Number.isFinite(recipe.precioSugeridoVenta) || recipe.precioSugeridoVenta < 0 ||
      (recipe.precioSugeridoVentaUsd !== undefined && (!Number.isFinite(recipe.precioSugeridoVentaUsd) || recipe.precioSugeridoVentaUsd < 0)) || recipe.ingredientes.length === 0 ||
      scales.some((scale) => !scale.etiqueta.trim() || !Number.isFinite(scale.multiplicador) || scale.multiplicador <= 0) ||
      new Set(scales.map((scale) => scale.multiplicador)).size !== scales.length) return false;
    return recipe.ingredientes.every((ingredient) => {
      const article = insumos.find((item) => item.id === ingredient.insumoId);
      const compatible = article && (ingredient.unidad === article.unidad ||
        (isWeightUnit(ingredient.unidad) && isWeightUnit(article.unidad)) ||
        (isVolumeUnit(ingredient.unidad) && isVolumeUnit(article.unidad)));
      return Boolean(compatible) && Number.isFinite(ingredient.cantidad) && ingredient.cantidad > 0;
    });
  };

  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    if (!isValidRecipe(newRecetaData)) return;
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
    if (!isValidRecipe(updated)) return;
    setRecetas((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const deleteReceta = (id: string) => {
    setRecetas((prev) => prev.filter((r) => r.id !== id));
  };

  // Elaboración / Hornear Receta
  const elaborarReceta = (
    recetaId: string,
    unidadesReales: number,
    escalaEtiqueta: string,
    multiplicador: number,
    orderDetails?: { purpose: 'stock' | 'customer_order'; customerId?: string | null; customerName?: string | null; deliveryDate?: string | null }
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };
    if (!Number.isInteger(unidadesReales) || unidadesReales <= 0) return { success: false, error: 'La cantidad producida debe ser un número entero mayor que cero.' };
    const purpose = orderDetails?.purpose ?? 'stock';
    const selectedCustomer = orderDetails?.customerId ? clientes.find((customer) => customer.id === orderDetails.customerId) : null;
    if (orderDetails?.customerId && !selectedCustomer) return { success: false, error: 'El cliente seleccionado ya no existe.' };
    const customerNameSnapshot = (orderDetails?.customerName || selectedCustomer?.nombre || '').trim();
    if (purpose === 'customer_order' && !customerNameSnapshot) return { success: false, error: 'Indica el nombre del cliente para este encargo.' };
    const matchingCustomer = selectedCustomer ?? clientes.find((customer) => customer.nombre.trim().toLocaleLowerCase() === customerNameSnapshot.toLocaleLowerCase()) ?? null;
    const orderCustomerId = purpose === 'customer_order' ? matchingCustomer?.id ?? `cli-${crypto.randomUUID()}` : null;
    const deliveryDate = orderDetails?.deliveryDate || null;
    if (deliveryDate && Number.isNaN(new Date(deliveryDate).getTime())) return { success: false, error: 'La fecha de entrega no es válida.' };
    if (!Number.isFinite(multiplicador) || multiplicador <= 0) return { success: false, error: 'El multiplicador de la receta no es válido.' };
    if (!receta.ingredientes.length) return { success: false, error: 'La receta no tiene ingredientes configurados.' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;
      if (!Number.isFinite(cantidadNecesaria) || cantidadNecesaria <= 0) {
        faltantes.push(`${ing.nombre} (cantidad de ingrediente no válida)`);
        continue;
      }

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // No se permite convertir entre dimensiones distintas (masa, volumen y unidades).
      const unidadesCompatibles = ing.unidad === insumo.unidad ||
        (isWeightUnit(ing.unidad) && isWeightUnit(insumo.unidad)) ||
        (isVolumeUnit(ing.unidad) && isVolumeUnit(insumo.unidad));
      if (!unidadesCompatibles) {
        faltantes.push(`${ing.nombre} (unidad incompatible con el insumo del inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad del insumo.
      const cantidadEnUnidadInsumo = convertUnit(cantidadNecesaria, ing.unidad, insumo.unidad);

      // Costo por unidad base de inventario
      const costoItem = cantidadEnUnidadInsumo * insumo.costoPorUnidadBase;
      costoTotalMateriales += costoItem;
      materialesGastados.push({
        insumoId: insumo.id,
        nombre: insumo.nombre,
        cantidadGastada: cantidadNecesaria,
        unidad: ing.unidad,
        cantidadDeducidaInsumo: cantidadEnUnidadInsumo,
        unidadInsumo: insumo.unidad,
        costo: costoItem,
      });
    }

    if (faltantes.length > 0) {
      return {
        success: false,
        error: `Insumos insuficientes:\n• ${faltantes.join('\n• ')}`,
      };
    }

    // Crear el cliente solo después de validar por completo la elaboración.
    if (purpose === 'customer_order' && !matchingCustomer) {
      const newCustomer: Cliente = {
        id: orderCustomerId!, nombre: customerNameSnapshot, telefono: '', referencia: 'Cliente registrado desde encargo',
        totalComprado: 0, totalDeuda: 0, createdAt: new Date().toISOString(),
      };
      setClientes((previous) => [newCustomer, ...previous]);
    }

    // Deducir el consumo real aunque el saldo teórico quede negativo.
    // Agrupar por insumo evita descontar solo la primera línea si una receta
    // referencia el mismo artículo más de una vez.
    const consumoPorInsumo = new Map<string, number>();
    for (const material of materialesGastados) {
      const cantidad = material.cantidadDeducidaInsumo ?? material.cantidadGastada;
      consumoPorInsumo.set(
        material.insumoId,
        (consumoPorInsumo.get(material.insumoId) ?? 0) + cantidad
      );
    }

    setInsumos((prevInsumos) =>
      prevInsumos.map((ins) => {
        const deduccion = consumoPorInsumo.get(ins.id);
        if (deduccion === undefined) return ins;

        const newGastada = ins.gastada + deduccion;
        const newRestante = ins.restante - deduccion;
        const newStatus = calculateInsumoStatus(newRestante, ins.cantidad);
        return {
          ...ins,
          gastada: newGastada,
          restante: newRestante,
          status: newStatus,
        };
      })
    );

    // Calcular finanzas
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
    const meses = [
      'Enero',
      'Febrero',
      'Marzo',
      'Abril',
      'Mayo',
      'Junio',
      'Julio',
      'Agosto',
      'Septiembre',
      'Octubre',
      'Noviembre',
      'Diciembre',
    ];
    const mesCarpeta = meses[now.getMonth()];

    const precioVentaUsd = receta.precioSugeridoVentaUsd ?? convertCurrency(receta.precioSugeridoVenta, config.monedaPrincipal, '$');
    const precioVenta = config.monedaPrincipal === '$' ? precioVentaUsd : precioVentaUsd * config.tasaCambioBsUSD;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${crypto.randomUUID()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: purpose === 'customer_order' ? 0 : unidadesReales,
      unidadesReservadas: purpose === 'customer_order' ? unidadesReales : 0,
      precioVenta,
      precioVentaUsd,
      costoTotalMateriales,
      costoTotalMaterialesUsd: convertCurrency(costoTotalMateriales, config.monedaPrincipal, '$'),
      costoUnitario,
      gananciaEstimada,
      status: purpose === 'customer_order' ? 'Reservadas' : 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    const unitCostUsd = convertCurrency(costoUnitario, config.monedaPrincipal, '$');
    const records: ProductionRecord[] = Array.from({ length: unidadesReales }, () => ({
      id: `product-${crypto.randomUUID()}`,
      batchId: newLote.id,
      recipeId: receta.id,
      productName: receta.nombre,
      quantity: 1,
      purpose,
      customerId: purpose === 'customer_order' ? orderCustomerId : null,
      customerNameSnapshot: purpose === 'customer_order' ? customerNameSnapshot : null,
      deliveryDate: purpose === 'customer_order' ? deliveryDate : null,
      ingredientsSnapshot: materialesGastados.map((material) => {
        const consumedQuantity = material.cantidadDeducidaInsumo ?? material.cantidadGastada;
        const unitCostMain = consumedQuantity > 0 ? material.costo / consumedQuantity : 0;
        const totalCostMain = material.costo / unidadesReales;
        return {
          articleId: material.insumoId,
          articleName: material.nombre,
          quantity: consumedQuantity / unidadesReales,
          unit: material.unidadInsumo ?? material.unidad,
          unitCostUsd: convertCurrency(unitCostMain, config.monedaPrincipal, '$'),
          totalCostUsd: convertCurrency(totalCostMain, config.monedaPrincipal, '$'),
        };
      }),
      totalCostUsd: unitCostUsd,
      salePriceUsd: newLote.precioVentaUsd ?? 0,
      status: purpose === 'customer_order' ? 'reserved' : 'available',
      createdAt: now.toISOString(),
    }));

    setLotes((prev) => [newLote, ...prev]);
    setProductionRecords((prev) => [...records, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab(purpose === 'customer_order' ? 'productos' : 'ventas');

    return { success: true, lote: newLote, records };
  };

  const markProductionRecordWasted = (id: string, reason: string): { success: boolean; error?: string } => {
    const record = productionRecords.find((item) => item.id === id);
    if (!record) return { success: false, error: 'La unidad producida ya no existe.' };
    if (record.status === 'sold' || record.status === 'wasted') return { success: false, error: 'Esta unidad ya fue vendida o marcada como merma.' };
    if (!reason.trim()) return { success: false, error: 'Indica el motivo de la merma.' };
    setProductionRecords((previous) => previous.map((item) => item.id === id
      ? { ...item, status: 'wasted', wasteReason: reason.trim(), updatedAt: new Date().toISOString() }
      : item
    ));
    setLotes((previous) => previous.map((lote) => {
      if (lote.id !== record.batchId) return lote;
      const unidadesRestantes = record.status === 'available' ? Math.max(0, lote.unidadesRestantes - 1) : lote.unidadesRestantes;
      const unidadesReservadas = record.status === 'reserved' ? Math.max(0, (lote.unidadesReservadas ?? 0) - 1) : (lote.unidadesReservadas ?? 0);
      const batchRecords = productionRecords.filter((item) => item.batchId === lote.id);
      const allUnitsWasted = batchRecords.length > 0 && batchRecords.every((item) => item.status === 'wasted' || item.id === id);
      const status = unidadesRestantes > 0 ? 'En Venta' : unidadesReservadas > 0 ? 'Reservadas' : lote.unidadesVendidas > 0 ? 'Vendidas' : allUnitsWasted ? 'Merma' : 'En proceso';
      return { ...lote, unidadesRestantes, unidadesReservadas, status };
    }));
    return { success: true };
  };

  const releaseProductionRecord = (id: string): { success: boolean; error?: string } => {
    const record = productionRecords.find((item) => item.id === id);
    if (!record) return { success: false, error: 'La unidad producida ya no existe.' };
    if (record.status !== 'reserved') return { success: false, error: 'Solo puedes liberar unidades reservadas para encargos.' };
    setProductionRecords((previous) => previous.map((item) => item.id === id
      ? { ...item, status: 'available', updatedAt: new Date().toISOString() }
      : item
    ));
    setLotes((previous) => previous.map((lote) => lote.id === record.batchId ? {
      ...lote,
      unidadesRestantes: lote.unidadesRestantes + 1,
      unidadesReservadas: Math.max(0, (lote.unidadesReservadas ?? 0) - 1),
      status: 'En Venta',
    } : lote));
    return { success: true };
  };

  const addExpense = (input: Omit<ExpenseRecord, 'id' | 'createdAt' | 'updatedAt' | 'batchNameSnapshot' | 'amountUsd' | 'amountBs' | 'exchangeRate'>): { success: boolean; error?: string } => {
    const batch = lotes.find((item) => item.id === input.batchId);
    if (!batch) return { success: false, error: 'Selecciona un lote de producción válido para asignar este gasto.' };
    if (!input.description.trim()) return { success: false, error: 'Describe el gasto.' };
    if (!Number.isFinite(input.amountOriginal) || input.amountOriginal <= 0) return { success: false, error: 'El importe debe ser mayor que cero.' };
    const exchangeRate = config.tasaCambioBsUSD > 0 ? config.tasaCambioBsUSD : 0;
    if (exchangeRate <= 0) return { success: false, error: 'Configura una tasa de cambio válida antes de registrar el gasto.' };
    const occurredDate = /^\d{4}-\d{2}-\d{2}$/.test(input.occurredAt) ? new Date(`${input.occurredAt}T12:00:00`) : new Date(input.occurredAt);
    if (Number.isNaN(occurredDate.getTime())) return { success: false, error: 'La fecha del gasto no es válida.' };
    const amountUsd = input.currency === 'USD' ? input.amountOriginal : input.amountOriginal / exchangeRate;
    const amountBs = input.currency === 'VES' ? input.amountOriginal : input.amountOriginal * exchangeRate;
    const record: ExpenseRecord = {
      ...input,
      id: `expense-${crypto.randomUUID()}`,
      batchNameSnapshot: batch.nombre,
      exchangeRate,
      amountUsd,
      amountBs,
      occurredAt: occurredDate.toISOString(),
      createdAt: new Date().toISOString(),
    };
    setExpenses((previous) => [record, ...previous]);
    return { success: true };
  };

  const deleteExpense = (id: string): { success: boolean; error?: string } => {
    if (!expenses.some((item) => item.id === id)) return { success: false, error: 'El gasto ya no existe.' };
    setExpenses((previous) => previous.filter((item) => item.id !== id));
    return { success: true };
  };

  const addEquipment = (input: Omit<EquipmentRecord, 'id' | 'createdAt' | 'updatedAt'>): { success: boolean; error?: string } => {
    if (!input.name.trim()) return { success: false, error: 'Indica el nombre del utensilio o equipo.' };
    if (!Number.isInteger(input.quantity) || input.quantity <= 0) return { success: false, error: 'La cantidad debe ser un número entero mayor que cero.' };
    const record: EquipmentRecord = {
      ...input,
      name: input.name.trim(),
      id: `equipment-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
    };
    setEquipment((previous) => [record, ...previous]);
    return { success: true };
  };

  const updateEquipment = (record: EquipmentRecord): { success: boolean; error?: string } => {
    if (!equipment.some((item) => item.id === record.id)) return { success: false, error: 'El equipo ya no existe.' };
    if (!record.name.trim() || !Number.isInteger(record.quantity) || record.quantity <= 0) return { success: false, error: 'Revisa el nombre y la cantidad del equipo.' };
    setEquipment((previous) => previous.map((item) => item.id === record.id ? { ...record, name: record.name.trim(), updatedAt: new Date().toISOString() } : item));
    return { success: true };
  };

  const deleteEquipment = (id: string): { success: boolean; error?: string } => {
    if (!equipment.some((item) => item.id === id)) return { success: false, error: 'El equipo ya no existe.' };
    setEquipment((previous) => previous.filter((item) => item.id !== id));
    return { success: true };
  };

  const addProductionPlan = (input: { recipeId: string; plannedUnits: number; plannedFor: string; customerId?: string | null; customerName?: string | null; notes?: string }): { success: boolean; error?: string } => {
    const recipe = recetas.find((item) => item.id === input.recipeId);
    if (!recipe) return { success: false, error: 'Selecciona una receta válida para planificar.' };
    if (!Number.isInteger(input.plannedUnits) || input.plannedUnits <= 0) return { success: false, error: 'La cantidad planificada debe ser un número entero mayor que cero.' };
    const plannedDate = /^\d{4}-\d{2}-\d{2}$/.test(input.plannedFor) ? new Date(`${input.plannedFor}T12:00:00`) : new Date(input.plannedFor);
    if (Number.isNaN(plannedDate.getTime())) return { success: false, error: 'La fecha planificada no es válida.' };
    const customer = input.customerId ? clientes.find((item) => item.id === input.customerId) : null;
    if (input.customerId && !customer) return { success: false, error: 'El cliente seleccionado ya no existe.' };
    const record: ProductionPlan = {
      id: `plan-${crypto.randomUUID()}`,
      recipeId: recipe.id,
      recipeNameSnapshot: recipe.nombre,
      plannedUnits: input.plannedUnits,
      plannedFor: plannedDate.toISOString(),
      customerId: customer?.id ?? null,
      customerNameSnapshot: (input.customerName || customer?.nombre || '').trim() || null,
      notes: input.notes?.trim() || '',
      status: 'planned',
      createdAt: new Date().toISOString(),
    };
    // La planificación no descuenta inventario ni crea lotes o ventas.
    setProductionPlans((previous) => [record, ...previous]);
    return { success: true };
  };

  const cancelProductionPlan = (id: string): { success: boolean; error?: string } => {
    const plan = productionPlans.find((item) => item.id === id);
    if (!plan) return { success: false, error: 'La planificación ya no existe.' };
    if (plan.status !== 'planned') return { success: false, error: 'Esta planificación ya fue cancelada.' };
    setProductionPlans((previous) => previous.map((item) => item.id === id ? { ...item, status: 'cancelled', updatedAt: new Date().toISOString() } : item));
    return { success: true };
  };

  const deleteProductionPlan = (id: string): { success: boolean; error?: string } => {
    if (!productionPlans.some((item) => item.id === id)) return { success: false, error: 'La planificación ya no existe.' };
    setProductionPlans((previous) => previous.filter((item) => item.id !== id));
    return { success: true };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string): { success: boolean; error?: string } => {
    if (!lotes.some((lote) => lote.id === id)) return { success: false, error: 'El lote ya no existe.' };
    if (productionRecords.some((record) => record.batchId === id)) return { success: false, error: 'No se puede eliminar un lote que conserva unidades individuales. Registra las ventas o mermas para conservar su trazabilidad.' };
    if (expenses.some((expense) => expense.batchId === id)) return { success: false, error: 'No se puede eliminar un lote que tiene gastos asignados; conserva la trazabilidad de sus costos.' };
    if (ventas.some((sale) => sale.loteId === id)) return { success: false, error: 'No se puede eliminar un lote con ventas registradas; conserva el historial y corrige la venta si es necesario.' };
    setLotes((prev) => prev.filter((l) => l.id !== id));
    if (selectedLoteId === id) setSelectedLoteId(null);
    return { success: true };
  };

  // Operaciones Clientes
  const addCliente = (
    data: Omit<Cliente, 'id' | 'totalComprado' | 'totalDeuda' | 'createdAt'>
  ): Cliente => {
    const newCliente: Cliente = {
      ...data,
      id: `cli-${Date.now()}`,
      totalComprado: 0,
      totalDeuda: 0,
      createdAt: new Date().toISOString(),
    };
    setClientes((prev) => [...prev, newCliente]);
    return newCliente;
  };

  const updateCliente = (updated: Cliente) => {
    setClientes((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const deleteCliente = (id: string) => {
    setClientes((prev) => prev.filter((c) => c.id !== id));
  };

  // Operaciones Ventas
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>): { success: boolean; error?: string } => {
    if (!Number.isInteger(newVentaData.cantidadComprada) || newVentaData.cantidadComprada <= 0) return { success: false, error: 'La cantidad vendida debe ser un número entero mayor que cero.' };
    if (!Number.isInteger(newVentaData.unidadesPagadas) || newVentaData.unidadesPagadas < 0 || newVentaData.unidadesPagadas > newVentaData.cantidadComprada) return { success: false, error: 'La cantidad pagada debe corresponder a unidades completas de la venta.' };
    const batchHasUnitRecords = productionRecords.some((record) => record.batchId === newVentaData.loteId);
    const availableUnitRecords = productionRecords
      .filter((record) => record.batchId === newVentaData.loteId && record.status === 'available')
      .sort((a, b) => new Date(a.createdAt || '').getTime() - new Date(b.createdAt || '').getTime());
    let selectedUnitIds: string[] = [];
    if (batchHasUnitRecords) {
      const requestedIds = newVentaData.productUnitIds;
      const selectedRecords = requestedIds
        ? requestedIds.map((id) => availableUnitRecords.find((record) => record.id === id)).filter((record): record is ProductionRecord => Boolean(record))
        : availableUnitRecords.slice(0, newVentaData.cantidadComprada);
      if (selectedRecords.length !== newVentaData.cantidadComprada || (requestedIds && (requestedIds.length !== newVentaData.cantidadComprada || new Set(requestedIds).size !== requestedIds.length))) {
        return { success: false, error: 'No hay suficientes unidades individuales disponibles para completar esta venta.' };
      }
      const assignedToAnotherCustomer = selectedRecords.find((record) => record.purpose === 'customer_order' && (
        record.customerId ? record.customerId !== newVentaData.clienteId :
          (record.customerNameSnapshot || '').trim().toLocaleLowerCase() !== newVentaData.clienteNombre.trim().toLocaleLowerCase()
      ));
      if (assignedToAnotherCustomer) return { success: false, error: `La unidad ${assignedToAnotherCustomer.id.slice(-8)} está asignada al encargo de ${assignedToAnotherCustomer.customerNameSnapshot}.` };
      selectedUnitIds = selectedRecords.map((record) => record.id);
      const paidIds = newVentaData.paidProductUnitIds ?? [];
      if (paidIds.length !== newVentaData.unidadesPagadas || new Set(paidIds).size !== paidIds.length || paidIds.some((id) => !selectedUnitIds.includes(id))) {
        return { success: false, error: 'Selecciona exactamente qué unidades de esta venta quedan pagadas.' };
      }
    }
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const exchangeRateAtPayment = config.tasaCambioBsUSD;
    if (newVentaData.unidadesPagadas > 0 && newVentaData.metodoPago === 'Ninguno') return { success: false, error: 'Selecciona un método de pago si vas a registrar unidades pagadas.' };
    if (newVentaData.unidadesPagadas > 0 && (!Number.isFinite(exchangeRateAtPayment) || exchangeRateAtPayment <= 0)) {
      return { success: false, error: 'Configura una tasa de cambio válida para registrar el cobro.' };
    }
    const saleBatch = lotes.find((batch) => batch.id === newVentaData.loteId);
    if (!saleBatch?.precioVentaUsd && config.monedaPrincipal !== '$' && (!Number.isFinite(exchangeRateAtPayment) || exchangeRateAtPayment <= 0)) {
      return { success: false, error: 'Configura una tasa de cambio válida para convertir el precio histórico a USD.' };
    }
    const priceUsd = saleBatch?.precioVentaUsd ?? (config.monedaPrincipal === '$' ? newVentaData.precioUnitario : newVentaData.precioUnitario / Math.max(exchangeRateAtPayment, 0.000001));
    const totalUsd = priceUsd * newVentaData.cantidadComprada;
    const paymentCurrency = newVentaData.paymentCurrency ?? (config.monedaPrincipal === '$' ? 'USD' : 'VES');
    const newVenta: Venta = {
      ...newVentaData,
      precioUnitarioUsd: priceUsd,
      montoTotalUsd: totalUsd,
      montoPagadoUsd: priceUsd * newVentaData.unidadesPagadas,
      montoPendienteUsd: priceUsd * (newVentaData.cantidadComprada - newVentaData.unidadesPagadas),
      paymentCurrency,
      productUnitIds: selectedUnitIds,
      paidProductUnitIds: newVentaData.paidProductUnitIds ?? [],
      id: `ven-${crypto.randomUUID()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);
    if (newVentaData.unidadesPagadas > 0) {
      const amountUsd = priceUsd * newVentaData.unidadesPagadas;
      const paymentRecord: PaymentRecord = {
        id: `payment-${crypto.randomUUID()}`,
        saleId: newVenta.id,
        customerId: newVenta.clienteId,
        customerNameSnapshot: newVenta.clienteNombre,
        productUnitIds: newVenta.paidProductUnitIds ?? [],
        unitCount: newVentaData.unidadesPagadas,
        currency: paymentCurrency,
        amountOriginal: paymentCurrency === 'USD' ? amountUsd : amountUsd * exchangeRateAtPayment,
        exchangeRate: exchangeRateAtPayment,
        amountUsd,
        amountBs: amountUsd * exchangeRateAtPayment,
        method: newVentaData.metodoPago || 'Efectivo',
        reference: newVentaData.referenciaPago || '',
        paidAt: now.toISOString(),
        createdAt: now.toISOString(),
      };
      setPayments((previous) => [paymentRecord, ...previous]);
    }
    if (selectedUnitIds.length > 0) {
      setProductionRecords((previous) => previous.map((record) => selectedUnitIds.includes(record.id)
        ? { ...record, status: 'sold', updatedAt: now.toISOString() }
        : record
      ));
    }

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesRestantes - newVentaData.cantidadComprada);
        const newStatus = newRestantes > 0 ? 'En Venta' : (lote.unidadesReservadas ?? 0) > 0 ? 'Reservadas' : 'Vendidas';
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newStatus,
        };
      })
    );

    // Actualizar totales y deuda del cliente
    setClientes((prevClientes) =>
      prevClientes.map((cli) => {
        if (cli.id !== newVentaData.clienteId) return cli;
        const newComprado = cli.totalComprado + newVentaData.montoTotal;
        const newDeuda = cli.totalDeuda + newVentaData.montoPendiente;
        return {
          ...cli,
          totalComprado: newComprado,
          totalDeuda: Math.max(0, newDeuda),
          totalCompradoUsd: (cli.totalCompradoUsd ?? (config.monedaPrincipal === '$' ? cli.totalComprado : cli.totalComprado / Math.max(config.tasaCambioBsUSD, 0.000001))) + totalUsd,
          totalDeudaUsd: Math.max(0, (cli.totalDeudaUsd ?? (config.monedaPrincipal === '$' ? cli.totalDeuda : cli.totalDeuda / Math.max(config.tasaCambioBsUSD, 0.000001))) + (newVenta.montoPendienteUsd ?? 0)),
        };
      })
    );
    return { success: true };
  };

  const updateVentaStatus = (ventaId: string, newStatus: VentaStatus, pagadasCount?: number) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        let unidadesPagadas = pagadasCount !== undefined ? pagadasCount : v.unidadesPagadas;

        if (newStatus === 'Pagado') {
          unidadesPagadas = totalUnidades;
        } else if (newStatus === 'No Pagado' || newStatus === 'Sin pagar') {
          unidadesPagadas = 0;
        }

        const unidadesSinPagar = Math.max(0, totalUnidades - unidadesPagadas);
        const montoPagado = unidadesPagadas * v.precioUnitario;
        const montoPendiente = unidadesSinPagar * v.precioUnitario;
        const productUnitIds = v.productUnitIds ?? [];
        const paidProductUnitIds = productUnitIds.length > 0
          ? newStatus === 'Pagado' ? productUnitIds
            : newStatus === 'No Pagado' || newStatus === 'Sin pagar' ? []
            : productUnitIds.slice(0, unidadesPagadas)
          : (v.paidProductUnitIds ?? []);

        // Actualizar deuda en el cliente
        const diferenciaDeuda = montoPendiente - v.montoPendiente;
        setClientes((prevCli) =>
          prevCli.map((c) =>
            c.id === v.clienteId
              ? {
                  ...c,
                  totalDeuda: Math.max(0, c.totalDeuda + diferenciaDeuda),
                }
              : c
          )
        );

        return {
          ...v,
          status: newStatus,
          unidadesPagadas,
          paidProductUnitIds,
          unidadesSinPagar,
          montoPagado,
          montoPendiente,
        };
      })
    );
  };

  const editVentaPayment = (
    ventaId: string,
    updates: {
      unidadesPagadas: number;
      paidProductUnitIds?: string[];
      paymentCurrency?: 'USD' | 'VES';
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ): { success: boolean; error?: string } => {
    const targetSale = ventas.find((sale) => sale.id === ventaId);
    if (!targetSale) return { success: false, error: 'La venta no existe.' };
    if (!Number.isInteger(updates.unidadesPagadas) || updates.unidadesPagadas < targetSale.unidadesPagadas || updates.unidadesPagadas > targetSale.cantidadComprada) return { success: false, error: 'El pago debe corresponder a unidades completas pendientes y no puede reducir cobros anteriores.' };
    const productUnitIds = targetSale.productUnitIds ?? [];
    const previouslyPaidIds = targetSale.paidProductUnitIds ?? [];
    const paidIds = updates.paidProductUnitIds ?? previouslyPaidIds;
    if (productUnitIds.length > 0 && (paidIds.length !== updates.unidadesPagadas || new Set(paidIds).size !== paidIds.length || paidIds.some((id) => !productUnitIds.includes(id)))) {
      return { success: false, error: 'Selecciona las unidades completas que quedan pagadas.' };
    }
    if (productUnitIds.length > 0 && previouslyPaidIds.some((id) => !paidIds.includes(id))) {
      return { success: false, error: 'No se pueden retirar unidades de un pago ya registrado. Registra un ajuste por separado si hubo un error.' };
    }
    if (productUnitIds.length === 0 && updates.unidadesPagadas < targetSale.unidadesPagadas) {
      return { success: false, error: 'No se puede reducir el total de unidades ya cobradas.' };
    }
    const newPaidIds = productUnitIds.length > 0 ? paidIds.filter((id) => !previouslyPaidIds.includes(id)) : [];
    const newlyPaidCount = productUnitIds.length > 0 ? newPaidIds.length : Math.max(0, updates.unidadesPagadas - targetSale.unidadesPagadas);
    const paymentRate = config.tasaCambioBsUSD;
    const effectivePaymentMethod = updates.metodoPago ?? targetSale.metodoPago;
    if (newlyPaidCount > 0 && effectivePaymentMethod === 'Ninguno') return { success: false, error: 'Selecciona un método de pago para registrar el cobro.' };
    if (newlyPaidCount > 0 && (!Number.isFinite(paymentRate) || paymentRate <= 0)) return { success: false, error: 'Configura una tasa de cambio válida para registrar el cobro.' };
    const unitPriceUsd = targetSale.precioUnitarioUsd ?? (config.monedaPrincipal === '$' ? targetSale.precioUnitario : targetSale.precioUnitario / Math.max(paymentRate, 0.000001));
    const paymentCurrency = updates.paymentCurrency ?? (config.monedaPrincipal === '$' ? 'USD' : 'VES');
    if (newlyPaidCount > 0) {
      const amountUsd = unitPriceUsd * newlyPaidCount;
      const paymentRecord: PaymentRecord = {
        id: `payment-${crypto.randomUUID()}`,
        saleId: targetSale.id,
        customerId: targetSale.clienteId,
        customerNameSnapshot: targetSale.clienteNombre,
        productUnitIds: newPaidIds,
        unitCount: newlyPaidCount,
        currency: paymentCurrency,
        amountOriginal: paymentCurrency === 'USD' ? amountUsd : amountUsd * paymentRate,
        exchangeRate: paymentRate,
        amountUsd,
        amountBs: amountUsd * paymentRate,
        method: effectivePaymentMethod,
        reference: updates.referenciaPago ?? targetSale.referenciaPago ?? '',
        paidAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      setPayments((previous) => [paymentRecord, ...previous]);
    }
    const totalUnidades = targetSale.cantidadComprada;
    const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
    const validSinPagar = Math.max(0, totalUnidades - validPagadas);
    const newMontoPagado = validPagadas * targetSale.precioUnitario;
    const newMontoPendiente = validSinPagar * targetSale.precioUnitario;
    const newMontoPagadoUsd = validPagadas * unitPriceUsd;
    const newMontoPendienteUsd = validSinPagar * unitPriceUsd;
    const newStatus: VentaStatus = validSinPagar === totalUnidades ? 'Sin pagar' : validSinPagar > 0 ? 'Debe' : 'Pagado';
    const diferenciaDeuda = newMontoPendiente - targetSale.montoPendiente;
    const oldPendingUsd = targetSale.montoPendienteUsd ?? Math.max(0, (targetSale.montoTotalUsd ?? unitPriceUsd * totalUnidades) - (targetSale.montoPagadoUsd ?? unitPriceUsd * targetSale.unidadesPagadas));
    const diferenciaDeudaUsd = newMontoPendienteUsd - oldPendingUsd;

    setClientes((previous) => previous.map((customer) => customer.id === targetSale.clienteId
      ? {
          ...customer,
          totalDeuda: Math.max(0, customer.totalDeuda + diferenciaDeuda),
          totalDeudaUsd: Math.max(0, (customer.totalDeudaUsd ?? (config.monedaPrincipal === '$' ? customer.totalDeuda : customer.totalDeuda / Math.max(config.tasaCambioBsUSD, 0.000001))) + diferenciaDeudaUsd),
        }
      : customer
    ));

    setVentas((previous) => previous.map((sale) => sale.id === ventaId ? {
      ...sale,
      unidadesPagadas: validPagadas,
      paidProductUnitIds: productUnitIds.length > 0 ? paidIds : (sale.paidProductUnitIds ?? []),
      paymentCurrency: newlyPaidCount > 0 ? paymentCurrency : sale.paymentCurrency,
      unidadesSinPagar: validSinPagar,
      montoPagado: newMontoPagado,
      montoPendiente: newMontoPendiente,
      montoPagadoUsd: newMontoPagadoUsd,
      montoPendienteUsd: newMontoPendienteUsd,
      status: newStatus,
      metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : sale.metodoPago,
      referenciaPago: updates.referenciaPago !== undefined ? updates.referenciaPago : sale.referenciaPago,
      nota: updates.nota !== undefined ? updates.nota : sale.nota,
    } : sale));
    return { success: true };
  };

  const deleteVenta = (id: string): { success: boolean; error?: string } => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return { success: false, error: 'La venta ya no existe.' };
    if (payments.some((payment) => payment.saleId === id) || ventaToDelete.unidadesPagadas > 0) {
      return { success: false, error: 'No se puede eliminar una venta con cobros registrados. Conserva el historial de pagos y registra una corrección por separado.' };
    }

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = Math.min(lote.unidadesProducidas - newVendidas - (lote.unidadesReservadas ?? 0), lote.unidadesRestantes + ventaToDelete.cantidadComprada);
        const status = newRestantes > 0 ? 'En Venta' : (lote.unidadesReservadas ?? 0) > 0 ? 'Reservadas' : newVendidas > 0 ? 'Vendidas' : 'En proceso';
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: Math.max(0, newRestantes),
          status,
        };
      })
    );

    // Restaurar las unidades individuales vinculadas a esta venta.
    const soldUnitIds = ventaToDelete.productUnitIds ?? [];
    if (soldUnitIds.length > 0) {
      setProductionRecords((previous) => previous.map((record) => soldUnitIds.includes(record.id)
        ? { ...record, status: 'available', updatedAt: new Date().toISOString() }
        : record
      ));
    }

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
              totalCompradoUsd: Math.max(0, (c.totalCompradoUsd ?? (config.monedaPrincipal === '$' ? c.totalComprado : c.totalComprado / Math.max(config.tasaCambioBsUSD, 0.000001))) - (ventaToDelete.montoTotalUsd ?? (config.monedaPrincipal === '$' ? ventaToDelete.montoTotal : ventaToDelete.montoTotal / Math.max(config.tasaCambioBsUSD, 0.000001)))),
              totalDeudaUsd: Math.max(0, (c.totalDeudaUsd ?? (config.monedaPrincipal === '$' ? c.totalDeuda : c.totalDeuda / Math.max(config.tasaCambioBsUSD, 0.000001))) - (ventaToDelete.montoPendienteUsd ?? (config.monedaPrincipal === '$' ? ventaToDelete.montoPendiente : ventaToDelete.montoPendiente / Math.max(config.tasaCambioBsUSD, 0.000001)))),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
    return { success: true };
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  // Reinicio de datos operativos: conserva exclusivamente el PIN administrador.
  // El resto de la configuración queda vacío para que el usuario la complete.
  const resetToDefaults = () => {
    setConfig({
      nombreNegocio: '',
      nombreUsuario: '',
      emailAdmin: '',
      monedaPrincipal: '

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      productionRecords,
      expenses,
      payments,
      equipment,
      productionPlans,
      ventas,
      clientes,
      purchases,
      suppliers,
      inventoryMovements,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      const isRecordArray = (value: unknown): boolean =>
        Array.isArray(value) && value.every((record) =>
          record !== null && typeof record === 'object' && !Array.isArray(record) &&
          typeof (record as { id?: unknown }).id === 'string' && Boolean((record as { id: string }).id.trim())
        );
      const requiredCollections = ['insumos', 'recetas', 'lotes'];
      const optionalCollections = [
        'productionRecords', 'expenses', 'payments', 'equipment', 'productionPlans',
        'ventas', 'clientes', 'purchases', 'suppliers', 'inventoryMovements',
      ];
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
      if (!requiredCollections.every((key) => isRecordArray(parsed[key]))) return false;
      if (!optionalCollections.every((key) => parsed[key] === undefined || isRecordArray(parsed[key]))) return false;
      if (parsed.config !== undefined && (!parsed.config || typeof parsed.config !== 'object' || Array.isArray(parsed.config))) return false;

      if (parsed.config) setConfig(parsed.config);
      setInsumos(parsed.insumos);
      setRecetas(parsed.recetas);
      setLotes(parsed.lotes);
      setProductionRecords(parsed.productionRecords ?? []);
      setExpenses(parsed.expenses ?? []);
      setPayments(parsed.payments ?? []);
      setEquipment(parsed.equipment ?? []);
      setProductionPlans(parsed.productionPlans ?? []);
      setVentas(parsed.ventas ?? []);
      setClientes(parsed.clientes ?? []);
      setPurchases(parsed.purchases ?? []);
      setSuppliers(parsed.suppliers ?? []);
      setInventoryMovements(parsed.inventoryMovements ?? []);
      return true;
    } catch {
      return false;
    }
  };

  if (storageError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBF9F6] p-6 text-[#2C1810]">
        <div className="max-w-xl rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-semibold">No se pudo abrir Cookie de forma segura</h1>
          <p className="mt-3 whitespace-pre-wrap text-sm text-gray-700">{storageError}</p>
          <p className="mt-3 text-sm text-gray-600">
            Los datos anteriores de localStorage no se han eliminado. Corrige el problema y vuelve a cargar la aplicación.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-lg bg-[#3E2010] px-4 py-2 text-sm font-semibold text-white"
          >
            Volver a intentar
          </button>
        </div>
      </div>
    );
  }

  if (!storageReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBF9F6] text-[#5C3D2E]">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-[#E8DFD3] border-t-[#3E2010]" />
          <p className="mt-4 text-sm font-medium">Preparando almacenamiento seguro…</p>
        </div>
      </div>
    );
  }

  return (
    <AppContext.Provider
      value={{
        config,
        insumos,
        recetas,
        lotes,
        productionRecords,
        expenses,
        payments,
        equipment,
        productionPlans,
        ventas,
        clientes,
        purchases,
        suppliers,
        addSupplier,
        addPurchase,
        inventoryMovements,
        adjustPhysicalStock,
        isAdminUnlocked,
        selectedLoteId,
        activeNavTab,
        isDarkMode,
        setActiveNavTab,
        setSelectedLoteId,
        toggleDarkMode,
        formatMoney,
        convertCurrency,
        verifyAdminPin,
        lockAdmin,
        unlockAdmin,
        executeWithAdminAuth,
        addInsumo,
        updateInsumo,
        deleteInsumo,
        restockInsumo,
        addReceta,
        updateReceta,
        deleteReceta,
        elaborarReceta,
        markProductionRecordWasted,
        releaseProductionRecord,
        addExpense,
        deleteExpense,
        addEquipment,
        updateEquipment,
        deleteEquipment,
        addProductionPlan,
        cancelProductionPlan,
        deleteProductionPlan,
        updateLote,
        deleteLote,
        addVenta,
        updateVentaStatus,
        editVentaPayment,
        deleteVenta,
        addCliente,
        updateCliente,
        deleteCliente,
        updateConfig,
        resetToDefaults,
        exportDatabaseJson,
        importDatabaseJson,
        adminAuthModalOpen,
        adminAuthDescription,
        closeAdminAuthModal,
        recoveryEmailNotification,
        sendRecoveryEmail,
        dismissRecoveryNotification,
        assignedRecoveryPin,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp debe ser usado dentro de un AppProvider');
  }
  return context;
};
,
    tasaCambioBsUSD: 0,
    claveAdmin: '1234',
    avatarUrl: '',
  }));

  // Insumos
  const [insumos, setInsumos] = useState<Insumo[]>(() => readStoredValue(STORAGE_KEYS.INSUMOS, []));

  // Recetas
  const [recetas, setRecetas] = useState<Receta[]>(() => readStoredValue(STORAGE_KEYS.RECETAS, []));

  // Lotes en Venta
  const [lotes, setLotes] = useState<LoteProducto[]>(() => readStoredValue(STORAGE_KEYS.LOTES, []));
  const [productionRecords, setProductionRecords] = useState<ProductionRecord[]>(() => readStoredValue('dg_production_records_v1', []));
  const [expenses, setExpenses] = useState<ExpenseRecord[]>(() => readStoredValue(STORAGE_KEYS.EXPENSES, []));
  const [payments, setPayments] = useState<PaymentRecord[]>(() => readStoredValue(STORAGE_KEYS.PAYMENTS, []));
  const [equipment, setEquipment] = useState<EquipmentRecord[]>(() => readStoredValue(STORAGE_KEYS.EQUIPMENT, []));
  const [productionPlans, setProductionPlans] = useState<ProductionPlan[]>(() => readStoredValue(STORAGE_KEYS.PRODUCTION_PLANS, []));

  // Ventas
  const [ventas, setVentas] = useState<Venta[]>(() => readStoredValue(STORAGE_KEYS.VENTAS, []));

  // Clientes
  const [clientes, setClientes] = useState<Cliente[]>(() => readStoredValue(STORAGE_KEYS.CLIENTES, []));
  const [purchases, setPurchases] = useState<PurchaseRecord[]>(() => readStoredValue('dg_purchases_v1', []));
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>(() => readStoredValue('dg_suppliers_v1', []));
  const [inventoryMovements, setInventoryMovements] = useState<InventoryMovement[]>(() => readStoredValue('dg_inventory_movements_v1', []));

  // UI State
  const [activeNavTab, setActiveNavTab] = useState<string>('ventas');
  const [selectedLoteId, setSelectedLoteId] = useState<string | null>('lote-1');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => readStoredValue(STORAGE_KEYS.DARK_MODE, false));

  // Admin PIN Auth State
  const [isAdminUnlocked, setIsAdminUnlocked] = useState<boolean>(false);
  const [adminAuthModalOpen, setAdminAuthModalOpen] = useState<boolean>(false);
  const [adminAuthDescription, setAdminAuthDescription] = useState<string>('');
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);

  // Recuperación de PIN por Correo
  const [assignedRecoveryPin, setAssignedRecoveryPin] = useState<string | null>(null);
  const [recoveryEmailNotification, setRecoveryEmailNotification] = useState<{
    to: string;
    pin: string;
    timestamp: string;
    subject: string;
  } | null>(null);

  // Inicializar IndexedDB y migrar sin borrar el respaldo legado.
  useEffect(() => {
    let cancelled = false;

    const initializeStorage = async () => {
      try {
        const migration = await migrateLegacyLocalStorage();
        if (migration.status === 'needs-review') {
          throw new Error(
            `Los datos anteriores necesitan revisión antes de abrir Cookie:\\n- ${migration.warnings.join('\\n- ')}`
          );
        }

        const [savedConfig, savedInsumos, savedRecetas, savedLotes, savedProductionRecords, savedVentas, savedClientes, savedPurchases, savedSuppliers, savedMovements, savedPayments, savedExpenses, savedEquipment, savedProductionPlans] =
          await Promise.all([
            getAllRecords<ConfiguracionApp & { id: string }>(COOKIE_STORES.config),
            getAllRecords<Insumo>(COOKIE_STORES.articles),
            getAllRecords<Receta>(COOKIE_STORES.recipes),
            getAllRecords<LoteProducto>(COOKIE_STORES.productionBatches),
            getAllRecords<ProductionRecord>(COOKIE_STORES.productionRecords),
            getAllRecords<Venta>(COOKIE_STORES.sales),
            getAllRecords<Cliente>(COOKIE_STORES.customers),
            getAllRecords<PurchaseRecord>(COOKIE_STORES.purchases),
            getAllRecords<SupplierRecord>(COOKIE_STORES.suppliers),
            getAllRecords<InventoryMovement>(COOKIE_STORES.inventoryMovements),
            getAllRecords<PaymentRecord>(COOKIE_STORES.payments),
            getAllRecords<ExpenseRecord>(COOKIE_STORES.expenses),
            getAllRecords<EquipmentRecord>(COOKIE_STORES.equipment),
            getAllRecords<ProductionPlan>(COOKIE_STORES.productionPlans),
          ]);

        if (cancelled) return;

        const hasStoredData =
          savedConfig.length > 0 ||
          savedInsumos.length > 0 ||
          savedRecetas.length > 0 ||
          savedLotes.length > 0 ||
          savedProductionRecords.length > 0 ||
          savedPayments.length > 0 ||
          savedExpenses.length > 0 ||
          savedEquipment.length > 0 ||
          savedProductionPlans.length > 0 ||
          savedVentas.length > 0 ||
          savedClientes.length > 0 ||
          savedPurchases.length > 0 ||
          savedSuppliers.length > 0 ||
          savedMovements.length > 0;

        if (hasStoredData) {
          if (savedConfig[0]) {
            const configData = Object.fromEntries(
              Object.entries(savedConfig[0]).filter(([key]) => key !== 'id')
            ) as ConfiguracionApp;
            setConfig(configData);
          }
          // Aplicar también colecciones vacías: pueden ser resultado de que el
          // usuario haya eliminado todos sus registros intencionalmente.
          setInsumos(savedInsumos);
          setRecetas(savedRecetas);
          setLotes(savedLotes);
          setProductionRecords(savedProductionRecords);
          setPayments(savedPayments);
          setExpenses(savedExpenses);
          setEquipment(savedEquipment);
          setProductionPlans(savedProductionPlans);
          setVentas(savedVentas);
          setClientes(savedClientes);
        }
        setPurchases(savedPurchases);
        setSuppliers(savedSuppliers);
        setInventoryMovements(savedMovements);

        setStorageReady(true);
      } catch (error) {
        if (!cancelled) {
          setStorageError(
            error instanceof Error ? error.message : 'No se pudo inicializar el almacenamiento local.'
          );
        }
      }
    };

    void initializeStorage();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persistir una copia estructurada en IndexedDB. localStorage se conserva
  // como respaldo compatible durante esta etapa de transición.
  useEffect(() => {
    if (!storageReady || storageError) return;

    const persist = async () => {
      await persistApplicationSnapshot({
        config: { ...config, id: 'app-config' },
        articles: insumos,
        recipes: recetas,
        productionBatches: lotes,
        productionRecords,
        sales: ventas,
        customers: clientes,
        purchases,
        suppliers,
        inventoryMovements,
        payments,
        expenses,
        equipment,
        productionPlans,
      });
    };

    void persist().catch((error: unknown) => {
      setStorageError(
        error instanceof Error ? `No se pudieron guardar los datos en IndexedDB: ${error.message}` : 'No se pudieron guardar los datos en IndexedDB.'
      );
    });
  }, [storageReady, storageError, config, insumos, recetas, lotes, productionRecords, ventas, clientes, purchases, suppliers, inventoryMovements, payments, expenses, equipment, productionPlans]);

  // Guardar en localStorage
  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(config));
  }, [config]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.INSUMOS, JSON.stringify(insumos));
  }, [insumos]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.RECETAS, JSON.stringify(recetas));
  }, [recetas]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.LOTES, JSON.stringify(lotes));
  }, [lotes]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_production_records_v1', JSON.stringify(productionRecords));
  }, [storageReady, productionRecords]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(expenses));
  }, [storageReady, expenses]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.PAYMENTS, JSON.stringify(payments));
  }, [storageReady, payments]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.EQUIPMENT, JSON.stringify(equipment));
  }, [storageReady, equipment]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.PRODUCTION_PLANS, JSON.stringify(productionPlans));
  }, [storageReady, productionPlans]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.VENTAS, JSON.stringify(ventas));
  }, [ventas]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem(STORAGE_KEYS.CLIENTES, JSON.stringify(clientes));
  }, [clientes]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_purchases_v1', JSON.stringify(purchases));
  }, [storageReady, purchases]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_suppliers_v1', JSON.stringify(suppliers));
  }, [storageReady, suppliers]);

  useEffect(() => {
    if (!storageReady) return;
    localStorage.setItem('dg_inventory_movements_v1', JSON.stringify(inventoryMovements));
  }, [storageReady, inventoryMovements]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.DARK_MODE, JSON.stringify(isDarkMode));
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  const toggleDarkMode = () => setIsDarkMode((prev) => !prev);

  // Formato monetario
  const formatMoney = useCallback(
    (amount: number, forceCurrency?: 'Bs' | '$'): string => {
      const curr = forceCurrency || config.monedaPrincipal;
      const numStr = amount.toLocaleString('es-VE', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
      if (curr === '$') {
        return `$ ${numStr}`;
      }
      return `${numStr} Bs`;
    },
    [config.monedaPrincipal]
  );

  const convertCurrency = useCallback(
    (amount: number, from: 'Bs' | '$', to: 'Bs' | '$'): number => {
      if (from === to) return amount;
      const rate = config.tasaCambioBsUSD || 40.0;
      if (from === 'Bs' && to === '$') return amount / rate;
      return amount * rate;
    },
    [config.tasaCambioBsUSD]
  );

  // Enviar PIN asignado al correo electrónico del Administrador
  const sendRecoveryEmail = useCallback(
    (customEmail?: string) => {
      const targetEmail = (customEmail || config.emailAdmin || 'thewest201013@gmail.com').trim();
      // Generar PIN asignado de 6 dígitos
      const generatedPin = Math.floor(100000 + Math.random() * 900000).toString();
      setAssignedRecoveryPin(generatedPin);

      const now = new Date();
      const timeStr = now.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });
      const notif = {
        to: targetEmail,
        pin: generatedPin,
        timestamp: timeStr,
        subject: 'Clave / PIN Asignado de Administrador - DulceGestión',
      };
      setRecoveryEmailNotification(notif);

      return {
        success: true,
        pin: generatedPin,
        email: targetEmail,
      };
    },
    [config.emailAdmin]
  );

  const dismissRecoveryNotification = useCallback(() => {
    setRecoveryEmailNotification(null);
  }, []);

  // Seguridad Admin
  const verifyAdminPin = useCallback(
    (pin: string): boolean => {
      const cleanInput = pin.trim();
      const isMasterPin = cleanInput === config.claveAdmin.trim();
      const isAssignedPin = Boolean(assignedRecoveryPin && cleanInput === assignedRecoveryPin.trim());
      return isMasterPin || isAssignedPin;
    },
    [config.claveAdmin, assignedRecoveryPin]
  );

  const unlockAdmin = useCallback(
    (pin: string): boolean => {
      if (verifyAdminPin(pin)) {
        setIsAdminUnlocked(true);
        if (pendingAction) {
          pendingAction();
          setPendingAction(null);
        }
        setAdminAuthModalOpen(false);
        return true;
      }
      return false;
    },
    [verifyAdminPin, pendingAction]
  );

  const lockAdmin = () => {
    setIsAdminUnlocked(false);
  };

  const executeWithAdminAuth = useCallback(
    (action: () => void, actionDescription?: string) => {
      if (isAdminUnlocked) {
        action();
      } else {
        setPendingAction(() => action);
        setAdminAuthDescription(actionDescription || 'autorizar esta operación en el sistema');
        setAdminAuthModalOpen(true);
      }
    },
    [isAdminUnlocked]
  );

  const closeAdminAuthModal = () => {
    setAdminAuthModalOpen(false);
    setPendingAction(null);
  };

  // Helper para recalcular status de insumo
  const calculateInsumoStatus = (restante: number, cantidad: number) => {
    if (restante <= 0) return 'Agotado';
    if (restante <= cantidad * 0.25 || restante <= 2) return 'Por agotarse';
    return 'Disponible';
  };

  // Inventario y compras
  const createPurchaseRecord = (
    articleId: string,
    quantity: number,
    totalCost: number,
    unit: Insumo['unidad'],
    currency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES',
    articleNameSnapshot = '',
    supplierNameSnapshot: string | null = null
  ): PurchaseRecord => {
    const exchangeRate = config.tasaCambioBsUSD;
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) throw new Error('Configura una tasa de cambio válida antes de registrar la compra.');
    const totalUsd = currency === 'USD' ? totalCost : totalCost / exchangeRate;
    const totalBs = currency === 'VES' ? totalCost : totalCost * exchangeRate;

    return {
      id: `purchase-${crypto.randomUUID()}`,
      supplierId: null,
      supplierNameSnapshot: supplierNameSnapshot?.trim() || null,
      purchasedAt: new Date().toISOString(),
      currency,
      exchangeRate,
      totalUsd,
      totalBs,
      lines: [{
        articleId,
        articleNameSnapshot,
        quantity,
        unit,
        unitPriceUsd: quantity > 0 ? totalUsd / quantity : 0,
        unitPriceBs: quantity > 0 ? totalBs / quantity : 0,
        lineTotalUsd: totalUsd,
        lineTotalBs: totalBs,
      }],
    };
  };

  const convertPurchaseAmountToMainCurrency = (amount: number, currency: PurchaseRecord['currency']) => {
    const exchangeRate = config.tasaCambioBsUSD;
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) throw new Error('Configura una tasa de cambio válida antes de registrar la compra.');
    const mainCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES';
    if (currency === mainCurrency) return amount;
    return mainCurrency === 'USD' ? amount / exchangeRate : amount * exchangeRate;
  };

  const addInsumo = (
    newInsumoData: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>,
    purchaseCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES'
  ) => {
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const precioPrincipal = convertPurchaseAmountToMainCurrency(newInsumoData.precio, purchaseCurrency);
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = precioPrincipal / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      precio: precioPrincipal,
      costoPorPaquete: newInsumoData.costoPorPaquete === undefined
        ? undefined
        : convertPurchaseAmountToMainCurrency(newInsumoData.costoPorPaquete, purchaseCurrency),
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumoData.precio, newInsumo.unidad, purchaseCurrency, newInsumo.nombre, newInsumo.proveedor?.trim() || null),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // La edición de datos descriptivos no debe alterar el saldo físico ni el consumo acumulado.
    const restante = updated.restante;
    const status = calculateInsumoStatus(restante, updated.cantidad);
    setInsumos((prev) =>
      prev.map((item) =>
        item.id === updated.id
          ? {
              ...updated,
              restante,
              status,
              costoPorUnidadBase:
                updated.cantidad > 0 ? updated.precio / updated.cantidad : updated.costoPorUnidadBase,
            }
          : item
      )
    );
  };

  const deleteInsumo = (id: string): { success: boolean; error?: string } => {
    const article = insumos.find((item) => item.id === id);
    if (!article) return { success: false, error: 'El insumo ya no existe.' };
    const dependentRecipe = recetas.find((recipe) => recipe.ingredientes.some((ingredient) => ingredient.insumoId === id));
    if (dependentRecipe) return { success: false, error: `No se puede eliminar: la receta «${dependentRecipe.nombre}» todavía utiliza este insumo. Edita primero la receta.` };
    // Se conservan compras y movimientos históricos mediante sus snapshots.
    setInsumos((prev) => prev.filter((item) => item.id !== id));
    return { success: true };
  };

  const restockInsumo = (
    id: string,
    additionalAmount: number,
    additionalCost: number,
    purchaseCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '$' ? 'USD' : 'VES'
  ) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad, purchaseCurrency, currentItem.nombre, currentItem.proveedor?.trim() || null);
    const purchaseCostInMainCurrency = convertPurchaseAmountToMainCurrency(additionalCost, purchaseCurrency);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = purchaseCostInMainCurrency / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: purchaseCostInMainCurrency,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  const addSupplier = (data: Omit<SupplierRecord, 'id' | 'createdAt'>): SupplierRecord => {
    const name = data.name.trim();
    if (!name) throw new Error('El proveedor necesita un nombre.');
    const existing = suppliers.find((supplier) => supplier.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (existing) return existing;
    const supplier: SupplierRecord = {
      ...data,
      name,
      phone: data.phone.trim(),
      notes: data.notes.trim(),
      id: 'sup-' + crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    setSuppliers((prev) => [supplier, ...prev]);
    return supplier;
  };

  const addPurchase = (input: {
    supplierId: string | null;
    supplierNameSnapshot?: string | null;
    currency: 'USD' | 'VES';
    purchasedAt?: string;
    lines: Array<{ articleId: string; quantity: number; totalCost: number }>;
  }): { success: boolean; error?: string } => {
    if (!input.lines.length) return { success: false, error: 'Agrega al menos un insumo a la compra.' };
    if (input.supplierId && !suppliers.some((supplier) => supplier.id === input.supplierId) && !input.supplierNameSnapshot) return { success: false, error: 'El proveedor seleccionado ya no existe.' };
    const purchaseDate = input.purchasedAt ? new Date(input.purchasedAt) : new Date();
    if (Number.isNaN(purchaseDate.getTime())) return { success: false, error: 'La fecha de compra no es válida.' };
    const validated = input.lines.map((line) => {
      const article = insumos.find((item) => item.id === line.articleId);
      if (!article) throw new Error('Uno de los insumos seleccionados ya no existe.');
      if (!Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.totalCost) || line.totalCost < 0) {
        throw new Error('Revisa las cantidades y costos de la compra.');
      }
      return { line, article };
    });
    const ids = validated.map(({ line }) => line.articleId);
    if (new Set(ids).size !== ids.length) {
      return { success: false, error: 'No repitas el mismo insumo en una compra; combina sus cantidades en una sola línea.' };
    }
    const exchangeRate = config.tasaCambioBsUSD;
    if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
      return { success: false, error: 'Configura una tasa de cambio válida antes de registrar la compra.' };
    }
    const lines = validated.map(({ line, article }) => {
      const totalUsd = input.currency === 'USD' ? line.totalCost : line.totalCost / exchangeRate;
      const totalBs = input.currency === 'VES' ? line.totalCost : line.totalCost * exchangeRate;
      return { article, quantity: line.quantity, totalUsd, totalBs, unitPriceUsd: totalUsd / line.quantity, unitPriceBs: totalBs / line.quantity };
    });
    const purchase: PurchaseRecord = {
      id: 'purchase-' + crypto.randomUUID(),
      supplierId: input.supplierId,
      supplierNameSnapshot: input.supplierId ? input.supplierNameSnapshot ?? suppliers.find((supplier) => supplier.id === input.supplierId)?.name ?? null : null,
      purchasedAt: purchaseDate.toISOString(),
      currency: input.currency,
      exchangeRate,
      totalUsd: lines.reduce((sum, line) => sum + line.totalUsd, 0),
      totalBs: lines.reduce((sum, line) => sum + line.totalBs, 0),
      lines: lines.map(({ article, quantity, totalUsd, totalBs, unitPriceUsd, unitPriceBs }) => ({
        articleId: article.id, articleNameSnapshot: article.nombre, quantity, unit: article.unidad, unitPriceUsd, unitPriceBs,
        lineTotalUsd: totalUsd, lineTotalBs: totalBs,
      })),
    };
    const mainCurrency: 'USD' | 'VES' = config.monedaPrincipal === '$' ? 'USD' : 'VES';
    setInsumos((previous) => previous.map((article) => {
      const line = lines.find((entry) => entry.article.id === article.id);
      if (!line) return article;
      const latestCost = mainCurrency === 'USD' ? line.totalUsd : line.totalBs;
      const newQuantity = article.cantidad + line.quantity;
      const newRemaining = article.restante + line.quantity;
      return {
        ...article, cantidad: newQuantity, restante: newRemaining, precio: latestCost,
        costoPorUnidadBase: latestCost / line.quantity,
        status: calculateInsumoStatus(newRemaining, newQuantity),
      };
    }));
    setPurchases((previous) => [purchase, ...previous]);
    return { success: true };
  };

  const adjustPhysicalStock = (
    articleId: string,
    countedRemaining: number,
    reason: string
  ): { success: boolean; error?: string } => {
    const article = insumos.find((item) => item.id === articleId);
    if (!article) return { success: false, error: 'El insumo ya no existe.' };
    if (!Number.isFinite(countedRemaining) || countedRemaining < 0) {
      return { success: false, error: 'La existencia física debe ser un número igual o mayor que cero.' };
    }
    if (!reason.trim()) return { success: false, error: 'Indica el motivo del ajuste físico.' };
    const occurredAt = new Date().toISOString();
    const movement: InventoryMovement = {
      id: 'movement-' + crypto.randomUUID(),
      articleId,
      articleNameSnapshot: article.nombre,
      unit: article.unidad,
      previousRemaining: article.restante,
      countedRemaining,
      difference: countedRemaining - article.restante,
      reason: reason.trim(),
      occurredAt,
    };
    setInsumos((previous) => previous.map((item) => item.id === articleId
      ? { ...item, restante: countedRemaining, status: calculateInsumoStatus(countedRemaining, item.cantidad) }
      : item
    ));
    setInventoryMovements((previous) => [movement, ...previous]);
    return { success: true };
  };

  // Recetas CRUD
  const isValidRecipe = (recipe: Pick<Receta, 'nombre' | 'porcionesBase' | 'precioSugeridoVenta' | 'ingredientes' | 'escalas' | 'precioSugeridoVentaUsd'>) => {
    const scales = recipe.escalas ?? [];
    if (!recipe.nombre.trim() || !Number.isFinite(recipe.porcionesBase) || recipe.porcionesBase <= 0 ||
      !Number.isFinite(recipe.precioSugeridoVenta) || recipe.precioSugeridoVenta < 0 ||
      (recipe.precioSugeridoVentaUsd !== undefined && (!Number.isFinite(recipe.precioSugeridoVentaUsd) || recipe.precioSugeridoVentaUsd < 0)) || recipe.ingredientes.length === 0 ||
      scales.some((scale) => !scale.etiqueta.trim() || !Number.isFinite(scale.multiplicador) || scale.multiplicador <= 0) ||
      new Set(scales.map((scale) => scale.multiplicador)).size !== scales.length) return false;
    return recipe.ingredientes.every((ingredient) => {
      const article = insumos.find((item) => item.id === ingredient.insumoId);
      const compatible = article && (ingredient.unidad === article.unidad ||
        (isWeightUnit(ingredient.unidad) && isWeightUnit(article.unidad)) ||
        (isVolumeUnit(ingredient.unidad) && isVolumeUnit(article.unidad)));
      return Boolean(compatible) && Number.isFinite(ingredient.cantidad) && ingredient.cantidad > 0;
    });
  };

  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    if (!isValidRecipe(newRecetaData)) return;
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
    if (!isValidRecipe(updated)) return;
    setRecetas((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const deleteReceta = (id: string) => {
    setRecetas((prev) => prev.filter((r) => r.id !== id));
  };

  // Elaboración / Hornear Receta
  const elaborarReceta = (
    recetaId: string,
    unidadesReales: number,
    escalaEtiqueta: string,
    multiplicador: number,
    orderDetails?: { purpose: 'stock' | 'customer_order'; customerId?: string | null; customerName?: string | null; deliveryDate?: string | null }
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };
    if (!Number.isInteger(unidadesReales) || unidadesReales <= 0) return { success: false, error: 'La cantidad producida debe ser un número entero mayor que cero.' };
    const purpose = orderDetails?.purpose ?? 'stock';
    const selectedCustomer = orderDetails?.customerId ? clientes.find((customer) => customer.id === orderDetails.customerId) : null;
    if (orderDetails?.customerId && !selectedCustomer) return { success: false, error: 'El cliente seleccionado ya no existe.' };
    const customerNameSnapshot = (orderDetails?.customerName || selectedCustomer?.nombre || '').trim();
    if (purpose === 'customer_order' && !customerNameSnapshot) return { success: false, error: 'Indica el nombre del cliente para este encargo.' };
    const matchingCustomer = selectedCustomer ?? clientes.find((customer) => customer.nombre.trim().toLocaleLowerCase() === customerNameSnapshot.toLocaleLowerCase()) ?? null;
    const orderCustomerId = purpose === 'customer_order' ? matchingCustomer?.id ?? `cli-${crypto.randomUUID()}` : null;
    const deliveryDate = orderDetails?.deliveryDate || null;
    if (deliveryDate && Number.isNaN(new Date(deliveryDate).getTime())) return { success: false, error: 'La fecha de entrega no es válida.' };
    if (!Number.isFinite(multiplicador) || multiplicador <= 0) return { success: false, error: 'El multiplicador de la receta no es válido.' };
    if (!receta.ingredientes.length) return { success: false, error: 'La receta no tiene ingredientes configurados.' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;
      if (!Number.isFinite(cantidadNecesaria) || cantidadNecesaria <= 0) {
        faltantes.push(`${ing.nombre} (cantidad de ingrediente no válida)`);
        continue;
      }

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // No se permite convertir entre dimensiones distintas (masa, volumen y unidades).
      const unidadesCompatibles = ing.unidad === insumo.unidad ||
        (isWeightUnit(ing.unidad) && isWeightUnit(insumo.unidad)) ||
        (isVolumeUnit(ing.unidad) && isVolumeUnit(insumo.unidad));
      if (!unidadesCompatibles) {
        faltantes.push(`${ing.nombre} (unidad incompatible con el insumo del inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad del insumo.
      const cantidadEnUnidadInsumo = convertUnit(cantidadNecesaria, ing.unidad, insumo.unidad);

      // Costo por unidad base de inventario
      const costoItem = cantidadEnUnidadInsumo * insumo.costoPorUnidadBase;
      costoTotalMateriales += costoItem;
      materialesGastados.push({
        insumoId: insumo.id,
        nombre: insumo.nombre,
        cantidadGastada: cantidadNecesaria,
        unidad: ing.unidad,
        cantidadDeducidaInsumo: cantidadEnUnidadInsumo,
        unidadInsumo: insumo.unidad,
        costo: costoItem,
      });
    }

    if (faltantes.length > 0) {
      return {
        success: false,
        error: `Insumos insuficientes:\n• ${faltantes.join('\n• ')}`,
      };
    }

    // Crear el cliente solo después de validar por completo la elaboración.
    if (purpose === 'customer_order' && !matchingCustomer) {
      const newCustomer: Cliente = {
        id: orderCustomerId!, nombre: customerNameSnapshot, telefono: '', referencia: 'Cliente registrado desde encargo',
        totalComprado: 0, totalDeuda: 0, createdAt: new Date().toISOString(),
      };
      setClientes((previous) => [newCustomer, ...previous]);
    }

    // Deducir el consumo real aunque el saldo teórico quede negativo.
    // Agrupar por insumo evita descontar solo la primera línea si una receta
    // referencia el mismo artículo más de una vez.
    const consumoPorInsumo = new Map<string, number>();
    for (const material of materialesGastados) {
      const cantidad = material.cantidadDeducidaInsumo ?? material.cantidadGastada;
      consumoPorInsumo.set(
        material.insumoId,
        (consumoPorInsumo.get(material.insumoId) ?? 0) + cantidad
      );
    }

    setInsumos((prevInsumos) =>
      prevInsumos.map((ins) => {
        const deduccion = consumoPorInsumo.get(ins.id);
        if (deduccion === undefined) return ins;

        const newGastada = ins.gastada + deduccion;
        const newRestante = ins.restante - deduccion;
        const newStatus = calculateInsumoStatus(newRestante, ins.cantidad);
        return {
          ...ins,
          gastada: newGastada,
          restante: newRestante,
          status: newStatus,
        };
      })
    );

    // Calcular finanzas
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
    const meses = [
      'Enero',
      'Febrero',
      'Marzo',
      'Abril',
      'Mayo',
      'Junio',
      'Julio',
      'Agosto',
      'Septiembre',
      'Octubre',
      'Noviembre',
      'Diciembre',
    ];
    const mesCarpeta = meses[now.getMonth()];

    const precioVentaUsd = receta.precioSugeridoVentaUsd ?? convertCurrency(receta.precioSugeridoVenta, config.monedaPrincipal, '$');
    const precioVenta = config.monedaPrincipal === '$' ? precioVentaUsd : precioVentaUsd * config.tasaCambioBsUSD;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${crypto.randomUUID()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: purpose === 'customer_order' ? 0 : unidadesReales,
      unidadesReservadas: purpose === 'customer_order' ? unidadesReales : 0,
      precioVenta,
      precioVentaUsd,
      costoTotalMateriales,
      costoTotalMaterialesUsd: convertCurrency(costoTotalMateriales, config.monedaPrincipal, '$'),
      costoUnitario,
      gananciaEstimada,
      status: purpose === 'customer_order' ? 'Reservadas' : 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    const unitCostUsd = convertCurrency(costoUnitario, config.monedaPrincipal, '$');
    const records: ProductionRecord[] = Array.from({ length: unidadesReales }, () => ({
      id: `product-${crypto.randomUUID()}`,
      batchId: newLote.id,
      recipeId: receta.id,
      productName: receta.nombre,
      quantity: 1,
      purpose,
      customerId: purpose === 'customer_order' ? orderCustomerId : null,
      customerNameSnapshot: purpose === 'customer_order' ? customerNameSnapshot : null,
      deliveryDate: purpose === 'customer_order' ? deliveryDate : null,
      ingredientsSnapshot: materialesGastados.map((material) => {
        const consumedQuantity = material.cantidadDeducidaInsumo ?? material.cantidadGastada;
        const unitCostMain = consumedQuantity > 0 ? material.costo / consumedQuantity : 0;
        const totalCostMain = material.costo / unidadesReales;
        return {
          articleId: material.insumoId,
          articleName: material.nombre,
          quantity: consumedQuantity / unidadesReales,
          unit: material.unidadInsumo ?? material.unidad,
          unitCostUsd: convertCurrency(unitCostMain, config.monedaPrincipal, '$'),
          totalCostUsd: convertCurrency(totalCostMain, config.monedaPrincipal, '$'),
        };
      }),
      totalCostUsd: unitCostUsd,
      salePriceUsd: newLote.precioVentaUsd ?? 0,
      status: purpose === 'customer_order' ? 'reserved' : 'available',
      createdAt: now.toISOString(),
    }));

    setLotes((prev) => [newLote, ...prev]);
    setProductionRecords((prev) => [...records, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab(purpose === 'customer_order' ? 'productos' : 'ventas');

    return { success: true, lote: newLote, records };
  };

  const markProductionRecordWasted = (id: string, reason: string): { success: boolean; error?: string } => {
    const record = productionRecords.find((item) => item.id === id);
    if (!record) return { success: false, error: 'La unidad producida ya no existe.' };
    if (record.status === 'sold' || record.status === 'wasted') return { success: false, error: 'Esta unidad ya fue vendida o marcada como merma.' };
    if (!reason.trim()) return { success: false, error: 'Indica el motivo de la merma.' };
    setProductionRecords((previous) => previous.map((item) => item.id === id
      ? { ...item, status: 'wasted', wasteReason: reason.trim(), updatedAt: new Date().toISOString() }
      : item
    ));
    setLotes((previous) => previous.map((lote) => {
      if (lote.id !== record.batchId) return lote;
      const unidadesRestantes = record.status === 'available' ? Math.max(0, lote.unidadesRestantes - 1) : lote.unidadesRestantes;
      const unidadesReservadas = record.status === 'reserved' ? Math.max(0, (lote.unidadesReservadas ?? 0) - 1) : (lote.unidadesReservadas ?? 0);
      const batchRecords = productionRecords.filter((item) => item.batchId === lote.id);
      const allUnitsWasted = batchRecords.length > 0 && batchRecords.every((item) => item.status === 'wasted' || item.id === id);
      const status = unidadesRestantes > 0 ? 'En Venta' : unidadesReservadas > 0 ? 'Reservadas' : lote.unidadesVendidas > 0 ? 'Vendidas' : allUnitsWasted ? 'Merma' : 'En proceso';
      return { ...lote, unidadesRestantes, unidadesReservadas, status };
    }));
    return { success: true };
  };

  const releaseProductionRecord = (id: string): { success: boolean; error?: string } => {
    const record = productionRecords.find((item) => item.id === id);
    if (!record) return { success: false, error: 'La unidad producida ya no existe.' };
    if (record.status !== 'reserved') return { success: false, error: 'Solo puedes liberar unidades reservadas para encargos.' };
    setProductionRecords((previous) => previous.map((item) => item.id === id
      ? { ...item, status: 'available', updatedAt: new Date().toISOString() }
      : item
    ));
    setLotes((previous) => previous.map((lote) => lote.id === record.batchId ? {
      ...lote,
      unidadesRestantes: lote.unidadesRestantes + 1,
      unidadesReservadas: Math.max(0, (lote.unidadesReservadas ?? 0) - 1),
      status: 'En Venta',
    } : lote));
    return { success: true };
  };

  const addExpense = (input: Omit<ExpenseRecord, 'id' | 'createdAt' | 'updatedAt' | 'batchNameSnapshot' | 'amountUsd' | 'amountBs' | 'exchangeRate'>): { success: boolean; error?: string } => {
    const batch = lotes.find((item) => item.id === input.batchId);
    if (!batch) return { success: false, error: 'Selecciona un lote de producción válido para asignar este gasto.' };
    if (!input.description.trim()) return { success: false, error: 'Describe el gasto.' };
    if (!Number.isFinite(input.amountOriginal) || input.amountOriginal <= 0) return { success: false, error: 'El importe debe ser mayor que cero.' };
    const exchangeRate = config.tasaCambioBsUSD > 0 ? config.tasaCambioBsUSD : 0;
    if (exchangeRate <= 0) return { success: false, error: 'Configura una tasa de cambio válida antes de registrar el gasto.' };
    const occurredDate = /^\d{4}-\d{2}-\d{2}$/.test(input.occurredAt) ? new Date(`${input.occurredAt}T12:00:00`) : new Date(input.occurredAt);
    if (Number.isNaN(occurredDate.getTime())) return { success: false, error: 'La fecha del gasto no es válida.' };
    const amountUsd = input.currency === 'USD' ? input.amountOriginal : input.amountOriginal / exchangeRate;
    const amountBs = input.currency === 'VES' ? input.amountOriginal : input.amountOriginal * exchangeRate;
    const record: ExpenseRecord = {
      ...input,
      id: `expense-${crypto.randomUUID()}`,
      batchNameSnapshot: batch.nombre,
      exchangeRate,
      amountUsd,
      amountBs,
      occurredAt: occurredDate.toISOString(),
      createdAt: new Date().toISOString(),
    };
    setExpenses((previous) => [record, ...previous]);
    return { success: true };
  };

  const deleteExpense = (id: string): { success: boolean; error?: string } => {
    if (!expenses.some((item) => item.id === id)) return { success: false, error: 'El gasto ya no existe.' };
    setExpenses((previous) => previous.filter((item) => item.id !== id));
    return { success: true };
  };

  const addEquipment = (input: Omit<EquipmentRecord, 'id' | 'createdAt' | 'updatedAt'>): { success: boolean; error?: string } => {
    if (!input.name.trim()) return { success: false, error: 'Indica el nombre del utensilio o equipo.' };
    if (!Number.isInteger(input.quantity) || input.quantity <= 0) return { success: false, error: 'La cantidad debe ser un número entero mayor que cero.' };
    const record: EquipmentRecord = {
      ...input,
      name: input.name.trim(),
      id: `equipment-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
    };
    setEquipment((previous) => [record, ...previous]);
    return { success: true };
  };

  const updateEquipment = (record: EquipmentRecord): { success: boolean; error?: string } => {
    if (!equipment.some((item) => item.id === record.id)) return { success: false, error: 'El equipo ya no existe.' };
    if (!record.name.trim() || !Number.isInteger(record.quantity) || record.quantity <= 0) return { success: false, error: 'Revisa el nombre y la cantidad del equipo.' };
    setEquipment((previous) => previous.map((item) => item.id === record.id ? { ...record, name: record.name.trim(), updatedAt: new Date().toISOString() } : item));
    return { success: true };
  };

  const deleteEquipment = (id: string): { success: boolean; error?: string } => {
    if (!equipment.some((item) => item.id === id)) return { success: false, error: 'El equipo ya no existe.' };
    setEquipment((previous) => previous.filter((item) => item.id !== id));
    return { success: true };
  };

  const addProductionPlan = (input: { recipeId: string; plannedUnits: number; plannedFor: string; customerId?: string | null; customerName?: string | null; notes?: string }): { success: boolean; error?: string } => {
    const recipe = recetas.find((item) => item.id === input.recipeId);
    if (!recipe) return { success: false, error: 'Selecciona una receta válida para planificar.' };
    if (!Number.isInteger(input.plannedUnits) || input.plannedUnits <= 0) return { success: false, error: 'La cantidad planificada debe ser un número entero mayor que cero.' };
    const plannedDate = /^\d{4}-\d{2}-\d{2}$/.test(input.plannedFor) ? new Date(`${input.plannedFor}T12:00:00`) : new Date(input.plannedFor);
    if (Number.isNaN(plannedDate.getTime())) return { success: false, error: 'La fecha planificada no es válida.' };
    const customer = input.customerId ? clientes.find((item) => item.id === input.customerId) : null;
    if (input.customerId && !customer) return { success: false, error: 'El cliente seleccionado ya no existe.' };
    const record: ProductionPlan = {
      id: `plan-${crypto.randomUUID()}`,
      recipeId: recipe.id,
      recipeNameSnapshot: recipe.nombre,
      plannedUnits: input.plannedUnits,
      plannedFor: plannedDate.toISOString(),
      customerId: customer?.id ?? null,
      customerNameSnapshot: (input.customerName || customer?.nombre || '').trim() || null,
      notes: input.notes?.trim() || '',
      status: 'planned',
      createdAt: new Date().toISOString(),
    };
    // La planificación no descuenta inventario ni crea lotes o ventas.
    setProductionPlans((previous) => [record, ...previous]);
    return { success: true };
  };

  const cancelProductionPlan = (id: string): { success: boolean; error?: string } => {
    const plan = productionPlans.find((item) => item.id === id);
    if (!plan) return { success: false, error: 'La planificación ya no existe.' };
    if (plan.status !== 'planned') return { success: false, error: 'Esta planificación ya fue cancelada.' };
    setProductionPlans((previous) => previous.map((item) => item.id === id ? { ...item, status: 'cancelled', updatedAt: new Date().toISOString() } : item));
    return { success: true };
  };

  const deleteProductionPlan = (id: string): { success: boolean; error?: string } => {
    if (!productionPlans.some((item) => item.id === id)) return { success: false, error: 'La planificación ya no existe.' };
    setProductionPlans((previous) => previous.filter((item) => item.id !== id));
    return { success: true };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string): { success: boolean; error?: string } => {
    if (!lotes.some((lote) => lote.id === id)) return { success: false, error: 'El lote ya no existe.' };
    if (productionRecords.some((record) => record.batchId === id)) return { success: false, error: 'No se puede eliminar un lote que conserva unidades individuales. Registra las ventas o mermas para conservar su trazabilidad.' };
    if (expenses.some((expense) => expense.batchId === id)) return { success: false, error: 'No se puede eliminar un lote que tiene gastos asignados; conserva la trazabilidad de sus costos.' };
    if (ventas.some((sale) => sale.loteId === id)) return { success: false, error: 'No se puede eliminar un lote con ventas registradas; conserva el historial y corrige la venta si es necesario.' };
    setLotes((prev) => prev.filter((l) => l.id !== id));
    if (selectedLoteId === id) setSelectedLoteId(null);
    return { success: true };
  };

  // Operaciones Clientes
  const addCliente = (
    data: Omit<Cliente, 'id' | 'totalComprado' | 'totalDeuda' | 'createdAt'>
  ): Cliente => {
    const newCliente: Cliente = {
      ...data,
      id: `cli-${Date.now()}`,
      totalComprado: 0,
      totalDeuda: 0,
      createdAt: new Date().toISOString(),
    };
    setClientes((prev) => [...prev, newCliente]);
    return newCliente;
  };

  const updateCliente = (updated: Cliente) => {
    setClientes((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const deleteCliente = (id: string) => {
    setClientes((prev) => prev.filter((c) => c.id !== id));
  };

  // Operaciones Ventas
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>): { success: boolean; error?: string } => {
    if (!Number.isInteger(newVentaData.cantidadComprada) || newVentaData.cantidadComprada <= 0) return { success: false, error: 'La cantidad vendida debe ser un número entero mayor que cero.' };
    if (!Number.isInteger(newVentaData.unidadesPagadas) || newVentaData.unidadesPagadas < 0 || newVentaData.unidadesPagadas > newVentaData.cantidadComprada) return { success: false, error: 'La cantidad pagada debe corresponder a unidades completas de la venta.' };
    const batchHasUnitRecords = productionRecords.some((record) => record.batchId === newVentaData.loteId);
    const availableUnitRecords = productionRecords
      .filter((record) => record.batchId === newVentaData.loteId && record.status === 'available')
      .sort((a, b) => new Date(a.createdAt || '').getTime() - new Date(b.createdAt || '').getTime());
    let selectedUnitIds: string[] = [];
    if (batchHasUnitRecords) {
      const requestedIds = newVentaData.productUnitIds;
      const selectedRecords = requestedIds
        ? requestedIds.map((id) => availableUnitRecords.find((record) => record.id === id)).filter((record): record is ProductionRecord => Boolean(record))
        : availableUnitRecords.slice(0, newVentaData.cantidadComprada);
      if (selectedRecords.length !== newVentaData.cantidadComprada || (requestedIds && (requestedIds.length !== newVentaData.cantidadComprada || new Set(requestedIds).size !== requestedIds.length))) {
        return { success: false, error: 'No hay suficientes unidades individuales disponibles para completar esta venta.' };
      }
      const assignedToAnotherCustomer = selectedRecords.find((record) => record.purpose === 'customer_order' && (
        record.customerId ? record.customerId !== newVentaData.clienteId :
          (record.customerNameSnapshot || '').trim().toLocaleLowerCase() !== newVentaData.clienteNombre.trim().toLocaleLowerCase()
      ));
      if (assignedToAnotherCustomer) return { success: false, error: `La unidad ${assignedToAnotherCustomer.id.slice(-8)} está asignada al encargo de ${assignedToAnotherCustomer.customerNameSnapshot}.` };
      selectedUnitIds = selectedRecords.map((record) => record.id);
      const paidIds = newVentaData.paidProductUnitIds ?? [];
      if (paidIds.length !== newVentaData.unidadesPagadas || new Set(paidIds).size !== paidIds.length || paidIds.some((id) => !selectedUnitIds.includes(id))) {
        return { success: false, error: 'Selecciona exactamente qué unidades de esta venta quedan pagadas.' };
      }
    }
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const exchangeRateAtPayment = config.tasaCambioBsUSD;
    if (newVentaData.unidadesPagadas > 0 && newVentaData.metodoPago === 'Ninguno') return { success: false, error: 'Selecciona un método de pago si vas a registrar unidades pagadas.' };
    if (newVentaData.unidadesPagadas > 0 && (!Number.isFinite(exchangeRateAtPayment) || exchangeRateAtPayment <= 0)) {
      return { success: false, error: 'Configura una tasa de cambio válida para registrar el cobro.' };
    }
    const saleBatch = lotes.find((batch) => batch.id === newVentaData.loteId);
    if (!saleBatch?.precioVentaUsd && config.monedaPrincipal !== '$' && (!Number.isFinite(exchangeRateAtPayment) || exchangeRateAtPayment <= 0)) {
      return { success: false, error: 'Configura una tasa de cambio válida para convertir el precio histórico a USD.' };
    }
    const priceUsd = saleBatch?.precioVentaUsd ?? (config.monedaPrincipal === '$' ? newVentaData.precioUnitario : newVentaData.precioUnitario / Math.max(exchangeRateAtPayment, 0.000001));
    const totalUsd = priceUsd * newVentaData.cantidadComprada;
    const paymentCurrency = newVentaData.paymentCurrency ?? (config.monedaPrincipal === '$' ? 'USD' : 'VES');
    const newVenta: Venta = {
      ...newVentaData,
      precioUnitarioUsd: priceUsd,
      montoTotalUsd: totalUsd,
      montoPagadoUsd: priceUsd * newVentaData.unidadesPagadas,
      montoPendienteUsd: priceUsd * (newVentaData.cantidadComprada - newVentaData.unidadesPagadas),
      paymentCurrency,
      productUnitIds: selectedUnitIds,
      paidProductUnitIds: newVentaData.paidProductUnitIds ?? [],
      id: `ven-${crypto.randomUUID()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);
    if (newVentaData.unidadesPagadas > 0) {
      const amountUsd = priceUsd * newVentaData.unidadesPagadas;
      const paymentRecord: PaymentRecord = {
        id: `payment-${crypto.randomUUID()}`,
        saleId: newVenta.id,
        customerId: newVenta.clienteId,
        customerNameSnapshot: newVenta.clienteNombre,
        productUnitIds: newVenta.paidProductUnitIds ?? [],
        unitCount: newVentaData.unidadesPagadas,
        currency: paymentCurrency,
        amountOriginal: paymentCurrency === 'USD' ? amountUsd : amountUsd * exchangeRateAtPayment,
        exchangeRate: exchangeRateAtPayment,
        amountUsd,
        amountBs: amountUsd * exchangeRateAtPayment,
        method: newVentaData.metodoPago || 'Efectivo',
        reference: newVentaData.referenciaPago || '',
        paidAt: now.toISOString(),
        createdAt: now.toISOString(),
      };
      setPayments((previous) => [paymentRecord, ...previous]);
    }
    if (selectedUnitIds.length > 0) {
      setProductionRecords((previous) => previous.map((record) => selectedUnitIds.includes(record.id)
        ? { ...record, status: 'sold', updatedAt: now.toISOString() }
        : record
      ));
    }

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesRestantes - newVentaData.cantidadComprada);
        const newStatus = newRestantes > 0 ? 'En Venta' : (lote.unidadesReservadas ?? 0) > 0 ? 'Reservadas' : 'Vendidas';
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newStatus,
        };
      })
    );

    // Actualizar totales y deuda del cliente
    setClientes((prevClientes) =>
      prevClientes.map((cli) => {
        if (cli.id !== newVentaData.clienteId) return cli;
        const newComprado = cli.totalComprado + newVentaData.montoTotal;
        const newDeuda = cli.totalDeuda + newVentaData.montoPendiente;
        return {
          ...cli,
          totalComprado: newComprado,
          totalDeuda: Math.max(0, newDeuda),
          totalCompradoUsd: (cli.totalCompradoUsd ?? (config.monedaPrincipal === '$' ? cli.totalComprado : cli.totalComprado / Math.max(config.tasaCambioBsUSD, 0.000001))) + totalUsd,
          totalDeudaUsd: Math.max(0, (cli.totalDeudaUsd ?? (config.monedaPrincipal === '$' ? cli.totalDeuda : cli.totalDeuda / Math.max(config.tasaCambioBsUSD, 0.000001))) + (newVenta.montoPendienteUsd ?? 0)),
        };
      })
    );
    return { success: true };
  };

  const updateVentaStatus = (ventaId: string, newStatus: VentaStatus, pagadasCount?: number) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        let unidadesPagadas = pagadasCount !== undefined ? pagadasCount : v.unidadesPagadas;

        if (newStatus === 'Pagado') {
          unidadesPagadas = totalUnidades;
        } else if (newStatus === 'No Pagado' || newStatus === 'Sin pagar') {
          unidadesPagadas = 0;
        }

        const unidadesSinPagar = Math.max(0, totalUnidades - unidadesPagadas);
        const montoPagado = unidadesPagadas * v.precioUnitario;
        const montoPendiente = unidadesSinPagar * v.precioUnitario;
        const productUnitIds = v.productUnitIds ?? [];
        const paidProductUnitIds = productUnitIds.length > 0
          ? newStatus === 'Pagado' ? productUnitIds
            : newStatus === 'No Pagado' || newStatus === 'Sin pagar' ? []
            : productUnitIds.slice(0, unidadesPagadas)
          : (v.paidProductUnitIds ?? []);

        // Actualizar deuda en el cliente
        const diferenciaDeuda = montoPendiente - v.montoPendiente;
        setClientes((prevCli) =>
          prevCli.map((c) =>
            c.id === v.clienteId
              ? {
                  ...c,
                  totalDeuda: Math.max(0, c.totalDeuda + diferenciaDeuda),
                }
              : c
          )
        );

        return {
          ...v,
          status: newStatus,
          unidadesPagadas,
          paidProductUnitIds,
          unidadesSinPagar,
          montoPagado,
          montoPendiente,
        };
      })
    );
  };

  const editVentaPayment = (
    ventaId: string,
    updates: {
      unidadesPagadas: number;
      paidProductUnitIds?: string[];
      paymentCurrency?: 'USD' | 'VES';
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ): { success: boolean; error?: string } => {
    const targetSale = ventas.find((sale) => sale.id === ventaId);
    if (!targetSale) return { success: false, error: 'La venta no existe.' };
    if (!Number.isInteger(updates.unidadesPagadas) || updates.unidadesPagadas < targetSale.unidadesPagadas || updates.unidadesPagadas > targetSale.cantidadComprada) return { success: false, error: 'El pago debe corresponder a unidades completas pendientes y no puede reducir cobros anteriores.' };
    const productUnitIds = targetSale.productUnitIds ?? [];
    const previouslyPaidIds = targetSale.paidProductUnitIds ?? [];
    const paidIds = updates.paidProductUnitIds ?? previouslyPaidIds;
    if (productUnitIds.length > 0 && (paidIds.length !== updates.unidadesPagadas || new Set(paidIds).size !== paidIds.length || paidIds.some((id) => !productUnitIds.includes(id)))) {
      return { success: false, error: 'Selecciona las unidades completas que quedan pagadas.' };
    }
    if (productUnitIds.length > 0 && previouslyPaidIds.some((id) => !paidIds.includes(id))) {
      return { success: false, error: 'No se pueden retirar unidades de un pago ya registrado. Registra un ajuste por separado si hubo un error.' };
    }
    if (productUnitIds.length === 0 && updates.unidadesPagadas < targetSale.unidadesPagadas) {
      return { success: false, error: 'No se puede reducir el total de unidades ya cobradas.' };
    }
    const newPaidIds = productUnitIds.length > 0 ? paidIds.filter((id) => !previouslyPaidIds.includes(id)) : [];
    const newlyPaidCount = productUnitIds.length > 0 ? newPaidIds.length : Math.max(0, updates.unidadesPagadas - targetSale.unidadesPagadas);
    const paymentRate = config.tasaCambioBsUSD;
    const effectivePaymentMethod = updates.metodoPago ?? targetSale.metodoPago;
    if (newlyPaidCount > 0 && effectivePaymentMethod === 'Ninguno') return { success: false, error: 'Selecciona un método de pago para registrar el cobro.' };
    if (newlyPaidCount > 0 && (!Number.isFinite(paymentRate) || paymentRate <= 0)) return { success: false, error: 'Configura una tasa de cambio válida para registrar el cobro.' };
    const unitPriceUsd = targetSale.precioUnitarioUsd ?? (config.monedaPrincipal === '$' ? targetSale.precioUnitario : targetSale.precioUnitario / Math.max(paymentRate, 0.000001));
    const paymentCurrency = updates.paymentCurrency ?? (config.monedaPrincipal === '$' ? 'USD' : 'VES');
    if (newlyPaidCount > 0) {
      const amountUsd = unitPriceUsd * newlyPaidCount;
      const paymentRecord: PaymentRecord = {
        id: `payment-${crypto.randomUUID()}`,
        saleId: targetSale.id,
        customerId: targetSale.clienteId,
        customerNameSnapshot: targetSale.clienteNombre,
        productUnitIds: newPaidIds,
        unitCount: newlyPaidCount,
        currency: paymentCurrency,
        amountOriginal: paymentCurrency === 'USD' ? amountUsd : amountUsd * paymentRate,
        exchangeRate: paymentRate,
        amountUsd,
        amountBs: amountUsd * paymentRate,
        method: effectivePaymentMethod,
        reference: updates.referenciaPago ?? targetSale.referenciaPago ?? '',
        paidAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      setPayments((previous) => [paymentRecord, ...previous]);
    }
    const totalUnidades = targetSale.cantidadComprada;
    const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
    const validSinPagar = Math.max(0, totalUnidades - validPagadas);
    const newMontoPagado = validPagadas * targetSale.precioUnitario;
    const newMontoPendiente = validSinPagar * targetSale.precioUnitario;
    const newMontoPagadoUsd = validPagadas * unitPriceUsd;
    const newMontoPendienteUsd = validSinPagar * unitPriceUsd;
    const newStatus: VentaStatus = validSinPagar === totalUnidades ? 'Sin pagar' : validSinPagar > 0 ? 'Debe' : 'Pagado';
    const diferenciaDeuda = newMontoPendiente - targetSale.montoPendiente;
    const oldPendingUsd = targetSale.montoPendienteUsd ?? Math.max(0, (targetSale.montoTotalUsd ?? unitPriceUsd * totalUnidades) - (targetSale.montoPagadoUsd ?? unitPriceUsd * targetSale.unidadesPagadas));
    const diferenciaDeudaUsd = newMontoPendienteUsd - oldPendingUsd;

    setClientes((previous) => previous.map((customer) => customer.id === targetSale.clienteId
      ? {
          ...customer,
          totalDeuda: Math.max(0, customer.totalDeuda + diferenciaDeuda),
          totalDeudaUsd: Math.max(0, (customer.totalDeudaUsd ?? (config.monedaPrincipal === '$' ? customer.totalDeuda : customer.totalDeuda / Math.max(config.tasaCambioBsUSD, 0.000001))) + diferenciaDeudaUsd),
        }
      : customer
    ));

    setVentas((previous) => previous.map((sale) => sale.id === ventaId ? {
      ...sale,
      unidadesPagadas: validPagadas,
      paidProductUnitIds: productUnitIds.length > 0 ? paidIds : (sale.paidProductUnitIds ?? []),
      paymentCurrency: newlyPaidCount > 0 ? paymentCurrency : sale.paymentCurrency,
      unidadesSinPagar: validSinPagar,
      montoPagado: newMontoPagado,
      montoPendiente: newMontoPendiente,
      montoPagadoUsd: newMontoPagadoUsd,
      montoPendienteUsd: newMontoPendienteUsd,
      status: newStatus,
      metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : sale.metodoPago,
      referenciaPago: updates.referenciaPago !== undefined ? updates.referenciaPago : sale.referenciaPago,
      nota: updates.nota !== undefined ? updates.nota : sale.nota,
    } : sale));
    return { success: true };
  };

  const deleteVenta = (id: string): { success: boolean; error?: string } => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return { success: false, error: 'La venta ya no existe.' };
    if (payments.some((payment) => payment.saleId === id) || ventaToDelete.unidadesPagadas > 0) {
      return { success: false, error: 'No se puede eliminar una venta con cobros registrados. Conserva el historial de pagos y registra una corrección por separado.' };
    }

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = Math.min(lote.unidadesProducidas - newVendidas - (lote.unidadesReservadas ?? 0), lote.unidadesRestantes + ventaToDelete.cantidadComprada);
        const status = newRestantes > 0 ? 'En Venta' : (lote.unidadesReservadas ?? 0) > 0 ? 'Reservadas' : newVendidas > 0 ? 'Vendidas' : 'En proceso';
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: Math.max(0, newRestantes),
          status,
        };
      })
    );

    // Restaurar las unidades individuales vinculadas a esta venta.
    const soldUnitIds = ventaToDelete.productUnitIds ?? [];
    if (soldUnitIds.length > 0) {
      setProductionRecords((previous) => previous.map((record) => soldUnitIds.includes(record.id)
        ? { ...record, status: 'available', updatedAt: new Date().toISOString() }
        : record
      ));
    }

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
              totalCompradoUsd: Math.max(0, (c.totalCompradoUsd ?? (config.monedaPrincipal === '$' ? c.totalComprado : c.totalComprado / Math.max(config.tasaCambioBsUSD, 0.000001))) - (ventaToDelete.montoTotalUsd ?? (config.monedaPrincipal === '$' ? ventaToDelete.montoTotal : ventaToDelete.montoTotal / Math.max(config.tasaCambioBsUSD, 0.000001)))),
              totalDeudaUsd: Math.max(0, (c.totalDeudaUsd ?? (config.monedaPrincipal === '$' ? c.totalDeuda : c.totalDeuda / Math.max(config.tasaCambioBsUSD, 0.000001))) - (ventaToDelete.montoPendienteUsd ?? (config.monedaPrincipal === '$' ? ventaToDelete.montoPendiente : ventaToDelete.montoPendiente / Math.max(config.tasaCambioBsUSD, 0.000001)))),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
    return { success: true };
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  // Reinicio de datos operativos: conserva exclusivamente el PIN administrador.
  // El resto de la configuración queda vacío para que el usuario la complete.
  const resetToDefaults = () => {
    setConfig({
      nombreNegocio: '',
      nombreUsuario: '',
      emailAdmin: '',
      monedaPrincipal: '

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      productionRecords,
      expenses,
      payments,
      equipment,
      productionPlans,
      ventas,
      clientes,
      purchases,
      suppliers,
      inventoryMovements,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      const isRecordArray = (value: unknown): boolean =>
        Array.isArray(value) && value.every((record) =>
          record !== null && typeof record === 'object' && !Array.isArray(record) &&
          typeof (record as { id?: unknown }).id === 'string' && Boolean((record as { id: string }).id.trim())
        );
      const requiredCollections = ['insumos', 'recetas', 'lotes'];
      const optionalCollections = [
        'productionRecords', 'expenses', 'payments', 'equipment', 'productionPlans',
        'ventas', 'clientes', 'purchases', 'suppliers', 'inventoryMovements',
      ];
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
      if (!requiredCollections.every((key) => isRecordArray(parsed[key]))) return false;
      if (!optionalCollections.every((key) => parsed[key] === undefined || isRecordArray(parsed[key]))) return false;
      if (parsed.config !== undefined && (!parsed.config || typeof parsed.config !== 'object' || Array.isArray(parsed.config))) return false;

      if (parsed.config) setConfig(parsed.config);
      setInsumos(parsed.insumos);
      setRecetas(parsed.recetas);
      setLotes(parsed.lotes);
      setProductionRecords(parsed.productionRecords ?? []);
      setExpenses(parsed.expenses ?? []);
      setPayments(parsed.payments ?? []);
      setEquipment(parsed.equipment ?? []);
      setProductionPlans(parsed.productionPlans ?? []);
      setVentas(parsed.ventas ?? []);
      setClientes(parsed.clientes ?? []);
      setPurchases(parsed.purchases ?? []);
      setSuppliers(parsed.suppliers ?? []);
      setInventoryMovements(parsed.inventoryMovements ?? []);
      return true;
    } catch {
      return false;
    }
  };

  if (storageError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBF9F6] p-6 text-[#2C1810]">
        <div className="max-w-xl rounded-2xl border border-red-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-semibold">No se pudo abrir Cookie de forma segura</h1>
          <p className="mt-3 whitespace-pre-wrap text-sm text-gray-700">{storageError}</p>
          <p className="mt-3 text-sm text-gray-600">
            Los datos anteriores de localStorage no se han eliminado. Corrige el problema y vuelve a cargar la aplicación.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 rounded-lg bg-[#3E2010] px-4 py-2 text-sm font-semibold text-white"
          >
            Volver a intentar
          </button>
        </div>
      </div>
    );
  }

  if (!storageReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FBF9F6] text-[#5C3D2E]">
        <div className="text-center">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-[#E8DFD3] border-t-[#3E2010]" />
          <p className="mt-4 text-sm font-medium">Preparando almacenamiento seguro…</p>
        </div>
      </div>
    );
  }

  return (
    <AppContext.Provider
      value={{
        config,
        insumos,
        recetas,
        lotes,
        productionRecords,
        expenses,
        payments,
        equipment,
        productionPlans,
        ventas,
        clientes,
        purchases,
        suppliers,
        addSupplier,
        addPurchase,
        inventoryMovements,
        adjustPhysicalStock,
        isAdminUnlocked,
        selectedLoteId,
        activeNavTab,
        isDarkMode,
        setActiveNavTab,
        setSelectedLoteId,
        toggleDarkMode,
        formatMoney,
        convertCurrency,
        verifyAdminPin,
        lockAdmin,
        unlockAdmin,
        executeWithAdminAuth,
        addInsumo,
        updateInsumo,
        deleteInsumo,
        restockInsumo,
        addReceta,
        updateReceta,
        deleteReceta,
        elaborarReceta,
        markProductionRecordWasted,
        releaseProductionRecord,
        addExpense,
        deleteExpense,
        addEquipment,
        updateEquipment,
        deleteEquipment,
        addProductionPlan,
        cancelProductionPlan,
        deleteProductionPlan,
        updateLote,
        deleteLote,
        addVenta,
        updateVentaStatus,
        editVentaPayment,
        deleteVenta,
        addCliente,
        updateCliente,
        deleteCliente,
        updateConfig,
        resetToDefaults,
        exportDatabaseJson,
        importDatabaseJson,
        adminAuthModalOpen,
        adminAuthDescription,
        closeAdminAuthModal,
        recoveryEmailNotification,
        sendRecoveryEmail,
        dismissRecoveryNotification,
        assignedRecoveryPin,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp debe ser usado dentro de un AppProvider');
  }
  return context;
};

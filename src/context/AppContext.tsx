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
import type { PurchaseRecord } from '../db/schema';
import {
  initialConfig,
  initialInsumos,
  initialRecetas,
  initialClientes,
  initialLotes,
  initialVentas,
} from '../data/initialData';
import { convertUnit } from '../utils/units';
import { COOKIE_STORES } from '../db/schema';
import { getAllRecords, persistApplicationSnapshot } from '../db/database';
import { migrateLegacyLocalStorage } from '../db/migrateLegacyLocalStorage';

interface AppContextType {
  // Estado
  config: ConfiguracionApp;
  insumos: Insumo[];
  recetas: Receta[];
  lotes: LoteProducto[];
  ventas: Venta[];
  clientes: Cliente[];
  purchases: PurchaseRecord[];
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
  deleteInsumo: (id: string) => void;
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
    multiplicador: number
  ) => { success: boolean; error?: string; lote?: LoteProducto };

  // Operaciones Lotes
  updateLote: (lote: LoteProducto) => void;
  deleteLote: (id: string) => void;

  // Operaciones Ventas
  addVenta: (venta: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => void;
  updateVentaStatus: (ventaId: string, newStatus: VentaStatus, pagadasCount?: number) => void;
  editVentaPayment: (
    ventaId: string,
    updates: {
      unidadesPagadas: number;
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => void;
  deleteVenta: (id: string) => void;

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
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [storageReady, setStorageReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  // Configuración
  const [config, setConfig] = useState<ConfiguracionApp>(() => readStoredValue(STORAGE_KEYS.CONFIG, initialConfig));

  // Insumos
  const [insumos, setInsumos] = useState<Insumo[]>(() => readStoredValue(STORAGE_KEYS.INSUMOS, initialInsumos));

  // Recetas
  const [recetas, setRecetas] = useState<Receta[]>(() => readStoredValue(STORAGE_KEYS.RECETAS, initialRecetas));

  // Lotes en Venta
  const [lotes, setLotes] = useState<LoteProducto[]>(() => readStoredValue(STORAGE_KEYS.LOTES, initialLotes));

  // Ventas
  const [ventas, setVentas] = useState<Venta[]>(() => readStoredValue(STORAGE_KEYS.VENTAS, initialVentas));

  // Clientes
  const [clientes, setClientes] = useState<Cliente[]>(() => readStoredValue(STORAGE_KEYS.CLIENTES, initialClientes));
  const [purchases, setPurchases] = useState<PurchaseRecord[]>(() => readStoredValue('dg_purchases_v1', []));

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

        const [savedConfig, savedInsumos, savedRecetas, savedLotes, savedVentas, savedClientes, savedPurchases] =
          await Promise.all([
            getAllRecords<ConfiguracionApp & { id: string }>(COOKIE_STORES.config),
            getAllRecords<Insumo>(COOKIE_STORES.articles),
            getAllRecords<Receta>(COOKIE_STORES.recipes),
            getAllRecords<LoteProducto>(COOKIE_STORES.productionBatches),
            getAllRecords<Venta>(COOKIE_STORES.sales),
            getAllRecords<Cliente>(COOKIE_STORES.customers),
            getAllRecords<PurchaseRecord>(COOKIE_STORES.purchases),
          ]);

        if (cancelled) return;

        const hasStoredData =
          savedConfig.length > 0 ||
          savedInsumos.length > 0 ||
          savedRecetas.length > 0 ||
          savedLotes.length > 0 ||
          savedVentas.length > 0 ||
          savedClientes.length > 0 ||
          savedPurchases.length > 0;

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
          setVentas(savedVentas);
          setClientes(savedClientes);
        }
        setPurchases(savedPurchases);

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
        sales: ventas,
        customers: clientes,
        purchases,
      });
    };

    void persist().catch((error: unknown) => {
      setStorageError(
        error instanceof Error ? `No se pudieron guardar los datos en IndexedDB: ${error.message}` : 'No se pudieron guardar los datos en IndexedDB.'
      );
    });
  }, [storageReady, storageError, config, insumos, recetas, lotes, ventas, clientes, purchases]);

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
    currency: PurchaseRecord['currency'] = config.monedaPrincipal === '
    const totalUsd = currency === 'USD' ? totalCost : totalCost / exchangeRate;
    const totalBs = currency === 'VES' ? totalCost : totalCost * exchangeRate;

    return {
      id: `purchase-${crypto.randomUUID()}`,
      supplierId: null,
      purchasedAt: new Date().toISOString(),
      currency,
      exchangeRate,
      totalUsd,
      totalBs,
      lines: [{
        articleId,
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
    const exchangeRate = config.tasaCambioBsUSD > 0 ? config.tasaCambioBsUSD : 1;
    const mainCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '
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
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumoData.precio, newInsumo.unidad, purchaseCurrency),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // No limitar el saldo a cero: la producción puede dejar inventario teórico negativo.
    const restante = updated.cantidad - updated.gastada;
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

  const deleteInsumo = (id: string) => {
    setInsumos((prev) => prev.filter((item) => item.id !== id));
  };

  const restockInsumo = (
    id: string,
    additionalAmount: number,
    additionalCost: number,
    purchaseCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad, purchaseCurrency);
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

  // Recetas CRUD
  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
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
    multiplicador: number
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad base del insumo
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

    const precioVenta = receta.precioSugeridoVenta;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${Date.now()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: unidadesReales,
      precioVenta,
      costoTotalMateriales,
      costoUnitario,
      gananciaEstimada,
      status: 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    setLotes((prev) => [newLote, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab('ventas');

    return { success: true, lote: newLote };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== id));
    setVentas((prev) => prev.filter((v) => v.loteId !== id));
    if (selectedLoteId === id) {
      setSelectedLoteId(null);
    }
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
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => {
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const newVenta: Venta = {
      ...newVentaData,
      id: `ven-${Date.now()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesProducidas - newVendidas);
        const newStatus = newRestantes === 0 ? 'Vendidas' : 'En Venta';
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
        };
      })
    );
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
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
        const validSinPagar = Math.max(0, totalUnidades - validPagadas);

        const newMontoPagado = validPagadas * v.precioUnitario;
        const newMontoPendiente = validSinPagar * v.precioUnitario;

        let newStatus: VentaStatus = 'Pagado';
        if (validSinPagar === totalUnidades) {
          newStatus = 'Sin pagar';
        } else if (validSinPagar > 0) {
          newStatus = 'Debe';
        }

        // Actualizar deuda del cliente en base a la diferencia
        const diferenciaDeuda = newMontoPendiente - v.montoPendiente;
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
          unidadesPagadas: validPagadas,
          unidadesSinPagar: validSinPagar,
          montoPagado: newMontoPagado,
          montoPendiente: newMontoPendiente,
          status: newStatus,
          metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : v.metodoPago,
          referenciaPago:
            updates.referenciaPago !== undefined ? updates.referenciaPago : v.referenciaPago,
          nota: updates.nota !== undefined ? updates.nota : v.nota,
        };
      })
    );
  };

  const deleteVenta = (id: string) => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return;

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = lote.unidadesProducidas - newVendidas;
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newRestantes > 0 ? 'En Venta' : 'Vendidas',
        };
      })
    );

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  const resetToDefaults = () => {
    setConfig(initialConfig);
    setInsumos(initialInsumos);
    setRecetas(initialRecetas);
    setLotes(initialLotes);
    setVentas(initialVentas);
    setClientes(initialClientes);
    setPurchases([]);
    setSelectedLoteId('lote-1');
  };

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      ventas,
      clientes,
      purchases,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.insumos && parsed.recetas && parsed.lotes) {
        if (parsed.config) setConfig(parsed.config);
        if (parsed.insumos) setInsumos(parsed.insumos);
        if (parsed.recetas) setRecetas(parsed.recetas);
        if (parsed.lotes) setLotes(parsed.lotes);
        if (parsed.ventas) setVentas(parsed.ventas);
        if (parsed.clientes) setClientes(parsed.clientes);
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        return true;
      }
      return false;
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
        ventas,
        clientes,
        purchases,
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
 ? 'USD' : 'VES'
  ): PurchaseRecord => {
    const exchangeRate = config.tasaCambioBsUSD > 0 ? config.tasaCambioBsUSD : 1;
    const totalUsd = currency === 'USD' ? totalCost : totalCost / exchangeRate;
    const totalBs = currency === 'VES' ? totalCost : totalCost * exchangeRate;

    return {
      id: `purchase-${crypto.randomUUID()}`,
      supplierId: null,
      purchasedAt: new Date().toISOString(),
      currency,
      exchangeRate,
      totalUsd,
      totalBs,
      lines: [{
        articleId,
        quantity,
        unit,
        unitPriceUsd: quantity > 0 ? totalUsd / quantity : 0,
        unitPriceBs: quantity > 0 ? totalBs / quantity : 0,
        lineTotalUsd: totalUsd,
        lineTotalBs: totalBs,
      }],
    };
  };

  const addInsumo = (
    newInsumoData: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>
  ) => {
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = newInsumoData.precio / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumo.precio, newInsumo.unidad),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // No limitar el saldo a cero: la producción puede dejar inventario teórico negativo.
    const restante = updated.cantidad - updated.gastada;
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

  const deleteInsumo = (id: string) => {
    setInsumos((prev) => prev.filter((item) => item.id !== id));
  };

  const restockInsumo = (id: string, additionalAmount: number, additionalCost: number) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = additionalCost / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: additionalCost,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  // Recetas CRUD
  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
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
    multiplicador: number
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad base del insumo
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

    const precioVenta = receta.precioSugeridoVenta;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${Date.now()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: unidadesReales,
      precioVenta,
      costoTotalMateriales,
      costoUnitario,
      gananciaEstimada,
      status: 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    setLotes((prev) => [newLote, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab('ventas');

    return { success: true, lote: newLote };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== id));
    setVentas((prev) => prev.filter((v) => v.loteId !== id));
    if (selectedLoteId === id) {
      setSelectedLoteId(null);
    }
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
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => {
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const newVenta: Venta = {
      ...newVentaData,
      id: `ven-${Date.now()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesProducidas - newVendidas);
        const newStatus = newRestantes === 0 ? 'Vendidas' : 'En Venta';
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
        };
      })
    );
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
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
        const validSinPagar = Math.max(0, totalUnidades - validPagadas);

        const newMontoPagado = validPagadas * v.precioUnitario;
        const newMontoPendiente = validSinPagar * v.precioUnitario;

        let newStatus: VentaStatus = 'Pagado';
        if (validSinPagar === totalUnidades) {
          newStatus = 'Sin pagar';
        } else if (validSinPagar > 0) {
          newStatus = 'Debe';
        }

        // Actualizar deuda del cliente en base a la diferencia
        const diferenciaDeuda = newMontoPendiente - v.montoPendiente;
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
          unidadesPagadas: validPagadas,
          unidadesSinPagar: validSinPagar,
          montoPagado: newMontoPagado,
          montoPendiente: newMontoPendiente,
          status: newStatus,
          metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : v.metodoPago,
          referenciaPago:
            updates.referenciaPago !== undefined ? updates.referenciaPago : v.referenciaPago,
          nota: updates.nota !== undefined ? updates.nota : v.nota,
        };
      })
    );
  };

  const deleteVenta = (id: string) => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return;

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = lote.unidadesProducidas - newVendidas;
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newRestantes > 0 ? 'En Venta' : 'Vendidas',
        };
      })
    );

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  const resetToDefaults = () => {
    setConfig(initialConfig);
    setInsumos(initialInsumos);
    setRecetas(initialRecetas);
    setLotes(initialLotes);
    setVentas(initialVentas);
    setClientes(initialClientes);
    setPurchases([]);
    setSelectedLoteId('lote-1');
  };

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      ventas,
      clientes,
      purchases,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.insumos && parsed.recetas && parsed.lotes) {
        if (parsed.config) setConfig(parsed.config);
        if (parsed.insumos) setInsumos(parsed.insumos);
        if (parsed.recetas) setRecetas(parsed.recetas);
        if (parsed.lotes) setLotes(parsed.lotes);
        if (parsed.ventas) setVentas(parsed.ventas);
        if (parsed.clientes) setClientes(parsed.clientes);
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        return true;
      }
      return false;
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
        ventas,
        clientes,
        purchases,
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
 ? 'USD' : 'VES';
    if (currency === mainCurrency) return amount;
    return mainCurrency === 'USD' ? amount / exchangeRate : amount * exchangeRate;
  };

  const addInsumo = (
    newInsumoData: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>,
    purchaseCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = newInsumoData.precio / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumo.precio, newInsumo.unidad),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // No limitar el saldo a cero: la producción puede dejar inventario teórico negativo.
    const restante = updated.cantidad - updated.gastada;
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

  const deleteInsumo = (id: string) => {
    setInsumos((prev) => prev.filter((item) => item.id !== id));
  };

  const restockInsumo = (id: string, additionalAmount: number, additionalCost: number) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = additionalCost / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: additionalCost,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  // Recetas CRUD
  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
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
    multiplicador: number
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad base del insumo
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

    const precioVenta = receta.precioSugeridoVenta;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${Date.now()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: unidadesReales,
      precioVenta,
      costoTotalMateriales,
      costoUnitario,
      gananciaEstimada,
      status: 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    setLotes((prev) => [newLote, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab('ventas');

    return { success: true, lote: newLote };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== id));
    setVentas((prev) => prev.filter((v) => v.loteId !== id));
    if (selectedLoteId === id) {
      setSelectedLoteId(null);
    }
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
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => {
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const newVenta: Venta = {
      ...newVentaData,
      id: `ven-${Date.now()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesProducidas - newVendidas);
        const newStatus = newRestantes === 0 ? 'Vendidas' : 'En Venta';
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
        };
      })
    );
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
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
        const validSinPagar = Math.max(0, totalUnidades - validPagadas);

        const newMontoPagado = validPagadas * v.precioUnitario;
        const newMontoPendiente = validSinPagar * v.precioUnitario;

        let newStatus: VentaStatus = 'Pagado';
        if (validSinPagar === totalUnidades) {
          newStatus = 'Sin pagar';
        } else if (validSinPagar > 0) {
          newStatus = 'Debe';
        }

        // Actualizar deuda del cliente en base a la diferencia
        const diferenciaDeuda = newMontoPendiente - v.montoPendiente;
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
          unidadesPagadas: validPagadas,
          unidadesSinPagar: validSinPagar,
          montoPagado: newMontoPagado,
          montoPendiente: newMontoPendiente,
          status: newStatus,
          metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : v.metodoPago,
          referenciaPago:
            updates.referenciaPago !== undefined ? updates.referenciaPago : v.referenciaPago,
          nota: updates.nota !== undefined ? updates.nota : v.nota,
        };
      })
    );
  };

  const deleteVenta = (id: string) => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return;

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = lote.unidadesProducidas - newVendidas;
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newRestantes > 0 ? 'En Venta' : 'Vendidas',
        };
      })
    );

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  const resetToDefaults = () => {
    setConfig(initialConfig);
    setInsumos(initialInsumos);
    setRecetas(initialRecetas);
    setLotes(initialLotes);
    setVentas(initialVentas);
    setClientes(initialClientes);
    setPurchases([]);
    setSelectedLoteId('lote-1');
  };

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      ventas,
      clientes,
      purchases,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.insumos && parsed.recetas && parsed.lotes) {
        if (parsed.config) setConfig(parsed.config);
        if (parsed.insumos) setInsumos(parsed.insumos);
        if (parsed.recetas) setRecetas(parsed.recetas);
        if (parsed.lotes) setLotes(parsed.lotes);
        if (parsed.ventas) setVentas(parsed.ventas);
        if (parsed.clientes) setClientes(parsed.clientes);
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        return true;
      }
      return false;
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
        ventas,
        clientes,
        purchases,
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
 ? 'USD' : 'VES'
  ): PurchaseRecord => {
    const exchangeRate = config.tasaCambioBsUSD > 0 ? config.tasaCambioBsUSD : 1;
    const totalUsd = currency === 'USD' ? totalCost : totalCost / exchangeRate;
    const totalBs = currency === 'VES' ? totalCost : totalCost * exchangeRate;

    return {
      id: `purchase-${crypto.randomUUID()}`,
      supplierId: null,
      purchasedAt: new Date().toISOString(),
      currency,
      exchangeRate,
      totalUsd,
      totalBs,
      lines: [{
        articleId,
        quantity,
        unit,
        unitPriceUsd: quantity > 0 ? totalUsd / quantity : 0,
        unitPriceBs: quantity > 0 ? totalBs / quantity : 0,
        lineTotalUsd: totalUsd,
        lineTotalBs: totalBs,
      }],
    };
  };

  const addInsumo = (
    newInsumoData: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>
  ) => {
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = newInsumoData.precio / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumo.precio, newInsumo.unidad),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // No limitar el saldo a cero: la producción puede dejar inventario teórico negativo.
    const restante = updated.cantidad - updated.gastada;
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

  const deleteInsumo = (id: string) => {
    setInsumos((prev) => prev.filter((item) => item.id !== id));
  };

  const restockInsumo = (id: string, additionalAmount: number, additionalCost: number) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = additionalCost / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: additionalCost,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  // Recetas CRUD
  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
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
    multiplicador: number
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad base del insumo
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

    const precioVenta = receta.precioSugeridoVenta;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${Date.now()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: unidadesReales,
      precioVenta,
      costoTotalMateriales,
      costoUnitario,
      gananciaEstimada,
      status: 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    setLotes((prev) => [newLote, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab('ventas');

    return { success: true, lote: newLote };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== id));
    setVentas((prev) => prev.filter((v) => v.loteId !== id));
    if (selectedLoteId === id) {
      setSelectedLoteId(null);
    }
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
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => {
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const newVenta: Venta = {
      ...newVentaData,
      id: `ven-${Date.now()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesProducidas - newVendidas);
        const newStatus = newRestantes === 0 ? 'Vendidas' : 'En Venta';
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
        };
      })
    );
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
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
        const validSinPagar = Math.max(0, totalUnidades - validPagadas);

        const newMontoPagado = validPagadas * v.precioUnitario;
        const newMontoPendiente = validSinPagar * v.precioUnitario;

        let newStatus: VentaStatus = 'Pagado';
        if (validSinPagar === totalUnidades) {
          newStatus = 'Sin pagar';
        } else if (validSinPagar > 0) {
          newStatus = 'Debe';
        }

        // Actualizar deuda del cliente en base a la diferencia
        const diferenciaDeuda = newMontoPendiente - v.montoPendiente;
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
          unidadesPagadas: validPagadas,
          unidadesSinPagar: validSinPagar,
          montoPagado: newMontoPagado,
          montoPendiente: newMontoPendiente,
          status: newStatus,
          metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : v.metodoPago,
          referenciaPago:
            updates.referenciaPago !== undefined ? updates.referenciaPago : v.referenciaPago,
          nota: updates.nota !== undefined ? updates.nota : v.nota,
        };
      })
    );
  };

  const deleteVenta = (id: string) => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return;

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = lote.unidadesProducidas - newVendidas;
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newRestantes > 0 ? 'En Venta' : 'Vendidas',
        };
      })
    );

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  const resetToDefaults = () => {
    setConfig(initialConfig);
    setInsumos(initialInsumos);
    setRecetas(initialRecetas);
    setLotes(initialLotes);
    setVentas(initialVentas);
    setClientes(initialClientes);
    setPurchases([]);
    setSelectedLoteId('lote-1');
  };

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      ventas,
      clientes,
      purchases,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.insumos && parsed.recetas && parsed.lotes) {
        if (parsed.config) setConfig(parsed.config);
        if (parsed.insumos) setInsumos(parsed.insumos);
        if (parsed.recetas) setRecetas(parsed.recetas);
        if (parsed.lotes) setLotes(parsed.lotes);
        if (parsed.ventas) setVentas(parsed.ventas);
        if (parsed.clientes) setClientes(parsed.clientes);
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        return true;
      }
      return false;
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
        ventas,
        clientes,
        purchases,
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
 ? 'USD' : 'VES'
  ) => {
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = newInsumoData.precio / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumo.precio, newInsumo.unidad),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // No limitar el saldo a cero: la producción puede dejar inventario teórico negativo.
    const restante = updated.cantidad - updated.gastada;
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

  const deleteInsumo = (id: string) => {
    setInsumos((prev) => prev.filter((item) => item.id !== id));
  };

  const restockInsumo = (id: string, additionalAmount: number, additionalCost: number) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = additionalCost / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: additionalCost,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  // Recetas CRUD
  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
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
    multiplicador: number
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad base del insumo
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

    const precioVenta = receta.precioSugeridoVenta;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${Date.now()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: unidadesReales,
      precioVenta,
      costoTotalMateriales,
      costoUnitario,
      gananciaEstimada,
      status: 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    setLotes((prev) => [newLote, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab('ventas');

    return { success: true, lote: newLote };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== id));
    setVentas((prev) => prev.filter((v) => v.loteId !== id));
    if (selectedLoteId === id) {
      setSelectedLoteId(null);
    }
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
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => {
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const newVenta: Venta = {
      ...newVentaData,
      id: `ven-${Date.now()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesProducidas - newVendidas);
        const newStatus = newRestantes === 0 ? 'Vendidas' : 'En Venta';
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
        };
      })
    );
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
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
        const validSinPagar = Math.max(0, totalUnidades - validPagadas);

        const newMontoPagado = validPagadas * v.precioUnitario;
        const newMontoPendiente = validSinPagar * v.precioUnitario;

        let newStatus: VentaStatus = 'Pagado';
        if (validSinPagar === totalUnidades) {
          newStatus = 'Sin pagar';
        } else if (validSinPagar > 0) {
          newStatus = 'Debe';
        }

        // Actualizar deuda del cliente en base a la diferencia
        const diferenciaDeuda = newMontoPendiente - v.montoPendiente;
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
          unidadesPagadas: validPagadas,
          unidadesSinPagar: validSinPagar,
          montoPagado: newMontoPagado,
          montoPendiente: newMontoPendiente,
          status: newStatus,
          metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : v.metodoPago,
          referenciaPago:
            updates.referenciaPago !== undefined ? updates.referenciaPago : v.referenciaPago,
          nota: updates.nota !== undefined ? updates.nota : v.nota,
        };
      })
    );
  };

  const deleteVenta = (id: string) => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return;

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = lote.unidadesProducidas - newVendidas;
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newRestantes > 0 ? 'En Venta' : 'Vendidas',
        };
      })
    );

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  const resetToDefaults = () => {
    setConfig(initialConfig);
    setInsumos(initialInsumos);
    setRecetas(initialRecetas);
    setLotes(initialLotes);
    setVentas(initialVentas);
    setClientes(initialClientes);
    setPurchases([]);
    setSelectedLoteId('lote-1');
  };

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      ventas,
      clientes,
      purchases,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.insumos && parsed.recetas && parsed.lotes) {
        if (parsed.config) setConfig(parsed.config);
        if (parsed.insumos) setInsumos(parsed.insumos);
        if (parsed.recetas) setRecetas(parsed.recetas);
        if (parsed.lotes) setLotes(parsed.lotes);
        if (parsed.ventas) setVentas(parsed.ventas);
        if (parsed.clientes) setClientes(parsed.clientes);
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        return true;
      }
      return false;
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
        ventas,
        clientes,
        purchases,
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
 ? 'USD' : 'VES'
  ): PurchaseRecord => {
    const exchangeRate = config.tasaCambioBsUSD > 0 ? config.tasaCambioBsUSD : 1;
    const totalUsd = currency === 'USD' ? totalCost : totalCost / exchangeRate;
    const totalBs = currency === 'VES' ? totalCost : totalCost * exchangeRate;

    return {
      id: `purchase-${crypto.randomUUID()}`,
      supplierId: null,
      purchasedAt: new Date().toISOString(),
      currency,
      exchangeRate,
      totalUsd,
      totalBs,
      lines: [{
        articleId,
        quantity,
        unit,
        unitPriceUsd: quantity > 0 ? totalUsd / quantity : 0,
        unitPriceBs: quantity > 0 ? totalBs / quantity : 0,
        lineTotalUsd: totalUsd,
        lineTotalBs: totalBs,
      }],
    };
  };

  const addInsumo = (
    newInsumoData: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>
  ) => {
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = newInsumoData.precio / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumo.precio, newInsumo.unidad),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // No limitar el saldo a cero: la producción puede dejar inventario teórico negativo.
    const restante = updated.cantidad - updated.gastada;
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

  const deleteInsumo = (id: string) => {
    setInsumos((prev) => prev.filter((item) => item.id !== id));
  };

  const restockInsumo = (id: string, additionalAmount: number, additionalCost: number) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = additionalCost / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: additionalCost,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  // Recetas CRUD
  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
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
    multiplicador: number
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad base del insumo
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

    const precioVenta = receta.precioSugeridoVenta;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${Date.now()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: unidadesReales,
      precioVenta,
      costoTotalMateriales,
      costoUnitario,
      gananciaEstimada,
      status: 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    setLotes((prev) => [newLote, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab('ventas');

    return { success: true, lote: newLote };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== id));
    setVentas((prev) => prev.filter((v) => v.loteId !== id));
    if (selectedLoteId === id) {
      setSelectedLoteId(null);
    }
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
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => {
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const newVenta: Venta = {
      ...newVentaData,
      id: `ven-${Date.now()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesProducidas - newVendidas);
        const newStatus = newRestantes === 0 ? 'Vendidas' : 'En Venta';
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
        };
      })
    );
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
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
        const validSinPagar = Math.max(0, totalUnidades - validPagadas);

        const newMontoPagado = validPagadas * v.precioUnitario;
        const newMontoPendiente = validSinPagar * v.precioUnitario;

        let newStatus: VentaStatus = 'Pagado';
        if (validSinPagar === totalUnidades) {
          newStatus = 'Sin pagar';
        } else if (validSinPagar > 0) {
          newStatus = 'Debe';
        }

        // Actualizar deuda del cliente en base a la diferencia
        const diferenciaDeuda = newMontoPendiente - v.montoPendiente;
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
          unidadesPagadas: validPagadas,
          unidadesSinPagar: validSinPagar,
          montoPagado: newMontoPagado,
          montoPendiente: newMontoPendiente,
          status: newStatus,
          metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : v.metodoPago,
          referenciaPago:
            updates.referenciaPago !== undefined ? updates.referenciaPago : v.referenciaPago,
          nota: updates.nota !== undefined ? updates.nota : v.nota,
        };
      })
    );
  };

  const deleteVenta = (id: string) => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return;

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = lote.unidadesProducidas - newVendidas;
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newRestantes > 0 ? 'En Venta' : 'Vendidas',
        };
      })
    );

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  const resetToDefaults = () => {
    setConfig(initialConfig);
    setInsumos(initialInsumos);
    setRecetas(initialRecetas);
    setLotes(initialLotes);
    setVentas(initialVentas);
    setClientes(initialClientes);
    setPurchases([]);
    setSelectedLoteId('lote-1');
  };

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      ventas,
      clientes,
      purchases,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.insumos && parsed.recetas && parsed.lotes) {
        if (parsed.config) setConfig(parsed.config);
        if (parsed.insumos) setInsumos(parsed.insumos);
        if (parsed.recetas) setRecetas(parsed.recetas);
        if (parsed.lotes) setLotes(parsed.lotes);
        if (parsed.ventas) setVentas(parsed.ventas);
        if (parsed.clientes) setClientes(parsed.clientes);
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        return true;
      }
      return false;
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
        ventas,
        clientes,
        purchases,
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
 ? 'USD' : 'VES'
  ) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = additionalCost / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: additionalCost,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  // Recetas CRUD
  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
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
    multiplicador: number
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad base del insumo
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

    const precioVenta = receta.precioSugeridoVenta;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${Date.now()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: unidadesReales,
      precioVenta,
      costoTotalMateriales,
      costoUnitario,
      gananciaEstimada,
      status: 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    setLotes((prev) => [newLote, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab('ventas');

    return { success: true, lote: newLote };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== id));
    setVentas((prev) => prev.filter((v) => v.loteId !== id));
    if (selectedLoteId === id) {
      setSelectedLoteId(null);
    }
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
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => {
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const newVenta: Venta = {
      ...newVentaData,
      id: `ven-${Date.now()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesProducidas - newVendidas);
        const newStatus = newRestantes === 0 ? 'Vendidas' : 'En Venta';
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
        };
      })
    );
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
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
        const validSinPagar = Math.max(0, totalUnidades - validPagadas);

        const newMontoPagado = validPagadas * v.precioUnitario;
        const newMontoPendiente = validSinPagar * v.precioUnitario;

        let newStatus: VentaStatus = 'Pagado';
        if (validSinPagar === totalUnidades) {
          newStatus = 'Sin pagar';
        } else if (validSinPagar > 0) {
          newStatus = 'Debe';
        }

        // Actualizar deuda del cliente en base a la diferencia
        const diferenciaDeuda = newMontoPendiente - v.montoPendiente;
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
          unidadesPagadas: validPagadas,
          unidadesSinPagar: validSinPagar,
          montoPagado: newMontoPagado,
          montoPendiente: newMontoPendiente,
          status: newStatus,
          metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : v.metodoPago,
          referenciaPago:
            updates.referenciaPago !== undefined ? updates.referenciaPago : v.referenciaPago,
          nota: updates.nota !== undefined ? updates.nota : v.nota,
        };
      })
    );
  };

  const deleteVenta = (id: string) => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return;

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = lote.unidadesProducidas - newVendidas;
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newRestantes > 0 ? 'En Venta' : 'Vendidas',
        };
      })
    );

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  const resetToDefaults = () => {
    setConfig(initialConfig);
    setInsumos(initialInsumos);
    setRecetas(initialRecetas);
    setLotes(initialLotes);
    setVentas(initialVentas);
    setClientes(initialClientes);
    setPurchases([]);
    setSelectedLoteId('lote-1');
  };

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      ventas,
      clientes,
      purchases,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.insumos && parsed.recetas && parsed.lotes) {
        if (parsed.config) setConfig(parsed.config);
        if (parsed.insumos) setInsumos(parsed.insumos);
        if (parsed.recetas) setRecetas(parsed.recetas);
        if (parsed.lotes) setLotes(parsed.lotes);
        if (parsed.ventas) setVentas(parsed.ventas);
        if (parsed.clientes) setClientes(parsed.clientes);
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        return true;
      }
      return false;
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
        ventas,
        clientes,
        purchases,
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
 ? 'USD' : 'VES'
  ): PurchaseRecord => {
    const exchangeRate = config.tasaCambioBsUSD > 0 ? config.tasaCambioBsUSD : 1;
    const totalUsd = currency === 'USD' ? totalCost : totalCost / exchangeRate;
    const totalBs = currency === 'VES' ? totalCost : totalCost * exchangeRate;

    return {
      id: `purchase-${crypto.randomUUID()}`,
      supplierId: null,
      purchasedAt: new Date().toISOString(),
      currency,
      exchangeRate,
      totalUsd,
      totalBs,
      lines: [{
        articleId,
        quantity,
        unit,
        unitPriceUsd: quantity > 0 ? totalUsd / quantity : 0,
        unitPriceBs: quantity > 0 ? totalBs / quantity : 0,
        lineTotalUsd: totalUsd,
        lineTotalBs: totalBs,
      }],
    };
  };

  const addInsumo = (
    newInsumoData: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>
  ) => {
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = newInsumoData.precio / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumo.precio, newInsumo.unidad),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // No limitar el saldo a cero: la producción puede dejar inventario teórico negativo.
    const restante = updated.cantidad - updated.gastada;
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

  const deleteInsumo = (id: string) => {
    setInsumos((prev) => prev.filter((item) => item.id !== id));
  };

  const restockInsumo = (id: string, additionalAmount: number, additionalCost: number) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = additionalCost / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: additionalCost,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  // Recetas CRUD
  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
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
    multiplicador: number
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad base del insumo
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

    const precioVenta = receta.precioSugeridoVenta;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${Date.now()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: unidadesReales,
      precioVenta,
      costoTotalMateriales,
      costoUnitario,
      gananciaEstimada,
      status: 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    setLotes((prev) => [newLote, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab('ventas');

    return { success: true, lote: newLote };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== id));
    setVentas((prev) => prev.filter((v) => v.loteId !== id));
    if (selectedLoteId === id) {
      setSelectedLoteId(null);
    }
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
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => {
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const newVenta: Venta = {
      ...newVentaData,
      id: `ven-${Date.now()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesProducidas - newVendidas);
        const newStatus = newRestantes === 0 ? 'Vendidas' : 'En Venta';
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
        };
      })
    );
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
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
        const validSinPagar = Math.max(0, totalUnidades - validPagadas);

        const newMontoPagado = validPagadas * v.precioUnitario;
        const newMontoPendiente = validSinPagar * v.precioUnitario;

        let newStatus: VentaStatus = 'Pagado';
        if (validSinPagar === totalUnidades) {
          newStatus = 'Sin pagar';
        } else if (validSinPagar > 0) {
          newStatus = 'Debe';
        }

        // Actualizar deuda del cliente en base a la diferencia
        const diferenciaDeuda = newMontoPendiente - v.montoPendiente;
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
          unidadesPagadas: validPagadas,
          unidadesSinPagar: validSinPagar,
          montoPagado: newMontoPagado,
          montoPendiente: newMontoPendiente,
          status: newStatus,
          metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : v.metodoPago,
          referenciaPago:
            updates.referenciaPago !== undefined ? updates.referenciaPago : v.referenciaPago,
          nota: updates.nota !== undefined ? updates.nota : v.nota,
        };
      })
    );
  };

  const deleteVenta = (id: string) => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return;

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = lote.unidadesProducidas - newVendidas;
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newRestantes > 0 ? 'En Venta' : 'Vendidas',
        };
      })
    );

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  const resetToDefaults = () => {
    setConfig(initialConfig);
    setInsumos(initialInsumos);
    setRecetas(initialRecetas);
    setLotes(initialLotes);
    setVentas(initialVentas);
    setClientes(initialClientes);
    setPurchases([]);
    setSelectedLoteId('lote-1');
  };

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      ventas,
      clientes,
      purchases,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.insumos && parsed.recetas && parsed.lotes) {
        if (parsed.config) setConfig(parsed.config);
        if (parsed.insumos) setInsumos(parsed.insumos);
        if (parsed.recetas) setRecetas(parsed.recetas);
        if (parsed.lotes) setLotes(parsed.lotes);
        if (parsed.ventas) setVentas(parsed.ventas);
        if (parsed.clientes) setClientes(parsed.clientes);
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        return true;
      }
      return false;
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
        ventas,
        clientes,
        purchases,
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
 ? 'USD' : 'VES';
    if (currency === mainCurrency) return amount;
    return mainCurrency === 'USD' ? amount / exchangeRate : amount * exchangeRate;
  };

  const addInsumo = (
    newInsumoData: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>,
    purchaseCurrency: PurchaseRecord['currency'] = config.monedaPrincipal === '
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = newInsumoData.precio / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumo.precio, newInsumo.unidad),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // No limitar el saldo a cero: la producción puede dejar inventario teórico negativo.
    const restante = updated.cantidad - updated.gastada;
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

  const deleteInsumo = (id: string) => {
    setInsumos((prev) => prev.filter((item) => item.id !== id));
  };

  const restockInsumo = (id: string, additionalAmount: number, additionalCost: number) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = additionalCost / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: additionalCost,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  // Recetas CRUD
  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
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
    multiplicador: number
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad base del insumo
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

    const precioVenta = receta.precioSugeridoVenta;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${Date.now()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: unidadesReales,
      precioVenta,
      costoTotalMateriales,
      costoUnitario,
      gananciaEstimada,
      status: 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    setLotes((prev) => [newLote, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab('ventas');

    return { success: true, lote: newLote };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== id));
    setVentas((prev) => prev.filter((v) => v.loteId !== id));
    if (selectedLoteId === id) {
      setSelectedLoteId(null);
    }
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
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => {
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const newVenta: Venta = {
      ...newVentaData,
      id: `ven-${Date.now()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesProducidas - newVendidas);
        const newStatus = newRestantes === 0 ? 'Vendidas' : 'En Venta';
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
        };
      })
    );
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
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
        const validSinPagar = Math.max(0, totalUnidades - validPagadas);

        const newMontoPagado = validPagadas * v.precioUnitario;
        const newMontoPendiente = validSinPagar * v.precioUnitario;

        let newStatus: VentaStatus = 'Pagado';
        if (validSinPagar === totalUnidades) {
          newStatus = 'Sin pagar';
        } else if (validSinPagar > 0) {
          newStatus = 'Debe';
        }

        // Actualizar deuda del cliente en base a la diferencia
        const diferenciaDeuda = newMontoPendiente - v.montoPendiente;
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
          unidadesPagadas: validPagadas,
          unidadesSinPagar: validSinPagar,
          montoPagado: newMontoPagado,
          montoPendiente: newMontoPendiente,
          status: newStatus,
          metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : v.metodoPago,
          referenciaPago:
            updates.referenciaPago !== undefined ? updates.referenciaPago : v.referenciaPago,
          nota: updates.nota !== undefined ? updates.nota : v.nota,
        };
      })
    );
  };

  const deleteVenta = (id: string) => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return;

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = lote.unidadesProducidas - newVendidas;
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newRestantes > 0 ? 'En Venta' : 'Vendidas',
        };
      })
    );

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  const resetToDefaults = () => {
    setConfig(initialConfig);
    setInsumos(initialInsumos);
    setRecetas(initialRecetas);
    setLotes(initialLotes);
    setVentas(initialVentas);
    setClientes(initialClientes);
    setPurchases([]);
    setSelectedLoteId('lote-1');
  };

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      ventas,
      clientes,
      purchases,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.insumos && parsed.recetas && parsed.lotes) {
        if (parsed.config) setConfig(parsed.config);
        if (parsed.insumos) setInsumos(parsed.insumos);
        if (parsed.recetas) setRecetas(parsed.recetas);
        if (parsed.lotes) setLotes(parsed.lotes);
        if (parsed.ventas) setVentas(parsed.ventas);
        if (parsed.clientes) setClientes(parsed.clientes);
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        return true;
      }
      return false;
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
        ventas,
        clientes,
        purchases,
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
 ? 'USD' : 'VES'
  ): PurchaseRecord => {
    const exchangeRate = config.tasaCambioBsUSD > 0 ? config.tasaCambioBsUSD : 1;
    const totalUsd = currency === 'USD' ? totalCost : totalCost / exchangeRate;
    const totalBs = currency === 'VES' ? totalCost : totalCost * exchangeRate;

    return {
      id: `purchase-${crypto.randomUUID()}`,
      supplierId: null,
      purchasedAt: new Date().toISOString(),
      currency,
      exchangeRate,
      totalUsd,
      totalBs,
      lines: [{
        articleId,
        quantity,
        unit,
        unitPriceUsd: quantity > 0 ? totalUsd / quantity : 0,
        unitPriceBs: quantity > 0 ? totalBs / quantity : 0,
        lineTotalUsd: totalUsd,
        lineTotalBs: totalBs,
      }],
    };
  };

  const addInsumo = (
    newInsumoData: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>
  ) => {
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = newInsumoData.precio / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumo.precio, newInsumo.unidad),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // No limitar el saldo a cero: la producción puede dejar inventario teórico negativo.
    const restante = updated.cantidad - updated.gastada;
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

  const deleteInsumo = (id: string) => {
    setInsumos((prev) => prev.filter((item) => item.id !== id));
  };

  const restockInsumo = (id: string, additionalAmount: number, additionalCost: number) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = additionalCost / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: additionalCost,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  // Recetas CRUD
  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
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
    multiplicador: number
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad base del insumo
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

    const precioVenta = receta.precioSugeridoVenta;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${Date.now()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: unidadesReales,
      precioVenta,
      costoTotalMateriales,
      costoUnitario,
      gananciaEstimada,
      status: 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    setLotes((prev) => [newLote, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab('ventas');

    return { success: true, lote: newLote };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== id));
    setVentas((prev) => prev.filter((v) => v.loteId !== id));
    if (selectedLoteId === id) {
      setSelectedLoteId(null);
    }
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
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => {
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const newVenta: Venta = {
      ...newVentaData,
      id: `ven-${Date.now()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesProducidas - newVendidas);
        const newStatus = newRestantes === 0 ? 'Vendidas' : 'En Venta';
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
        };
      })
    );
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
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
        const validSinPagar = Math.max(0, totalUnidades - validPagadas);

        const newMontoPagado = validPagadas * v.precioUnitario;
        const newMontoPendiente = validSinPagar * v.precioUnitario;

        let newStatus: VentaStatus = 'Pagado';
        if (validSinPagar === totalUnidades) {
          newStatus = 'Sin pagar';
        } else if (validSinPagar > 0) {
          newStatus = 'Debe';
        }

        // Actualizar deuda del cliente en base a la diferencia
        const diferenciaDeuda = newMontoPendiente - v.montoPendiente;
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
          unidadesPagadas: validPagadas,
          unidadesSinPagar: validSinPagar,
          montoPagado: newMontoPagado,
          montoPendiente: newMontoPendiente,
          status: newStatus,
          metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : v.metodoPago,
          referenciaPago:
            updates.referenciaPago !== undefined ? updates.referenciaPago : v.referenciaPago,
          nota: updates.nota !== undefined ? updates.nota : v.nota,
        };
      })
    );
  };

  const deleteVenta = (id: string) => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return;

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = lote.unidadesProducidas - newVendidas;
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newRestantes > 0 ? 'En Venta' : 'Vendidas',
        };
      })
    );

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  const resetToDefaults = () => {
    setConfig(initialConfig);
    setInsumos(initialInsumos);
    setRecetas(initialRecetas);
    setLotes(initialLotes);
    setVentas(initialVentas);
    setClientes(initialClientes);
    setPurchases([]);
    setSelectedLoteId('lote-1');
  };

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      ventas,
      clientes,
      purchases,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.insumos && parsed.recetas && parsed.lotes) {
        if (parsed.config) setConfig(parsed.config);
        if (parsed.insumos) setInsumos(parsed.insumos);
        if (parsed.recetas) setRecetas(parsed.recetas);
        if (parsed.lotes) setLotes(parsed.lotes);
        if (parsed.ventas) setVentas(parsed.ventas);
        if (parsed.clientes) setClientes(parsed.clientes);
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        return true;
      }
      return false;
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
        ventas,
        clientes,
        purchases,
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
 ? 'USD' : 'VES'
  ) => {
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = newInsumoData.precio / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumo.precio, newInsumo.unidad),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // No limitar el saldo a cero: la producción puede dejar inventario teórico negativo.
    const restante = updated.cantidad - updated.gastada;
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

  const deleteInsumo = (id: string) => {
    setInsumos((prev) => prev.filter((item) => item.id !== id));
  };

  const restockInsumo = (id: string, additionalAmount: number, additionalCost: number) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = additionalCost / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: additionalCost,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  // Recetas CRUD
  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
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
    multiplicador: number
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad base del insumo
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

    const precioVenta = receta.precioSugeridoVenta;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${Date.now()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: unidadesReales,
      precioVenta,
      costoTotalMateriales,
      costoUnitario,
      gananciaEstimada,
      status: 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    setLotes((prev) => [newLote, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab('ventas');

    return { success: true, lote: newLote };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== id));
    setVentas((prev) => prev.filter((v) => v.loteId !== id));
    if (selectedLoteId === id) {
      setSelectedLoteId(null);
    }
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
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => {
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const newVenta: Venta = {
      ...newVentaData,
      id: `ven-${Date.now()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesProducidas - newVendidas);
        const newStatus = newRestantes === 0 ? 'Vendidas' : 'En Venta';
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
        };
      })
    );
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
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
        const validSinPagar = Math.max(0, totalUnidades - validPagadas);

        const newMontoPagado = validPagadas * v.precioUnitario;
        const newMontoPendiente = validSinPagar * v.precioUnitario;

        let newStatus: VentaStatus = 'Pagado';
        if (validSinPagar === totalUnidades) {
          newStatus = 'Sin pagar';
        } else if (validSinPagar > 0) {
          newStatus = 'Debe';
        }

        // Actualizar deuda del cliente en base a la diferencia
        const diferenciaDeuda = newMontoPendiente - v.montoPendiente;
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
          unidadesPagadas: validPagadas,
          unidadesSinPagar: validSinPagar,
          montoPagado: newMontoPagado,
          montoPendiente: newMontoPendiente,
          status: newStatus,
          metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : v.metodoPago,
          referenciaPago:
            updates.referenciaPago !== undefined ? updates.referenciaPago : v.referenciaPago,
          nota: updates.nota !== undefined ? updates.nota : v.nota,
        };
      })
    );
  };

  const deleteVenta = (id: string) => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return;

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = lote.unidadesProducidas - newVendidas;
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newRestantes > 0 ? 'En Venta' : 'Vendidas',
        };
      })
    );

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  const resetToDefaults = () => {
    setConfig(initialConfig);
    setInsumos(initialInsumos);
    setRecetas(initialRecetas);
    setLotes(initialLotes);
    setVentas(initialVentas);
    setClientes(initialClientes);
    setPurchases([]);
    setSelectedLoteId('lote-1');
  };

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      ventas,
      clientes,
      purchases,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.insumos && parsed.recetas && parsed.lotes) {
        if (parsed.config) setConfig(parsed.config);
        if (parsed.insumos) setInsumos(parsed.insumos);
        if (parsed.recetas) setRecetas(parsed.recetas);
        if (parsed.lotes) setLotes(parsed.lotes);
        if (parsed.ventas) setVentas(parsed.ventas);
        if (parsed.clientes) setClientes(parsed.clientes);
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        return true;
      }
      return false;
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
        ventas,
        clientes,
        purchases,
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
 ? 'USD' : 'VES'
  ): PurchaseRecord => {
    const exchangeRate = config.tasaCambioBsUSD > 0 ? config.tasaCambioBsUSD : 1;
    const totalUsd = currency === 'USD' ? totalCost : totalCost / exchangeRate;
    const totalBs = currency === 'VES' ? totalCost : totalCost * exchangeRate;

    return {
      id: `purchase-${crypto.randomUUID()}`,
      supplierId: null,
      purchasedAt: new Date().toISOString(),
      currency,
      exchangeRate,
      totalUsd,
      totalBs,
      lines: [{
        articleId,
        quantity,
        unit,
        unitPriceUsd: quantity > 0 ? totalUsd / quantity : 0,
        unitPriceBs: quantity > 0 ? totalBs / quantity : 0,
        lineTotalUsd: totalUsd,
        lineTotalBs: totalBs,
      }],
    };
  };

  const addInsumo = (
    newInsumoData: Omit<Insumo, 'id' | 'gastada' | 'restante' | 'status' | 'createdAt'>
  ) => {
    if (!newInsumoData.nombre.trim()) return;
    if (!Number.isFinite(newInsumoData.cantidad) || newInsumoData.cantidad <= 0) return;
    if (!Number.isFinite(newInsumoData.precio) || newInsumoData.precio < 0) return;

    const now = new Date().toISOString();
    const restante = newInsumoData.cantidad;
    const status = calculateInsumoStatus(restante, newInsumoData.cantidad);
    const costoUnit = newInsumoData.precio / newInsumoData.cantidad;
    const newInsumo: Insumo = {
      ...newInsumoData,
      id: `ins-${crypto.randomUUID()}`,
      gastada: 0,
      restante,
      status,
      costoPorUnidadBase: costoUnit,
      createdAt: now,
    };

    setInsumos((prev) => [newInsumo, ...prev]);
    setPurchases((prev) => [
      createPurchaseRecord(newInsumo.id, newInsumo.cantidad, newInsumo.precio, newInsumo.unidad),
      ...prev,
    ]);
  };

  const updateInsumo = (updated: Insumo) => {
    if (!updated.nombre.trim()) return;
    if (!Number.isFinite(updated.cantidad) || updated.cantidad < 0) return;
    if (!Number.isFinite(updated.precio) || updated.precio < 0) return;

    // No limitar el saldo a cero: la producción puede dejar inventario teórico negativo.
    const restante = updated.cantidad - updated.gastada;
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

  const deleteInsumo = (id: string) => {
    setInsumos((prev) => prev.filter((item) => item.id !== id));
  };

  const restockInsumo = (id: string, additionalAmount: number, additionalCost: number) => {
    if (!Number.isFinite(additionalAmount) || additionalAmount <= 0) return;
    if (!Number.isFinite(additionalCost) || additionalCost < 0) return;

    const currentItem = insumos.find((item) => item.id === id);
    if (!currentItem) return;

    const purchase = createPurchaseRecord(id, additionalAmount, additionalCost, currentItem.unidad);
    setPurchases((prev) => [purchase, ...prev]);
    setInsumos((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;

        // Se acumula la cantidad física; el costo vigente corresponde a esta compra,
        // sin recalcular ni alterar los costos históricos.
        const newCantidad = item.cantidad + additionalAmount;
        const newRestante = item.restante + additionalAmount;
        const newCostoBase = additionalCost / additionalAmount;
        return {
          ...item,
          cantidad: newCantidad,
          precio: additionalCost,
          restante: newRestante,
          status: calculateInsumoStatus(newRestante, newCantidad),
          costoPorUnidadBase: newCostoBase,
        };
      })
    );
  };

  // Recetas CRUD
  const addReceta = (newRecetaData: Omit<Receta, 'id' | 'createdAt'>) => {
    const newReceta: Receta = {
      ...newRecetaData,
      id: `rec-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setRecetas((prev) => [newReceta, ...prev]);
  };

  const updateReceta = (updated: Receta) => {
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
    multiplicador: number
  ) => {
    const receta = recetas.find((r) => r.id === recetaId);
    if (!receta) return { success: false, error: 'Receta no encontrada' };

    // Validar existencias de insumos
    const faltantes: string[] = [];
    const materialesGastados: MaterialGastado[] = [];
    let costoTotalMateriales = 0;

    for (const ing of receta.ingredientes) {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;

      if (!insumo) {
        faltantes.push(`${ing.nombre} (No existe en inventario)`);
        continue;
      }

      // Convertir la cantidad requerida en la receta a la unidad base del insumo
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

    const precioVenta = receta.precioSugeridoVenta;
    const costoUnitario = unidadesReales > 0 ? costoTotalMateriales / unidadesReales : 0;
    const ingresoEsperado = unidadesReales * precioVenta;
    const gananciaEstimada = ingresoEsperado - costoTotalMateriales;

    const newLote: LoteProducto = {
      id: `lote-${Date.now()}`,
      recetaId: receta.id,
      nombre: receta.nombre,
      categoria: receta.categoria,
      imagen: receta.imagen,
      fechaElaboracion: now.toISOString(),
      fechaTexto,
      mesCarpeta,
      unidadesProducidas: unidadesReales,
      unidadesVendidas: 0,
      unidadesRestantes: unidadesReales,
      precioVenta,
      costoTotalMateriales,
      costoUnitario,
      gananciaEstimada,
      status: 'En Venta',
      materialesGastados,
      escalaUsada: escalaEtiqueta,
    };

    setLotes((prev) => [newLote, ...prev]);
    setSelectedLoteId(newLote.id);
    setActiveNavTab('ventas');

    return { success: true, lote: newLote };
  };

  // Operaciones Lotes
  const updateLote = (updated: LoteProducto) => {
    setLotes((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const deleteLote = (id: string) => {
    setLotes((prev) => prev.filter((l) => l.id !== id));
    setVentas((prev) => prev.filter((v) => v.loteId !== id));
    if (selectedLoteId === id) {
      setSelectedLoteId(null);
    }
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
  const addVenta = (newVentaData: Omit<Venta, 'id' | 'fecha' | 'fechaTexto'>) => {
    const now = new Date();
    const fechaTexto = `${now.toLocaleDateString('es-VE')} - ${now.toLocaleTimeString('es-VE', {
      hour: '2-digit',
      minute: '2-digit',
    })}`;

    const newVenta: Venta = {
      ...newVentaData,
      id: `ven-${Date.now()}`,
      fecha: now.toISOString(),
      fechaTexto,
    };

    setVentas((prev) => [newVenta, ...prev]);

    // Actualizar unidades vendidas y restantes del lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== newVentaData.loteId) return lote;
        const newVendidas = lote.unidadesVendidas + newVentaData.cantidadComprada;
        const newRestantes = Math.max(0, lote.unidadesProducidas - newVendidas);
        const newStatus = newRestantes === 0 ? 'Vendidas' : 'En Venta';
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
        };
      })
    );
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
      metodoPago?: MetodoPago;
      referenciaPago?: string;
      nota?: string;
    }
  ) => {
    setVentas((prevVentas) =>
      prevVentas.map((v) => {
        if (v.id !== ventaId) return v;

        const totalUnidades = v.cantidadComprada;
        const validPagadas = Math.max(0, Math.min(totalUnidades, updates.unidadesPagadas));
        const validSinPagar = Math.max(0, totalUnidades - validPagadas);

        const newMontoPagado = validPagadas * v.precioUnitario;
        const newMontoPendiente = validSinPagar * v.precioUnitario;

        let newStatus: VentaStatus = 'Pagado';
        if (validSinPagar === totalUnidades) {
          newStatus = 'Sin pagar';
        } else if (validSinPagar > 0) {
          newStatus = 'Debe';
        }

        // Actualizar deuda del cliente en base a la diferencia
        const diferenciaDeuda = newMontoPendiente - v.montoPendiente;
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
          unidadesPagadas: validPagadas,
          unidadesSinPagar: validSinPagar,
          montoPagado: newMontoPagado,
          montoPendiente: newMontoPendiente,
          status: newStatus,
          metodoPago: updates.metodoPago !== undefined ? updates.metodoPago : v.metodoPago,
          referenciaPago:
            updates.referenciaPago !== undefined ? updates.referenciaPago : v.referenciaPago,
          nota: updates.nota !== undefined ? updates.nota : v.nota,
        };
      })
    );
  };

  const deleteVenta = (id: string) => {
    const ventaToDelete = ventas.find((v) => v.id === id);
    if (!ventaToDelete) return;

    // Restaurar unidades al lote
    setLotes((prevLotes) =>
      prevLotes.map((lote) => {
        if (lote.id !== ventaToDelete.loteId) return lote;
        const newVendidas = Math.max(0, lote.unidadesVendidas - ventaToDelete.cantidadComprada);
        const newRestantes = lote.unidadesProducidas - newVendidas;
        return {
          ...lote,
          unidadesVendidas: newVendidas,
          unidadesRestantes: newRestantes,
          status: newRestantes > 0 ? 'En Venta' : 'Vendidas',
        };
      })
    );

    // Ajustar cliente
    setClientes((prevCli) =>
      prevCli.map((c) =>
        c.id === ventaToDelete.clienteId
          ? {
              ...c,
              totalComprado: Math.max(0, c.totalComprado - ventaToDelete.montoTotal),
              totalDeuda: Math.max(0, c.totalDeuda - ventaToDelete.montoPendiente),
            }
          : c
      )
    );

    setVentas((prev) => prev.filter((v) => v.id !== id));
  };

  // Configuraciones & Backup
  const updateConfig = (newConfig: Partial<ConfiguracionApp>) => {
    setConfig((prev) => ({ ...prev, ...newConfig }));
  };

  const resetToDefaults = () => {
    setConfig(initialConfig);
    setInsumos(initialInsumos);
    setRecetas(initialRecetas);
    setLotes(initialLotes);
    setVentas(initialVentas);
    setClientes(initialClientes);
    setPurchases([]);
    setSelectedLoteId('lote-1');
  };

  const exportDatabaseJson = (): string => {
    const data = {
      exportDate: new Date().toISOString(),
      config,
      insumos,
      recetas,
      lotes,
      ventas,
      clientes,
      purchases,
    };
    return JSON.stringify(data, null, 2);
  };

  const importDatabaseJson = (jsonString: string): boolean => {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.insumos && parsed.recetas && parsed.lotes) {
        if (parsed.config) setConfig(parsed.config);
        if (parsed.insumos) setInsumos(parsed.insumos);
        if (parsed.recetas) setRecetas(parsed.recetas);
        if (parsed.lotes) setLotes(parsed.lotes);
        if (parsed.ventas) setVentas(parsed.ventas);
        if (parsed.clientes) setClientes(parsed.clientes);
        if (Array.isArray(parsed.purchases)) setPurchases(parsed.purchases);
        return true;
      }
      return false;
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
        ventas,
        clientes,
        purchases,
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

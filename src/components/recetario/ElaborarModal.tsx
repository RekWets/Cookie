import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { Receta, EscalaReceta } from '../../types';
import {
  X,
  Flame,
  CheckCircle,
  AlertCircle,
  DollarSign,
  Package,
  Layers,
  Sparkles,
  Scale,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { convertUnit, formatDualUnit, isWeightUnit, isVolumeUnit } from '../../utils/units';

interface ElaborarModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultRecetaId?: string | null;
}

export const ElaborarModal: React.FC<ElaborarModalProps> = ({
  isOpen,
  onClose,
  defaultRecetaId,
}) => {
  const {
    recetas,
    insumos,
    clientes,
    elaborarReceta,
    executeWithAdminAuth,
    formatMoney,
    convertCurrency,
    config,
  } = useApp();

  const [recetaId, setRecetaId] = useState<string>(
    defaultRecetaId || recetas[0]?.id || ''
  );
  const [multiplicador, setMultiplicador] = useState<number>(1.0);
  const [escalaNombre, setEscalaNombre] = useState<string>('1x Estándar');
  const [unidadesObtenidas, setUnidadesObtenidas] = useState<number>(56);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [productionPurpose, setProductionPurpose] = useState<'stock' | 'customer_order'>('stock');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [deliveryDate, setDeliveryDate] = useState('');

  React.useEffect(() => {
    if (!isOpen) return;
    setProductionPurpose('stock');
    setCustomerId('');
    setCustomerName('');
    setDeliveryDate('');
    setErrorMsg(null);
  }, [isOpen]);

  // Sync default recipe
  React.useEffect(() => {
    if (defaultRecetaId) {
      setRecetaId(defaultRecetaId);
    }
  }, [defaultRecetaId]);

  const receta = useMemo(() => {
    return recetas.find((r) => r.id === recetaId) || recetas[0] || null;
  }, [recetas, recetaId]);

  const availableScales = useMemo<EscalaReceta[]>(() => {
    if (receta?.escalas?.length) return receta.escalas;
    const base = receta?.porcionesBase || 1;
    return [
      { id: 'preset-half', etiqueta: '0.5x (Mitad)', multiplicador: 0.5, porciones: Math.round(base * 0.5) },
      { id: 'preset-standard', etiqueta: '1x (Estándar)', multiplicador: 1, porciones: base },
      { id: 'preset-medium', etiqueta: '1.5x (Mediano)', multiplicador: 1.5, porciones: Math.round(base * 1.5) },
      { id: 'preset-double', etiqueta: '2x (Doble)', multiplicador: 2, porciones: base * 2 },
    ];
  }, [receta]);

  React.useEffect(() => {
    if (!receta || availableScales.length === 0) return;
    const selected = availableScales.find((scale) => scale.multiplicador === multiplicador) || availableScales[0];
    setMultiplicador(selected.multiplicador);
    setEscalaNombre(selected.etiqueta);
  }, [receta, availableScales]);

  // Update default units when recipe or multiplier changes
  React.useEffect(() => {
    if (receta) {
      setUnidadesObtenidas(Math.round(receta.porcionesBase * multiplicador));
    }
  }, [receta, multiplicador]);

  // Calculate required ingredients & check inventory
  const calculoMateriales = useMemo(() => {
    if (!receta) return {
      items: [], costoTotalBs: 0, costoTotalUSD: 0, costoTotalPrincipal: 0,
      todosDisponibles: true, todosLosInsumosRegistrados: false,
      ingresoEstimado: 0, gananciaEstimada: 0, costoUnitario: 0,
    };
    let costoTotalBs = 0;
    const items = receta.ingredientes.map((ing) => {
      const insumo = insumos.find((i) => i.id === ing.insumoId);
      const cantidadNecesaria = ing.cantidad * multiplicador;
      const stockDisponible = insumo ? insumo.restante : 0;

      // Convertir a la unidad del insumo en el inventario
      const insumoUnidad = insumo ? insumo.unidad : ing.unidad;
      const unidadCompatible = Boolean(insumo) && (ing.unidad === insumoUnidad ||
        (isWeightUnit(ing.unidad) && isWeightUnit(insumoUnidad)) ||
        (isVolumeUnit(ing.unidad) && isVolumeUnit(insumoUnidad)));
      const cantidadEnUnidadInsumo = insumo && unidadCompatible
        ? convertUnit(cantidadNecesaria, ing.unidad, insumo.unidad)
        : 0;

      const stockSuficiente = Boolean(insumo) && unidadCompatible && stockDisponible >= cantidadEnUnidadInsumo;
      const costoUnit = insumo && unidadCompatible ? insumo.costoPorUnidadBase : 0;
      const costoTotalItem = cantidadEnUnidadInsumo * costoUnit;

      costoTotalBs += costoTotalItem;

      return {
        ...ing,
        insumoEncontrado: Boolean(insumo),
        unidadCompatible,
        cantidadNecesaria,
        cantidadEnUnidadInsumo,
        insumoUnidad,
        stockDisponible,
        stockSuficiente,
        costoTotalItem,
      };
    });

    const costoTotalPrincipal = costoTotalBs;
    const costoTotalUSD = config.monedaPrincipal === '$' ? costoTotalPrincipal : convertCurrency(costoTotalPrincipal, 'Bs', '$');
    const costoTotalEnBs = config.monedaPrincipal === 'Bs' ? costoTotalPrincipal : convertCurrency(costoTotalPrincipal, '$', 'Bs');
    const todosDisponibles = items.every((i) => i.stockSuficiente);
    const todosLosInsumosRegistrados = items.every((i) => i.insumoEncontrado && i.unidadCompatible);

    const precioVentaPrincipal = receta.precioSugeridoVentaUsd !== undefined
      ? (config.monedaPrincipal === '$' ? receta.precioSugeridoVentaUsd : receta.precioSugeridoVentaUsd * config.tasaCambioBsUSD)
      : receta.precioSugeridoVenta;
    const ingresoEstimado = unidadesObtenidas * precioVentaPrincipal;
    const gananciaEstimada = ingresoEstimado - costoTotalPrincipal;
    const costoUnitario = unidadesObtenidas > 0 ? costoTotalPrincipal / unidadesObtenidas : 0;

    return {
      items,
      costoTotalBs: costoTotalEnBs,
      costoTotalUSD,
      costoTotalPrincipal,
      todosDisponibles,
      todosLosInsumosRegistrados,
      ingresoEstimado,
      gananciaEstimada,
      costoUnitario,
    };
  }, [receta, multiplicador, insumos, unidadesObtenidas, convertCurrency, config.monedaPrincipal]);

  if (!isOpen || !receta) return null;

  const handleConfirmar = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (unidadesObtenidas <= 0) {
      setErrorMsg('Por favor especifica una cantidad válida de unidades obtenidas.');
      return;
    }

    if (!calculoMateriales.todosLosInsumosRegistrados) {
      setErrorMsg('La receta contiene insumos inexistentes o unidades incompatibles. Corrige la receta antes de elaborar.');
      return;
    }
    if (productionPurpose === 'customer_order' && !customerName.trim()) {
      setErrorMsg('Indica el nombre del cliente para registrar este encargo.');
      return;
    }

    executeWithAdminAuth(() => {
      const result = elaborarReceta(
        receta.id,
        unidadesObtenidas,
        escalaNombre,
        multiplicador,
        {
          purpose: productionPurpose,
          customerId: customerId || null,
          customerName: customerName.trim() || null,
          deliveryDate: deliveryDate || null,
        }
      );

      if (!result.success) {
        setErrorMsg(result.error || 'Ocurrió un error al procesar la elaboración');
        return;
      }

      // Celebratory confetti
      confetti({
        particleCount: 60,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#D97706', '#3E2010', '#16A34A'],
      });

      onClose();
    }, `confirmar la elaboración de ${unidadesObtenidas}x ${receta.nombre} y descontar insumos del inventario`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="w-full max-w-2xl bg-white dark:bg-[#1E1714] rounded-2xl shadow-2xl border border-[#3E2010]/20 dark:border-[#52301A] overflow-hidden my-6">
        {/* Header */}
        <div className="bg-[#3E2010] text-[#FBF9F6] px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-[#592D16] rounded-lg">
              <Flame className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <h3 className="font-display font-bold text-sm sm:text-base">
                Confirmar Elaboración / Hornear Producto
              </h3>
              <p className="text-[11px] text-[#D8B490]">
                Descuento de insumos y registro del lote producido
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-[#D8B490] hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirmar} className="p-6 space-y-5">
          {/* Receta Selector & Info */}
          <div className="flex items-center gap-4 p-3 bg-[#F8F6F2] dark:bg-[#261C18] rounded-xl border border-[#3E2010]/10">
            <img
              src={receta.imagen}
              alt={receta.nombre}
              className="w-14 h-14 rounded-xl object-cover ring-1 ring-[#3E2010]/20 shrink-0"
            />
            <div className="flex-1 min-w-0">
              <label className="text-[10px] font-semibold text-[#8C6D58] uppercase">
                Seleccionar Receta:
              </label>
              <select
                value={recetaId}
                onChange={(e) => setRecetaId(e.target.value)}
                className="w-full py-1 px-2 mt-0.5 bg-white dark:bg-[#1E1714] border border-[#3E2010]/20 rounded-lg text-xs font-semibold text-[#2C1810] dark:text-[#F1EAE4]"
              >
                {recetas.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nombre} ({r.categoria})
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2 mt-1 text-[11px] text-[#8C6D58]">
                <span>Base: {receta.porcionesBase} porciones</span>
                <span>•</span>
                <span>Precio venta: {formatMoney(receta.precioSugeridoVentaUsd ?? (config.monedaPrincipal === '$' ? receta.precioSugeridoVenta : receta.precioSugeridoVenta / Math.max(config.tasaCambioBsUSD, 0.000001)), '$')}</span>
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-[#3E2010]/15 bg-[#F8F6F2] p-3 dark:bg-[#261C18]">
            <label className="block text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Destino de esta producción</label>
            <select value={productionPurpose} onChange={(e) => setProductionPurpose(e.target.value as 'stock' | 'customer_order')} className="w-full rounded-lg border border-[#3E2010]/20 bg-white px-3 py-2 text-xs dark:bg-[#1E1714]">
              <option value="stock">Producción para inventario / venta general</option>
              <option value="customer_order">Producción por encargo para un cliente</option>
            </select>
            {productionPurpose === 'customer_order' && (
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-[#8C6D58]">Cliente existente (opcional)</label>
                  <select value={customerId} onChange={(e) => {
                    const id = e.target.value;
                    setCustomerId(id);
                    const selected = clientes.find((client) => client.id === id);
                    if (selected) setCustomerName(selected.nombre);
                    else setCustomerName('');
                  }} className="w-full rounded-lg border border-[#3E2010]/20 bg-white px-2 py-2 text-xs dark:bg-[#1E1714]">
                    <option value="">Escribir nombre manualmente</option>
                    {clientes.map((client) => <option key={client.id} value={client.id}>{client.nombre}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-semibold text-[#8C6D58]">Nombre del cliente</label>
                  <input required value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Nombre de quien encargó" className="w-full rounded-lg border border-[#3E2010]/20 bg-white px-2 py-2 text-xs dark:bg-[#1E1714]" />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-[10px] font-semibold text-[#8C6D58]">Fecha de entrega (opcional)</label>
                  <input type="date" value={deliveryDate} onChange={(e) => setDeliveryDate(e.target.value)} className="w-full rounded-lg border border-[#3E2010]/20 bg-white px-2 py-2 text-xs dark:bg-[#1E1714]" />
                </div>
              </div>
            )}
          </div>

          {/* Escala & Multiplicador */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
              Tamaño de Batch / Multiplicador:
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {availableScales.map((scale) => (
                <button
                  type="button"
                  key={scale.id}
                  onClick={() => {
                    setMultiplicador(scale.multiplicador);
                    setEscalaNombre(scale.etiqueta);
                  }}
                  className={`py-2 px-2 rounded-xl text-xs font-medium border transition-all ${
                    multiplicador === scale.multiplicador
                      ? 'bg-[#3E2010] text-white border-[#3E2010] shadow-xs'
                      : 'bg-white dark:bg-[#261C18] text-[#5C3D2E] dark:text-[#C5A898] border-[#3E2010]/15 hover:bg-[#F8F6F2]'
                  }`}
                >
                  {scale.etiqueta}
                  <span className="block text-[9px] opacity-70">{scale.porciones} porciones teóricas</span>
                </button>
              ))}
            </div>
          </div>

          {/* Cantidad final que salieron del horno (Prompt requirement) */}
          <div className="space-y-1.5 bg-[#FFFBEB] dark:bg-[#2D2416] p-4 rounded-xl border border-amber-200 dark:border-amber-900/50">
            <label className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
              <Package className="w-4 h-4 text-amber-700" />
              <span>¿Qué cantidad de producto salieron finalmente del horno?</span>
            </label>
            <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
              Ingresa el número real de porciones, unidades o piezas listas para vender.
            </p>
            <div className="flex items-center gap-3 pt-1">
              <input
                type="number"
                min={1}
                required
                value={unidadesObtenidas}
                onChange={(e) => setUnidadesObtenidas(parseInt(e.target.value) || 1)}
                className="w-32 py-2 px-3 text-base font-mono font-bold bg-white dark:bg-[#1E1714] border border-amber-300 dark:border-amber-800 rounded-xl outline-none focus:ring-2 focus:ring-amber-500 text-center"
              />
              <span className="text-xs font-medium text-amber-900 dark:text-amber-200">
                unidades / porciones listas para venta
              </span>
            </div>
          </div>

          {/* Insumos a descontar del inventario */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-[#2C1810] dark:text-[#F1EAE4]">
              Materiales e Insumos a descontar del Inventario:
            </h4>
            <div className="overflow-x-auto rounded-xl border border-[#3E2010]/15 max-h-44 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-[#3E2010] text-[#FBF9F6]">
                    <th className="py-2 px-3 font-medium">Insumo</th>
                    <th className="py-2 px-3 font-medium text-center">Gasto</th>
                    <th className="py-2 px-3 font-medium text-center">Disponible</th>
                    <th className="py-2 px-3 font-medium text-right">Costo ({config.monedaPrincipal})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#3E2010]/10">
                  {calculoMateriales.items.map((item, idx) => {
                    const gastoDual = formatDualUnit(item.cantidadNecesaria, item.unidad);
                    const dispDual = formatDualUnit(item.stockDisponible, item.insumoUnidad);

                    return (
                      <tr
                        key={idx}
                        className={!item.stockSuficiente ? 'bg-red-50 dark:bg-red-950/20' : ''}
                      >
                        <td className="py-2.5 px-3 font-medium text-[#2C1810] dark:text-[#F1EAE4]">
                          <div>{item.nombre}</div>
                          {!item.insumoEncontrado ? (
                            <span className="block text-[10px] font-semibold text-red-600">Insumo no encontrado en inventario</span>
                          ) : !item.unidadCompatible ? (
                            <span className="block text-[10px] font-semibold text-red-600">Unidad incompatible; no se realiza conversión entre dimensiones</span>
                          ) : item.insumoUnidad !== item.unidad ? (
                            <span className="text-[10px] text-[#8C6D58] font-mono block">(Deduce {item.cantidadEnUnidadInsumo.toFixed(2)} {item.insumoUnidad} de inventario)</span>
                          ) : null}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono">
                          <div className="font-semibold">{gastoDual.primary}</div>
                          {gastoDual.secondary && (
                            <span className="text-[10px] text-[#8C6D58] block">
                              ({gastoDual.secondary})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono">
                          <span
                            className={
                              item.stockSuficiente
                                ? 'text-emerald-700 font-semibold'
                                : 'text-red-600 font-bold'
                            }
                          >
                            {dispDual.primary}
                          </span>
                          {dispDual.secondary && (
                            <span className="text-[10px] text-[#8C6D58] block">
                              ({dispDual.secondary})
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-medium">
                          {item.costoTotalItem.toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {!calculoMateriales.todosLosInsumosRegistrados && (
            <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
              Hay ingredientes que no se pueden asociar a un insumo válido o tienen unidades incompatibles. Corrige la receta antes de producir.
            </div>
          )}
          {!calculoMateriales.todosDisponibles && calculoMateriales.todosLosInsumosRegistrados && (
            <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
              Hay insumos con existencia teórica insuficiente. Puedes registrar la producción igualmente; el saldo del inventario quedará negativo hasta que registres una compra o un ajuste físico.
            </div>
          )}

          {/* Resumen de Costo y Ganancia */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3.5 bg-[#F6EFE9] dark:bg-[#2A1F1B] rounded-xl border border-[#3E2010]/15">
            <div>
              <span className="text-[10px] text-[#7A5B49] block">Total Costo (Bs):</span>
              <span className="font-mono text-sm font-bold text-[#2C1810] dark:text-[#F1EAE4]">
                {calculoMateriales.costoTotalBs.toFixed(2)} Bs
              </span>
            </div>
            <div>
              <span className="text-[10px] text-emerald-800 dark:text-emerald-400 font-medium block">
                Total Costo en $:
              </span>
              <span className="font-mono text-sm font-bold text-emerald-800 dark:text-emerald-400">
                $ {calculoMateriales.costoTotalUSD.toFixed(2)}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-[#7A5B49] block">Costo por Unidad:</span>
              <span className="font-mono text-sm font-bold text-[#2C1810] dark:text-[#F1EAE4]">
                {calculoMateriales.costoUnitario.toFixed(2)} {config.monedaPrincipal}
              </span>
            </div>
            <div>
              <span className="text-[10px] text-emerald-800 dark:text-emerald-400 font-medium block">
                Ganancia Estimada:
              </span>
              <span className="font-mono text-sm font-bold text-emerald-800 dark:text-emerald-400">
                {calculoMateriales.gananciaEstimada.toFixed(2)} {config.monedaPrincipal}
              </span>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-xl flex items-center gap-2 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#3E2010]/10">
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-4 text-xs font-medium text-[#6B4B38] bg-[#F1ECE4] rounded-xl hover:bg-[#E7DFD4]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!calculoMateriales.todosLosInsumosRegistrados}
              className={`py-2.5 px-6 text-xs font-semibold text-white rounded-xl shadow-xs flex items-center gap-1.5 transition-all ${
                calculoMateriales.todosLosInsumosRegistrados
                  ? 'bg-[#3E2010] hover:bg-[#28150A] active:scale-95'
                  : 'bg-gray-400 cursor-not-allowed'
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              <span>Confirmar y Registrar Producción</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

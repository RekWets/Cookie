import React, { useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import { Package, Calendar, Flame, DollarSign, Layers, Plus, Clock, Trash2, RefreshCw } from 'lucide-react';

interface ProductosViewProps {
  onOpenElaborarModal: () => void;
}

export const ProductosView: React.FC<ProductosViewProps> = ({ onOpenElaborarModal }) => {
  const { lotes, productionRecords, setActiveNavTab, setSelectedLoteId, formatMoney, markProductionRecordWasted, releaseProductionRecord, executeWithAdminAuth } = useApp();

  const unitStats = useMemo(() => ({
    available: productionRecords.filter((record) => record.status === 'available').length,
    reserved: productionRecords.filter((record) => record.status === 'reserved').length,
    sold: productionRecords.filter((record) => record.status === 'sold').length,
    wasted: productionRecords.filter((record) => record.status === 'wasted').length,
  }), [productionRecords]);

  const handleWaste = (id: string, productName: string) => {
    const reason = window.prompt(`Motivo de la merma de «${productName}»:`);
    if (!reason?.trim()) return;
    executeWithAdminAuth(() => {
      const result = markProductionRecordWasted(id, reason);
      if (!result.success) window.alert(result.error || 'No se pudo registrar la merma.');
    }, `registrar merma de ${productName}`);
  };

  const handleRelease = (id: string, productName: string) => {
    if (!window.confirm(`¿Habilitar «${productName}» para registrar la venta al cliente del encargo?`)) return;
    executeWithAdminAuth(() => {
      const result = releaseProductionRecord(id);
      if (!result.success) window.alert(result.error || 'No se pudo liberar la unidad.');
    }, `liberar del encargo ${productName}`);
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 space-y-6 bg-[#FBF9F6] dark:bg-[#150F0D]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#2C1810] dark:text-[#F1EAE4]">
            Productos Terminados
          </h1>
          <p className="text-xs text-[#8C6D58] dark:text-[#A0816E] mt-1">
            Control individual de cada unidad producida, encargos, ventas y mermas.
          </p>
        </div>
        <button
          onClick={onOpenElaborarModal}
          className="px-4 py-2.5 rounded-xl bg-[#3E2010] hover:bg-[#28150A] text-white text-xs font-semibold shadow-xs flex items-center justify-center gap-2 transition-all self-start sm:self-auto"
        >
          <Flame className="w-4 h-4 text-amber-400" />
          <span>+ Hornear Nuevo Lote</span>
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Disponibles', value: unitStats.available, detail: 'Listos para vender' },
          { label: 'Reservados', value: unitStats.reserved, detail: 'Asignados a encargos' },
          { label: 'Vendidos', value: unitStats.sold, detail: 'Unidades registradas' },
          { label: 'Mermas', value: unitStats.wasted, detail: 'Unidades descartadas' },
        ].map((stat) => (
          <div key={stat.label} className="rounded-2xl border border-[#3E2010]/15 bg-white p-3 dark:border-[#38261E] dark:bg-[#1E1613]">
            <span className="text-[10px] text-[#8C6D58]">{stat.label}</span>
            <strong className="mt-1 block font-mono text-xl text-[#2C1810] dark:text-[#F1EAE4]">{stat.value}</strong>
            <span className="text-[9px] text-[#8C6D58]">{stat.detail}</span>
          </div>
        ))}
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#2C1810] dark:text-[#F1EAE4]">Unidades individuales</h2>
          <p className="text-[11px] text-[#8C6D58]">Cada producto terminado tiene un identificador propio y conserva el costo de su elaboración.</p>
        </div>
        {productionRecords.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#3E2010]/20 bg-white p-8 text-center text-xs text-[#8C6D58] dark:bg-[#1E1613]">
            Las próximas elaboraciones aparecerán aquí desglosadas por unidad. Los lotes anteriores se mantienen en el resumen histórico.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {productionRecords.map((record) => {
              const statusLabel = record.status === 'available' ? 'Disponible' : record.status === 'reserved' ? 'Reservado' : record.status === 'sold' ? 'Vendido' : 'Merma';
              const statusClass = record.status === 'available' ? 'bg-emerald-50 text-emerald-800' : record.status === 'reserved' ? 'bg-amber-50 text-amber-800' : record.status === 'sold' ? 'bg-blue-50 text-blue-800' : 'bg-red-50 text-red-800';
              return (
                <div key={record.id} className="space-y-3 rounded-2xl border border-[#3E2010]/15 bg-white p-4 shadow-2xs dark:border-[#38261E] dark:bg-[#1E1613]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-sm font-bold text-[#2C1810] dark:text-[#F1EAE4]">{record.productName}</h3>
                      <p className="mt-1 font-mono text-[10px] text-[#8C6D58]">ID: {record.id.slice(-8).toUpperCase()}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ${statusClass}`}>{statusLabel}</span>
                  </div>
                  <div className="space-y-1 text-[10px] text-[#8C6D58]">
                    <p><Clock className="mr-1 inline h-3 w-3" />{new Date(record.createdAt || '').toLocaleString('es-VE')}</p>
                    <p><Layers className="mr-1 inline h-3 w-3" />Lote: {record.batchId.slice(-8).toUpperCase()}</p>
                    {record.purpose === 'customer_order' && <p className="font-semibold text-amber-800 dark:text-amber-300">Encargo: {record.customerNameSnapshot || 'Cliente sin nombre'}</p>}
                    {record.deliveryDate && <p>Entrega: {record.deliveryDate}</p>}
                    {record.wasteReason && <p className="text-red-600">Merma: {record.wasteReason}</p>}
                  </div>
                  <div className="flex items-center justify-between border-t border-[#3E2010]/10 pt-2">
                    <span className="text-[10px] text-[#8C6D58]">Costo unitario</span>
                    <strong className="font-mono text-xs text-[#2C1810] dark:text-[#E8C39E]">{formatMoney(record.totalCostUsd, '$')}</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] text-[#8C6D58]">Precio de venta (USD)</span>
                    <strong className="font-mono text-xs text-[#2C1810] dark:text-[#E8C39E]">{formatMoney(record.salePriceUsd ?? 0, '$')}</strong>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    {record.status === 'reserved' && <button onClick={() => handleRelease(record.id, record.productName)} className="inline-flex items-center gap-1 rounded-lg border border-amber-300 px-2.5 py-1.5 text-[10px] font-semibold text-amber-800"><RefreshCw className="h-3 w-3" />Habilitar venta</button>}
                    {(record.status === 'available' || record.status === 'reserved') && <button onClick={() => handleWaste(record.id, record.productName)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-[10px] font-semibold text-red-600"><Trash2 className="h-3 w-3" />Registrar merma</button>}
                    {record.status === 'available' && <button onClick={() => { setSelectedLoteId(record.batchId); setActiveNavTab('ventas'); }} className="rounded-lg bg-[#3E2010] px-2.5 py-1.5 text-[10px] font-semibold text-white">Ir a ventas</button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#2C1810] dark:text-[#F1EAE4]">Resumen por lotes</h2>
          <p className="text-[11px] text-[#8C6D58]">Vista agrupada de elaboraciones anteriores y cantidades históricas.</p>
        </div>
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {lotes.map((lote) => {
          const isAgotado = lote.unidadesRestantes === 0;

          return (
            <div
              key={lote.id}
              className="bg-white dark:bg-[#1E1613] rounded-2xl border border-[#3E2010]/15 dark:border-[#38261E] overflow-hidden p-4 flex flex-col justify-between space-y-4 shadow-2xs hover:shadow-xs transition-shadow"
            >
              <div className="flex items-center gap-3">
                <img
                  src={lote.imagen}
                  alt={lote.nombre}
                  className="w-16 h-16 rounded-xl object-cover ring-1 ring-[#3E2010]/15 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        lote.status === 'En Venta'
                          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                      }`}
                    >
                      ● {lote.status}
                    </span>
                    <span className="text-[10px] text-[#8C6D58]">{lote.categoria}</span>
                  </div>
                  <h3 className="font-display font-bold text-sm text-[#2C1810] dark:text-[#F1EAE4] truncate mt-1">
                    {lote.nombre}
                  </h3>
                  <p className="text-[11px] text-[#8C6D58] flex items-center gap-1 mt-0.5">
                    <Calendar className="w-3 h-3" />
                    {lote.fechaTexto}
                  </p>
                </div>
              </div>

              {/* Stats strip */}
              <div className="grid grid-cols-4 gap-2 p-2.5 bg-[#F8F6F2] dark:bg-[#261C18] rounded-xl text-center">
                <div>
                  <span className="text-[10px] text-[#7A5B49] block">Producidas:</span>
                  <span className="font-mono text-xs font-bold text-[#2C1810] dark:text-[#F1EAE4]">
                    {lote.unidadesProducidas}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[#7A5B49] block">Vendidas:</span>
                  <span className="font-mono text-xs font-bold text-emerald-700">
                    {lote.unidadesVendidas}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[#7A5B49] block">Reservadas:</span>
                  <span className="font-mono text-xs font-bold text-amber-700">
                    {lote.unidadesReservadas ?? 0}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[#7A5B49] block">Restantes:</span>
                  <span
                    className={`font-mono text-xs font-bold ${
                      isAgotado ? 'text-red-600' : 'text-[#2C1810] dark:text-[#F1EAE4]'
                    }`}
                  >
                    {lote.unidadesRestantes}
                  </span>
                </div>
              </div>

              {/* Price & Action */}
              <div className="flex items-center justify-between pt-1">
                <div>
                  <span className="text-[10px] text-[#8C6D58] block">Precio de venta:</span>
                  <span className="font-mono text-sm font-bold text-[#3E2010] dark:text-[#E8C39E]">
                    {formatMoney(lote.precioVenta)}
                  </span>
                </div>
                <button
                  onClick={() => {
                    setSelectedLoteId(lote.id);
                    setActiveNavTab('ventas');
                  }}
                  className="py-2 px-3.5 bg-[#3E2010] text-white rounded-xl text-xs font-semibold hover:bg-[#28150A] transition-all shadow-xs"
                >
                  Gestionar en Ventas →
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
)}</strong>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    {record.status === 'reserved' && <button onClick={() => handleRelease(record.id, record.productName)} className="inline-flex items-center gap-1 rounded-lg border border-amber-300 px-2.5 py-1.5 text-[10px] font-semibold text-amber-800"><RefreshCw className="h-3 w-3" />Habilitar venta</button>}
                    {(record.status === 'available' || record.status === 'reserved') && <button onClick={() => handleWaste(record.id, record.productName)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-[10px] font-semibold text-red-600"><Trash2 className="h-3 w-3" />Registrar merma</button>}
                    {record.status === 'available' && <button onClick={() => { setSelectedLoteId(record.batchId); setActiveNavTab('ventas'); }} className="rounded-lg bg-[#3E2010] px-2.5 py-1.5 text-[10px] font-semibold text-white">Ir a ventas</button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#2C1810] dark:text-[#F1EAE4]">Resumen por lotes</h2>
          <p className="text-[11px] text-[#8C6D58]">Vista agrupada de elaboraciones anteriores y cantidades históricas.</p>
        </div>
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {lotes.map((lote) => {
          const isAgotado = lote.unidadesRestantes === 0;

          return (
            <div
              key={lote.id}
              className="bg-white dark:bg-[#1E1613] rounded-2xl border border-[#3E2010]/15 dark:border-[#38261E] overflow-hidden p-4 flex flex-col justify-between space-y-4 shadow-2xs hover:shadow-xs transition-shadow"
            >
              <div className="flex items-center gap-3">
                <img
                  src={lote.imagen}
                  alt={lote.nombre}
                  className="w-16 h-16 rounded-xl object-cover ring-1 ring-[#3E2010]/15 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                        lote.status === 'En Venta'
                          ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                      }`}
                    >
                      ● {lote.status}
                    </span>
                    <span className="text-[10px] text-[#8C6D58]">{lote.categoria}</span>
                  </div>
                  <h3 className="font-display font-bold text-sm text-[#2C1810] dark:text-[#F1EAE4] truncate mt-1">
                    {lote.nombre}
                  </h3>
                  <p className="text-[11px] text-[#8C6D58] flex items-center gap-1 mt-0.5">
                    <Calendar className="w-3 h-3" />
                    {lote.fechaTexto}
                  </p>
                </div>
              </div>

              {/* Stats strip */}
              <div className="grid grid-cols-4 gap-2 p-2.5 bg-[#F8F6F2] dark:bg-[#261C18] rounded-xl text-center">
                <div>
                  <span className="text-[10px] text-[#7A5B49] block">Producidas:</span>
                  <span className="font-mono text-xs font-bold text-[#2C1810] dark:text-[#F1EAE4]">
                    {lote.unidadesProducidas}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[#7A5B49] block">Vendidas:</span>
                  <span className="font-mono text-xs font-bold text-emerald-700">
                    {lote.unidadesVendidas}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[#7A5B49] block">Reservadas:</span>
                  <span className="font-mono text-xs font-bold text-amber-700">
                    {lote.unidadesReservadas ?? 0}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-[#7A5B49] block">Restantes:</span>
                  <span
                    className={`font-mono text-xs font-bold ${
                      isAgotado ? 'text-red-600' : 'text-[#2C1810] dark:text-[#F1EAE4]'
                    }`}
                  >
                    {lote.unidadesRestantes}
                  </span>
                </div>
              </div>

              {/* Price & Action */}
              <div className="flex items-center justify-between pt-1">
                <div>
                  <span className="text-[10px] text-[#8C6D58] block">Precio de venta:</span>
                  <span className="font-mono text-sm font-bold text-[#3E2010] dark:text-[#E8C39E]">
                    {formatMoney(lote.precioVenta)}
                  </span>
                </div>
                <button
                  onClick={() => {
                    setSelectedLoteId(lote.id);
                    setActiveNavTab('ventas');
                  }}
                  className="py-2 px-3.5 bg-[#3E2010] text-white rounded-xl text-xs font-semibold hover:bg-[#28150A] transition-all shadow-xs"
                >
                  Gestionar en Ventas →
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

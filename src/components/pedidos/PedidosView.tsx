import React, { useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, PackageCheck, Search, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export const PedidosView: React.FC = () => {
  const { productionRecords, setSelectedLoteId, setActiveNavTab, releaseProductionRecord, markProductionRecordWasted, executeWithAdminAuth, formatMoney } = useApp();
  const [search, setSearch] = useState('');
  const orders = useMemo(() => productionRecords
    .filter((record) => record.purpose === 'customer_order')
    .filter((record) => {
      const term = search.trim().toLocaleLowerCase();
      return !term || record.productName.toLocaleLowerCase().includes(term) || (record.customerNameSnapshot || '').toLocaleLowerCase().includes(term) || record.id.toLocaleLowerCase().includes(term);
    })
    .sort((a,b) => (a.deliveryDate || '9999-12-31').localeCompare(b.deliveryDate || '9999-12-31')),
  [productionRecords, search]);

  const stats = {
    reserved: orders.filter((record) => record.status === 'reserved').length,
    ready: orders.filter((record) => record.status === 'available').length,
    delivered: orders.filter((record) => record.status === 'sold').length,
    wasted: orders.filter((record) => record.status === 'wasted').length,
  };

  const enableSale = (id: string, productName: string) => {
    if (!window.confirm(`¿Habilitar «${productName}» para registrar la venta al cliente asignado?`)) return;
    executeWithAdminAuth(() => {
      const result = releaseProductionRecord(id);
      if (!result.success) window.alert(result.error || 'No se pudo habilitar la unidad.');
    }, 'habilitar unidad de encargo para venta');
  };

  const waste = (id: string, productName: string) => {
    const reason = window.prompt(`Motivo de la merma de «${productName}»:`);
    if (!reason?.trim()) return;
    executeWithAdminAuth(() => {
      const result = markProductionRecordWasted(id, reason);
      if (!result.success) window.alert(result.error || 'No se pudo registrar la merma.');
    }, 'registrar merma de encargo');
  };

  const goToSale = (batchId: string) => {
    setSelectedLoteId(batchId);
    setActiveNavTab('ventas');
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-[#2C1810] dark:text-[#F1EAE4]">Pedidos y encargos</h1>
        <p className="mt-1 text-xs text-[#8C6D58]">Unidades producidas para clientes, con su identificador, fecha de entrega y estado individual.</p>
      </header>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          {label:'Reservados',value:stats.reserved},
          {label:'Listos para venta',value:stats.ready},
          {label:'Vendidos / entregados',value:stats.delivered},
          {label:'Mermas',value:stats.wasted},
        ].map((item)=><div key={item.label} className="rounded-2xl border border-[#3E2010]/15 bg-white p-3 dark:bg-[#1E1613]"><span className="text-[10px] text-[#8C6D58]">{item.label}</span><strong className="mt-1 block font-mono text-xl">{item.value}</strong></div>)}
      </div>

      <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8C6D58]" /><input value={search} onChange={(e)=>setSearch(e.target.value)} placeholder="Buscar por producto, cliente o ID..." className="w-full rounded-xl border border-[#3E2010]/15 bg-white py-2.5 pl-9 pr-3 text-xs dark:bg-[#1E1613]" /></div>

      <section className="space-y-3">
        {orders.length===0 ? <div className="rounded-2xl border border-dashed border-[#3E2010]/20 p-8 text-center text-xs text-[#8C6D58]">No hay pedidos que coincidan con la búsqueda.</div> : orders.map((record)=>(
          <article key={record.id} className="space-y-3 rounded-2xl border border-[#3E2010]/15 bg-white p-4 dark:bg-[#1E1613]">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><h2 className="font-bold text-sm">{record.productName}</h2><p className="mt-1 text-[10px] text-[#8C6D58]">Cliente: {record.customerNameSnapshot || 'Sin nombre'} · ID {record.id.slice(-8).toUpperCase()}</p></div>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${record.status==='reserved'?'bg-amber-50 text-amber-800':record.status==='available'?'bg-emerald-50 text-emerald-800':record.status==='sold'?'bg-blue-50 text-blue-800':'bg-red-50 text-red-800'}`}>{record.status==='reserved'?'Reservado':record.status==='available'?'Listo para venta':record.status==='sold'?'Vendido / entregado':'Merma'}</span>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-[10px] text-[#8C6D58]"><span><CalendarDays className="mr-1 inline h-3 w-3" />Entrega: {record.deliveryDate || 'Sin fecha'}</span><span><PackageCheck className="mr-1 inline h-3 w-3" />Costo: {formatMoney(record.totalCostUsd, '$')}</span><span>Lote: {record.batchId.slice(-8).toUpperCase()}</span></div>
            {record.wasteReason && <p className="text-[10px] text-red-600">Motivo de merma: {record.wasteReason}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              {record.status==='reserved' && <button onClick={()=>enableSale(record.id,record.productName)} className="rounded-lg border border-amber-300 px-3 py-1.5 text-[10px] font-semibold text-amber-800">Habilitar venta</button>}
              {record.status==='available' && <button onClick={()=>goToSale(record.batchId)} className="inline-flex items-center gap-1 rounded-lg bg-[#3E2010] px-3 py-1.5 text-[10px] font-semibold text-white"><CheckCircle2 className="h-3 w-3" />Registrar venta</button>}
              {(record.status==='reserved'||record.status==='available') && <button onClick={()=>waste(record.id,record.productName)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-[10px] text-red-600"><Trash2 className="h-3 w-3" />Merma</button>}
            </div>
          </article>
        ))}
      </section>
    </div>
  );
};

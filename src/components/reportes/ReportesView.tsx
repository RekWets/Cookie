import React,{useMemo,useState} from 'react';
import {BarChart3,CalendarRange} from 'lucide-react';
import {useApp} from '../../context/AppContext';

export const ReportesView:React.FC=()=>{
 const {lotes,ventas,expenses,payments,config,formatMoney}=useApp();
 const today=new Date().toLocaleDateString('en-CA');
 const monthStart=new Date(new Date().getFullYear(),new Date().getMonth(),1).toLocaleDateString('en-CA');
 const [from,setFrom]=useState(monthStart),[to,setTo]=useState(today);
 const inRange=(value:string)=>{const day=(value||'').slice(0,10);return day>=from&&day<=to;};
 const rows=useMemo(()=>lotes.map(lote=>{
   const allBatchSales=ventas.filter(v=>v.loteId===lote.id);
   const batchSales=allBatchSales.filter(v=>inRange(v.fecha));
   const batchSaleIds=new Set(allBatchSales.map(v=>v.id));
   const allBatchPayments=payments.filter(p=>batchSaleIds.has(p.saleId));
   const batchPayments=allBatchPayments.filter(p=>inRange(p.paidAt));
   const allBatchExpenses=expenses.filter(e=>e.batchId===lote.id);
   const batchExpenses=allBatchExpenses.filter(e=>inRange(e.occurredAt));
   const unitsSold=batchSales.reduce((s,v)=>s+v.cantidadComprada,0);
   const revenue=batchSales.reduce((s,v)=>s+v.montoTotal,0);
   const documentedCollections=batchPayments.reduce((s,p)=>s+(config.monedaPrincipal==='$'?p.amountUsd:p.amountBs),0);
   const legacyCollections=batchSales.reduce((sum,sale)=>{
     const recordedUnits=allBatchPayments.filter(payment=>payment.saleId===sale.id).reduce((count,payment)=>count+payment.unitCount,0);
     const unrecordedUnits=Math.max(0,sale.unidadesPagadas-recordedUnits);
     return sum+unrecordedUnits*sale.precioUnitario;
   },0);
   const collections=documentedCollections+legacyCollections;
   const receivables=batchSales.reduce((s,v)=>s+v.montoPendiente,0);
   const materialCostPerUnit=lote.unidadesProducidas>0?lote.costoTotalMateriales/lote.unidadesProducidas:0;
   const materialCostSold=materialCostPerUnit*unitsSold;
   const expenseMain=batchExpenses.reduce((sum,expense)=>sum+(config.monedaPrincipal==='$'?expense.amountUsd:expense.amountBs),0);
   const allBatchExpenseMain=allBatchExpenses.reduce((sum,expense)=>sum+(config.monedaPrincipal==='$'?expense.amountUsd:expense.amountBs),0);
   const expenseCostSold=lote.unidadesProducidas>0?allBatchExpenseMain/lote.unidadesProducidas*unitsSold:0;
   const produced=inRange(lote.fechaElaboracion)?lote.unidadesProducidas:0;
   return {lote,produced,unitsSold,revenue,collections,receivables,materialCostSold,expenseMain,expenseCostSold,profit:revenue-materialCostSold-expenseCostSold,hasActivity:produced>0||unitsSold>0||batchPayments.length>0||batchExpenses.length>0};
 }).filter(row=>row.hasActivity),[lotes,ventas,expenses,payments,from,to,config.monedaPrincipal]);
 const totals=useMemo(()=>rows.reduce((a,r)=>({
   produced:a.produced+r.produced,
   sold:a.sold+r.unitsSold,
   revenue:a.revenue+r.revenue,
   collections:a.collections+r.collections,
   receivables:a.receivables+r.receivables,
   materialCost:a.materialCost+r.materialCostSold,
   expenses:a.expenses+r.expenseMain,
   profit:a.profit+r.profit,
 }),{produced:0,sold:0,revenue:0,collections:0,receivables:0,materialCost:0,expenses:0,profit:0}),[rows]);
 return <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
  <header><h1 className="font-display text-2xl font-bold">Reportes y resultados</h1><p className="mt-1 text-xs text-[#8C6D58]">Producción, ventas, cobros reales, cuentas por cobrar, costos y gastos se muestran por separado.</p></header>
  <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-3 dark:bg-[#1E1613]"><CalendarRange className="h-4 w-4 text-[#8C6D58]"/><label className="text-[10px]">Desde<input type="date" value={from} onChange={e=>setFrom(e.target.value)} className="mt-1 block rounded-lg border bg-[#FBF9F6] p-2 text-xs dark:bg-[#261C18]"/></label><label className="text-[10px]">Hasta<input type="date" value={to} onChange={e=>setTo(e.target.value)} className="mt-1 block rounded-lg border bg-[#FBF9F6] p-2 text-xs dark:bg-[#261C18]"/></label></div>
  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
   {[
    ['Unidades producidas',totals.produced,'Producción'],
    ['Unidades vendidas',totals.sold,'Ventas'],
    ['Ventas registradas',formatMoney(totals.revenue),'Ingresos por ventas'],
    ['Cobros recibidos',formatMoney(totals.collections),'Dinero efectivamente cobrado'],
    ['Cuentas por cobrar',formatMoney(totals.receivables),'Saldo pendiente'],
    ['Costo de insumos vendidos',formatMoney(totals.materialCost),'Costo atribuible a unidades vendidas'],
    ['Gastos imputados',formatMoney(totals.expenses),'Gastos asignados a los lotes'],
    ['Utilidad estimada',formatMoney(totals.profit),'Ventas menos costos imputados'],
   ].map(([label,value,detail])=><div key={String(label)} className="rounded-xl border border-[#3E2010]/15 bg-white p-3 dark:bg-[#1E1613]"><span className="text-[10px] text-[#8C6D58]">{label}</span><strong className="mt-1 block font-mono text-base">{value}</strong><span className="text-[9px] text-[#8C6D58]">{detail}</span></div>)}
  </div>
  <section className="space-y-3"><div className="flex items-center gap-2"><BarChart3 className="h-4 w-4"/><h2 className="font-display text-lg font-bold">Resultado por lote</h2></div>
   {rows.length===0?<p className="rounded-xl border border-dashed p-8 text-center text-xs text-[#8C6D58]">No hay lotes dentro del período seleccionado.</p>:<div className="overflow-x-auto rounded-xl border bg-white dark:bg-[#1E1613]"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-[#F1ECE4] text-[#5C3D2E] dark:bg-[#2A1F1B]"><tr>{['Lote','Producidas','Vendidas','Ventas','Cobros','Por cobrar','Costo insumos vendidos','Gastos imputados','Utilidad estimada'].map(x=><th key={x} className="p-3">{x}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.lote.id} className="border-t border-[#3E2010]/10"><td className="p-3 font-semibold">{r.lote.nombre}</td><td className="p-3 font-mono">{r.produced}</td><td className="p-3 font-mono">{r.unitsSold}</td><td className="p-3 font-mono">{formatMoney(r.revenue)}</td><td className="p-3 font-mono">{formatMoney(r.collections)}</td><td className="p-3 font-mono">{formatMoney(r.receivables)}</td><td className="p-3 font-mono">{formatMoney(r.materialCostSold)}</td><td className="p-3 font-mono">{formatMoney(r.expenseCostSold)}</td><td className={`p-3 font-mono font-bold ${r.profit>=0?'text-emerald-700':'text-red-600'}`}>{formatMoney(r.profit)}</td></tr>)}</tbody></table></div>}
  </section>
  <p className="text-[10px] text-[#8C6D58]">La utilidad es estimada: el costo de insumos del lote y sus gastos asignados se distribuyen entre las unidades producidas y se atribuyen a las unidades vendidas. Los gastos completos también permanecen visibles en el módulo de Gastos. Los registros antiguos usan la moneda principal configurada en su momento.</p>
 </div>;
};

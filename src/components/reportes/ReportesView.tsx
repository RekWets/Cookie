import React,{useMemo,useState} from 'react';
import {BarChart3,CalendarRange} from 'lucide-react';
import {useApp} from '../../context/AppContext';

export const ReportesView:React.FC=()=>{
 const {lotes,ventas,expenses,payments,productionRecords,config,formatMoney}=useApp();
 const today=new Date().toLocaleDateString('en-CA');
 const monthStart=new Date(new Date().getFullYear(),new Date().getMonth(),1).toLocaleDateString('en-CA');
 const [from,setFrom]=useState(monthStart),[to,setTo]=useState(today);
 const inRange=(value?:string)=>{const day=(value||'').slice(0,10);return day>=from&&day<=to;};
 const toUsd=(amount:number)=>config.monedaPrincipal==='$'?amount:amount/Math.max(config.tasaCambioBsUSD,0.000001);
 const rows=useMemo(()=>lotes.map(lote=>{
   const allBatchSales=ventas.filter(v=>v.loteId===lote.id);
   const batchSales=allBatchSales.filter(v=>inRange(v.fecha));
   const batchSaleIds=new Set(allBatchSales.map(v=>v.id));
   const allBatchPayments=payments.filter(p=>batchSaleIds.has(p.saleId));
   const batchPayments=allBatchPayments.filter(p=>inRange(p.paidAt));
   const allBatchExpenses=expenses.filter(e=>e.batchId===lote.id);
   const batchExpenses=allBatchExpenses.filter(e=>inRange(e.occurredAt));
   const unitsSold=batchSales.reduce((s,v)=>s+v.cantidadComprada,0);
   const batchUnits=productionRecords.filter(record=>record.batchId===lote.id);
   const wastedRecords=batchUnits.filter(record=>record.status==='wasted'&&inRange(record.updatedAt??record.createdAt));
   const wastedUnits=wastedRecords.length;
   const wasteCostUsd=wastedRecords.reduce((sum,record)=>sum+(record.totalCostUsd??0),0);
   const revenueUsd=batchSales.reduce((s,v)=>s+(v.montoTotalUsd??toUsd(v.montoTotal)),0);
   const documentedCollectionsUsd=batchPayments.reduce((s,p)=>s+p.amountUsd,0);
   const legacyCollectionsUsd=batchSales.reduce((sum,sale)=>{
     const recordedUnits=allBatchPayments.filter(payment=>payment.saleId===sale.id).reduce((count,payment)=>count+payment.unitCount,0);
     const unrecordedUnits=Math.max(0,sale.unidadesPagadas-recordedUnits);
     const unitPriceUsd=sale.precioUnitarioUsd??toUsd(sale.precioUnitario);
     return sum+unrecordedUnits*unitPriceUsd;
   },0);
   const collectionsUsd=documentedCollectionsUsd+legacyCollectionsUsd;
   const receivablesUsd=batchSales.reduce((sum,sale)=>{
     const totalUsd=sale.montoTotalUsd??toUsd(sale.montoTotal);
     const recordedPaidUsd=allBatchPayments.filter(payment=>payment.saleId===sale.id).reduce((value,payment)=>value+payment.amountUsd,0);
     const recordedUnits=allBatchPayments.filter(payment=>payment.saleId===sale.id).reduce((count,payment)=>count+payment.unitCount,0);
     const legacyPaidUsd=Math.max(0,sale.unidadesPagadas-recordedUnits)*(sale.precioUnitarioUsd??toUsd(sale.precioUnitario));
     return sum+Math.max(0,totalUsd-recordedPaidUsd-legacyPaidUsd);
   },0);
   const materialCostPerUnitUsd=lote.unidadesProducidas>0?(lote.costoTotalMaterialesUsd??toUsd(lote.costoTotalMateriales))/lote.unidadesProducidas:0;
   const materialCostSoldUsd=materialCostPerUnitUsd*unitsSold;
   const expensesUsd=batchExpenses.reduce((s,e)=>s+e.amountUsd,0);
   const allBatchExpensesUsd=allBatchExpenses.reduce((s,e)=>s+e.amountUsd,0);
   const expenseCostSoldUsd=lote.unidadesProducidas>0?allBatchExpensesUsd/lote.unidadesProducidas*unitsSold:0;
   const produced=inRange(lote.fechaElaboracion)?lote.unidadesProducidas:0;
   return {lote,produced,unitsSold,wastedUnits,wasteCostUsd,revenueUsd,collectionsUsd,receivablesUsd,materialCostSoldUsd,expensesUsd,expenseCostSoldUsd,profitUsd:revenueUsd-materialCostSoldUsd-expenseCostSoldUsd,hasActivity:produced>0||unitsSold>0||wastedUnits>0||batchPayments.length>0||batchExpenses.length>0};
 }).filter(row=>row.hasActivity),[lotes,ventas,expenses,payments,productionRecords,from,to,config.monedaPrincipal,config.tasaCambioBsUSD]);
 const totals=useMemo(()=>rows.reduce((a,r)=>({
   produced:a.produced+r.produced,
   sold:a.sold+r.unitsSold,
   wasted:a.wasted+r.wastedUnits,
   wasteCostUsd:a.wasteCostUsd+r.wasteCostUsd,
   revenueUsd:a.revenueUsd+r.revenueUsd,
   collectionsUsd:a.collectionsUsd+r.collectionsUsd,
   receivablesUsd:a.receivablesUsd+r.receivablesUsd,
   materialCostUsd:a.materialCostUsd+r.materialCostSoldUsd,
   expensesUsd:a.expensesUsd+r.expensesUsd,
   profitUsd:a.profitUsd+r.profitUsd,
 }),{produced:0,sold:0,wasted:0,wasteCostUsd:0,revenueUsd:0,collectionsUsd:0,receivablesUsd:0,materialCostUsd:0,expensesUsd:0,profitUsd:0}),[rows]);
 return <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
  <header><h1 className="font-display text-2xl font-bold">Reportes y resultados</h1><p className="mt-1 text-xs text-[#8C6D58]">Producción, ventas, cobros reales, cuentas por cobrar, costos y gastos se muestran por separado. Los importes financieros se expresan en USD.</p></header>
  <div className="flex flex-wrap items-end gap-3 rounded-xl border bg-white p-3 dark:bg-[#1E1613]"><CalendarRange className="h-4 w-4 text-[#8C6D58]"/><label className="text-[10px]">Desde<input type="date" value={from} onChange={e=>setFrom(e.target.value)} className="mt-1 block rounded-lg border bg-[#FBF9F6] p-2 text-xs dark:bg-[#261C18]"/></label><label className="text-[10px]">Hasta<input type="date" value={to} onChange={e=>setTo(e.target.value)} className="mt-1 block rounded-lg border bg-[#FBF9F6] p-2 text-xs dark:bg-[#261C18]"/></label></div>
  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
   {[
    ['Unidades producidas',totals.produced,'Producción registrada'],
    ['Unidades vendidas',totals.sold,'Ventas registradas'],
    ['Unidades en merma',totals.wasted,'Productos descartados'],
    ['Costo de merma',formatMoney(totals.wasteCostUsd,'$'),'Costo de unidades descartadas'],
    ['Ventas registradas',formatMoney(totals.revenueUsd,'$'),'Valor de unidades vendidas'],
    ['Cobros recibidos',formatMoney(totals.collectionsUsd,'$'),'Dinero efectivamente cobrado'],
    ['Cuentas por cobrar',formatMoney(totals.receivablesUsd,'$'),'Saldo pendiente de cobro'],
    ['Costo de insumos vendidos',formatMoney(totals.materialCostUsd,'$'),'Costo atribuible a unidades vendidas'],
    ['Gastos del período',formatMoney(totals.expensesUsd,'$'),'Gastos pagados dentro del rango'],
    ['Utilidad estimada',formatMoney(totals.profitUsd,'$'),'Ventas menos costos imputados'],
   ].map(([label,value,detail])=><div key={String(label)} className="rounded-xl border border-[#3E2010]/15 bg-white p-3 dark:bg-[#1E1613]"><span className="text-[10px] text-[#8C6D58]">{label}</span><strong className="mt-1 block font-mono text-base">{value}</strong><span className="text-[9px] text-[#8C6D58]">{detail}</span></div>)}
  </div>
  <section className="space-y-3"><div className="flex items-center gap-2"><BarChart3 className="h-4 w-4"/><h2 className="font-display text-lg font-bold">Resultado por lote</h2></div>
   {rows.length===0?<p className="rounded-xl border border-dashed p-8 text-center text-xs text-[#8C6D58]">No hay lotes dentro del período seleccionado.</p>:<div className="overflow-x-auto rounded-xl border bg-white dark:bg-[#1E1613]"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-[#F1ECE4] text-[#5C3D2E] dark:bg-[#2A1F1B]"><tr>{['Lote','Producidas','Vendidas','Mermas','Costo merma USD','Ventas USD','Cobros USD','Por cobrar USD','Costo insumos USD','Gastos imputados USD','Utilidad USD'].map(x=><th key={x} className="p-3">{x}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.lote.id} className="border-t border-[#3E2010]/10"><td className="p-3 font-semibold">{r.lote.nombre}</td><td className="p-3 font-mono">{r.produced}</td><td className="p-3 font-mono">{r.unitsSold}</td><td className="p-3 font-mono">{r.wastedUnits}</td><td className="p-3 font-mono">{formatMoney(r.wasteCostUsd,'$')}</td><td className="p-3 font-mono">{formatMoney(r.revenueUsd,'$')}</td><td className="p-3 font-mono">{formatMoney(r.collectionsUsd,'$')}</td><td className="p-3 font-mono">{formatMoney(r.receivablesUsd,'$')}</td><td className="p-3 font-mono">{formatMoney(r.materialCostSoldUsd,'$')}</td><td className="p-3 font-mono">{formatMoney(r.expenseCostSoldUsd,'$')}</td><td className={`p-3 font-mono font-bold ${r.profitUsd>=0?'text-emerald-700':'text-red-600'}`}>{formatMoney(r.profitUsd,'$')}</td></tr>)}</tbody></table></div>}
  </section>
  <p className="text-[10px] text-[#8C6D58]">La utilidad estimada atribuye el costo de insumos y los gastos asignados al lote proporcionalmente a las unidades vendidas. Los gastos completos se muestran por fecha de pago en su indicador separado. Para registros antiguos sin equivalentes históricos en USD, la conversión es estimada con la tasa configurada actualmente. El costo de las mermas se informa por separado y no se resta de la utilidad de unidades vendidas.</p>
 </div>;
};

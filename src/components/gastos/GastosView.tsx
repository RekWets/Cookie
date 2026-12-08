import React, { useState } from 'react';
import { Receipt, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { ExpenseRecord } from '../../db/schema';

const categories: ExpenseRecord['category'][] = ['Gas','Agua','Electricidad','Empaque','Transporte','Otro'];

export const GastosView: React.FC = () => {
  const { expenses, lotes, config, addExpense, deleteExpense, formatMoney, executeWithAdminAuth } = useApp();
  const [batchId,setBatchId]=useState(lotes[0]?.id ?? '');
  const [category,setCategory]=useState<ExpenseRecord['category']>('Gas');
  const [description,setDescription]=useState('');
  const [currency,setCurrency]=useState<'USD'|'VES'>('USD');
  const [amount,setAmount]=useState(0);
  const [occurredAt,setOccurredAt]=useState(new Date().toLocaleDateString('en-CA'));
  const [notes,setNotes]=useState('');
  const [error,setError]=useState('');
  const submit=(e:React.FormEvent)=>{e.preventDefault();setError('');executeWithAdminAuth(()=>{const r=addExpense({batchId,category,description,currency,amountOriginal:amount,occurredAt,notes});if(!r.success){setError(r.error||'No se pudo registrar.');return;}setDescription('');setAmount(0);setNotes('');},'registrar gasto');};
  const remove=(item:ExpenseRecord)=>{if(!confirm('¿Eliminar este gasto?'))return;executeWithAdminAuth(()=>{const r=deleteExpense(item.id);if(!r.success)alert(r.error||'No se pudo eliminar.');},'eliminar gasto');};
  const totalUsd=expenses.reduce((s,x)=>s+x.amountUsd,0), totalBs=expenses.reduce((s,x)=>s+x.amountBs,0);
  return <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
    <header><h1 className="font-display text-2xl font-bold">Gastos por lote</h1><p className="mt-1 text-xs text-[#8C6D58]">Cada gasto se asigna manualmente a un lote. No se distribuye automáticamente entre meses o producciones.</p></header>
    <div className="grid grid-cols-2 gap-3"><div className="rounded-xl border bg-white p-3 dark:bg-[#1E1613]"><span className="text-[10px] text-[#8C6D58]">Total USD</span><strong className="block font-mono text-lg">{formatMoney(totalUsd,'$')}</strong></div><div className="rounded-xl border bg-white p-3 dark:bg-[#1E1613]"><span className="text-[10px] text-[#8C6D58]">Equivalente Bs histórico</span><strong className="block font-mono text-lg">{formatMoney(totalBs,'Bs')}</strong></div></div>
    <form onSubmit={submit} className="rounded-2xl border bg-white p-4 space-y-3 dark:bg-[#1E1613]"><h2 className="text-sm font-bold">Registrar gasto</h2>
      {lotes.length===0?<p className="text-xs text-amber-700">Primero registra un lote de producción.</p>:<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="text-[11px]">Lote<select required value={batchId} onChange={e=>setBatchId(e.target.value)} className="mt-1 w-full rounded-lg border bg-[#FBF9F6] p-2 text-xs dark:bg-[#261C18]">{lotes.map(x=><option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
        <label className="text-[11px]">Categoría<select value={category} onChange={e=>setCategory(e.target.value as ExpenseRecord['category'])} className="mt-1 w-full rounded-lg border bg-[#FBF9F6] p-2 text-xs dark:bg-[#261C18]">{categories.map(x=><option key={x}>{x}</option>)}</select></label>
        <label className="text-[11px]">Descripción<input required value={description} onChange={e=>setDescription(e.target.value)} className="mt-1 w-full rounded-lg border bg-[#FBF9F6] p-2 text-xs dark:bg-[#261C18]"/></label>
        <label className="text-[11px]">Importe<input required type="number" min="0.01" step="0.01" value={amount||''} onChange={e=>setAmount(Number(e.target.value))} className="mt-1 w-full rounded-lg border bg-[#FBF9F6] p-2 text-xs dark:bg-[#261C18]"/></label>
        <label className="text-[11px]">Moneda<select value={currency} onChange={e=>setCurrency(e.target.value as 'USD'|'VES')} className="mt-1 w-full rounded-lg border bg-[#FBF9F6] p-2 text-xs dark:bg-[#261C18]"><option value="USD">USD</option><option value="VES">Bolívares</option></select></label>
        <label className="text-[11px]">Fecha<input required type="date" value={occurredAt} onChange={e=>setOccurredAt(e.target.value)} className="mt-1 w-full rounded-lg border bg-[#FBF9F6] p-2 text-xs dark:bg-[#261C18]"/></label>
        <label className="text-[11px] sm:col-span-2 lg:col-span-3">Notas<input value={notes} onChange={e=>setNotes(e.target.value)} className="mt-1 w-full rounded-lg border bg-[#FBF9F6] p-2 text-xs dark:bg-[#261C18]"/></label>
      </div>}
      {error&&<p role="alert" className="text-xs text-red-600">{error}</p>}
      {lotes.length>0&&<div className="flex items-center justify-between gap-2"><span className="text-[10px] text-[#8C6D58]">Tasa conservada: 1 USD = {config.tasaCambioBsUSD} Bs</span><button className="rounded-lg bg-[#3E2010] px-4 py-2 text-xs font-semibold text-white">Guardar gasto</button></div>}
    </form>
    <section className="space-y-3"><h2 className="font-display text-lg font-bold">Historial</h2>{expenses.length===0?<p className="rounded-xl border border-dashed p-8 text-center text-xs text-[#8C6D58]">No hay gastos registrados.</p>:expenses.map(x=><article key={x.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-3 dark:bg-[#1E1613]"><div className="flex items-start gap-2"><Receipt className="mt-1 h-4 w-4 text-[#8C6D58]"/><div><strong className="text-xs">{x.description}</strong><p className="text-[10px] text-[#8C6D58]">{x.category} · {x.batchNameSnapshot} · {new Date(x.occurredAt).toLocaleDateString('es-VE')}</p><p className="text-[10px] text-[#8C6D58]">Pagado: {x.currency} {x.amountOriginal.toFixed(2)} · Tasa {x.exchangeRate}</p></div></div><div className="flex items-center gap-3"><div className="text-right"><strong className="block font-mono text-sm">{formatMoney(x.amountUsd,'$')}</strong><span className="text-[10px] text-[#8C6D58]">{formatMoney(x.amountBs,'Bs')}</span></div><button onClick={()=>remove(x)} className="p-2 text-red-600" aria-label="Eliminar gasto"><Trash2 className="h-4 w-4"/></button></div></article>)}</section>
  </div>;
};

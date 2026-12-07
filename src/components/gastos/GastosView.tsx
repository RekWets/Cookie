import React, { useMemo, useState } from 'react';
import { Calendar, Plus, Receipt, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { ExpenseRecord } from '../../db/schema';

const categories: ExpenseRecord['category'][] = ['Gas', 'Agua', 'Electricidad', 'Empaque', 'Transporte', 'Otro'];

export const GastosView: React.FC = () => {
  const { expenses, lotes, config, addExpense, deleteExpense, formatMoney, executeWithAdminAuth } = useApp();
  const [batchId, setBatchId] = useState(lotes[0]?.id ?? '');
  const [category, setCategory] = useState<ExpenseRecord['category']>('Gas');
  const [description, setDescription] = useState('');
  const [currency, setCurrency] = useState<'USD' | 'VES'>('USD');
  const [amount, setAmount] = useState(0);
  const [occurredAt, setOccurredAt] = useState(new Date().toLocaleDateString('en-CA'));
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const totalUsd = useMemo(() => expenses.reduce((sum, item) => sum + item.amountUsd, 0), [expenses]);
  const totalBs = useMemo(() => expenses.reduce((sum, item) => sum + item.amountBs, 0), [expenses]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    executeWithAdminAuth(() => {
      const result = addExpense({ batchId, category, description, currency, amountOriginal: amount, occurredAt, notes });
      if (!result.success) {
        setError(result.error || 'No se pudo registrar el gasto.');
        return;
      }
      setDescription('');
      setAmount(0);
      setNotes('');
    }, 'registrar gasto de producción');
  };

  const remove = (expense: ExpenseRecord) => {
    if (!window.confirm(`¿Eliminar el gasto «${expense.description}»? Esta acción no modifica otros gastos del lote.`)) return;
    executeWithAdminAuth(() => {
      const result = deleteExpense(expense.id);
      if (!result.success) window.alert(result.error || 'No se pudo eliminar el gasto.');
    }, 'eliminar gasto');
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-[#2C1810] dark:text-[#F1EAE4]">Gastos por lote</h1>
        <p className="mt-1 text-xs text-[#8C6D58]">Asigna cada gasto al lote que corresponda. Cookie no distribuye servicios o gastos automáticamente entre meses o producciones.</p>
      </header>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[#3E2010]/15 bg-white p-4 dark:bg-[#1E1613]">
          <span className="text-[10px] text-[#8C6D58]">Total de gastos (USD)</span>
          <strong className="mt-1 block font-mono text-xl">{formatMoney(totalUsd, '$')}</strong>
        </div>
        <div className="rounded-2xl border border-[#3E2010]/15 bg-white p-4 dark:bg-[#1E1613]">
          <span className="text-[10px] text-[#8C6D58]">Equivalente histórico (Bs)</span>
          <strong className="mt-1 block font-mono text-xl">{formatMoney(totalBs, 'Bs')}</strong>
        </div>
      </div>

      <form onSubmit={submit} className="space-y-3 rounded-2xl border border-[#3E2010]/15 bg-white p-4 dark:bg-[#1E1613]">
        <div className="flex items-center gap-2"><Plus className="h-4 w-4" /><h2 className="text-sm font-bold">Registrar gasto</h2></div>
        {lotes.length === 0 ? (
          <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Primero registra un lote de producción para poder asignarle un gasto.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">
              Lote
              <select required value={batchId} onChange={(e) => setBatchId(e.target.value)} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">
                {lotes.map((batch) => <option key={batch.id} value={batch.id}>{batch.nombre} · {batch.fecha}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">
              Categoría
              <select value={category} onChange={(e) => setCategory(e.target.value as ExpenseRecord['category'])} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">
                {categories.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">
              Descripción
              <input required value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ej. Gas para hornear este lote" className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" />
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">
              Importe
              <input required type="number" min="0.01" step="0.01" value={amount || ''} onChange={(e) => setAmount(Number(e.target.value))} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" />
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">
              Moneda pagada
              <select value={currency} onChange={(e) => setCurrency(e.target.value as 'USD' | 'VES')} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">
                <option value="USD">USD</option><option value="VES">Bolívares</option>
              </select>
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">
              Fecha
              <input required type="date" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" />
            </label>
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49] sm:col-span-2 lg:col-span-3">
              Notas (opcional)
              <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Detalle adicional" className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" />
            </label>
          </div>
        )}
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
        {lotes.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] text-[#8C6D58]">Tasa usada: 1 USD = {config.tasaCambioBsUSD} Bs. Se conserva en el registro.</p>
          <button type="submit" className="rounded-xl bg-[#3E2010] px-4 py-2 text-xs font-semibold text-white">Guardar gasto</button>
        </div>}
      </form>

      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold">Historial de gastos</h2>
        {expenses.length === 0 ? <div className="rounded-2xl border border-dashed border-[#3E2010]/20 p-8 text-center text-xs text-[#8C6D58]">Todavía no hay gastos registrados.</div> : expenses.map((expense) => (
          <article key={expense.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#3E2010]/15 bg-white p-3 dark:bg-[#1E1613]">
            <div className="flex min-w-0 items-start gap-3">
              <div className="rounded-lg bg-[#F1ECE4] p-2 dark:bg-[#2A1F1B]"><Receipt className="h-4 w-4 text-[#7A5B49]" /></div>
              <div className="min-w-0">
                <strong className="block truncate text-xs">{expense.description}</strong>
                <span className="block text-[10px] text-[#8C6D58]">{expense.category} · {expense.batchNameSnapshot} · {new Date(expense.occurredAt).toLocaleDateString('es-VE')}</span>
                {expense.notes && <span className="block text-[10px] text-[#8C6D58]">{expense.notes}</span>}
                <span className="block text-[10px] text-[#8C6D58]">Pagado: {expense.currency === 'USD' ? '$' : 'Bs'} {expense.amountOriginal.toFixed(2)} · Tasa {expense.exchangeRate}</span>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right"><strong className="block font-mono text-sm">{formatMoney(expense.amountUsd, '$')}</strong><span className="text-[10px] text-[#8C6D58]">{formatMoney(expense.amountBs, 'Bs')}</span></div>
              <button onClick={() => remove(expense)} className="rounded-lg p-2 text-red-600 hover:bg-red-50" aria-label="Eliminar gasto"><Trash2 className="h-4 w-4" /></button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import { CalendarDays, ClipboardList, Plus, XCircle, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';

export const PlanificacionView: React.FC = () => {
  const { recetas, clientes, productionPlans, addProductionPlan, cancelProductionPlan, deleteProductionPlan, executeWithAdminAuth } = useApp();
  const [recipeId, setRecipeId] = useState(recetas[0]?.id ?? '');
  const [plannedUnits, setPlannedUnits] = useState(24);
  const [plannedFor, setPlannedFor] = useState(new Date().toLocaleDateString('en-CA'));
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const plannedCount = useMemo(() => productionPlans.filter((plan) => plan.status === 'planned').length, [productionPlans]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    executeWithAdminAuth(() => {
      const result = addProductionPlan({ recipeId, plannedUnits, plannedFor, customerId: customerId || null, customerName, notes });
      if (!result.success) { setError(result.error || 'No se pudo guardar la planificación.'); return; }
      setPlannedUnits(24); setCustomerId(''); setCustomerName(''); setNotes('');
    }, 'crear planificación de producción');
  };

  const cancel = (id: string) => {
    if (!window.confirm('¿Cancelar esta planificación? No se modificará el inventario.')) return;
    executeWithAdminAuth(() => {
      const result = cancelProductionPlan(id);
      if (!result.success) window.alert(result.error || 'No se pudo cancelar la planificación.');
    }, 'cancelar planificación');
  };

  const remove = (id: string) => {
    if (!window.confirm('¿Eliminar esta planificación? No se modificará el inventario.')) return;
    executeWithAdminAuth(() => {
      const result = deleteProductionPlan(id);
      if (!result.success) window.alert(result.error || 'No se pudo eliminar la planificación.');
    }, 'eliminar planificación');
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-[#2C1810] dark:text-[#F1EAE4]">Planificación de producción</h1>
        <p className="mt-1 text-xs text-[#8C6D58]">Organiza lo que deseas producir y cuándo. Una planificación no descuenta insumos, no crea lotes, no registra producción ni ventas.</p>
      </header>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[#3E2010]/15 bg-white p-4 dark:bg-[#1E1613]"><span className="text-[10px] text-[#8C6D58]">Planificaciones pendientes</span><strong className="mt-1 block font-mono text-xl">{plannedCount}</strong></div>
        <div className="rounded-2xl border border-[#3E2010]/15 bg-white p-4 dark:bg-[#1E1613]"><span className="text-[10px] text-[#8C6D58]">Total registradas</span><strong className="mt-1 block font-mono text-xl">{productionPlans.length}</strong></div>
      </div>

      <form onSubmit={submit} className="space-y-3 rounded-2xl border border-[#3E2010]/15 bg-white p-4 dark:bg-[#1E1613]">
        <div className="flex items-center gap-2"><Plus className="h-4 w-4" /><h2 className="text-sm font-bold">Nueva planificación</h2></div>
        {recetas.length === 0 ? <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Registra al menos una receta antes de planificar.</p> : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">Receta<select required value={recipeId} onChange={(e) => setRecipeId(e.target.value)} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">{recetas.map((recipe) => <option key={recipe.id} value={recipe.id}>{recipe.nombre}</option>)}</select></label>
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">Unidades previstas<input required type="number" min="1" step="1" value={plannedUnits} onChange={(e) => setPlannedUnits(Number(e.target.value))} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" /></label>
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">Fecha prevista<input required type="date" value={plannedFor} onChange={(e) => setPlannedFor(e.target.value)} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" /></label>
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">Cliente existente (opcional)<select value={customerId} onChange={(e) => { const id=e.target.value; setCustomerId(id); setCustomerName(clientes.find((client)=>client.id===id)?.nombre ?? ''); }} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]"><option value="">Sin cliente asignado</option>{clientes.map((client) => <option key={client.id} value={client.id}>{client.nombre}</option>)}</select></label>
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">Nombre de encargo (opcional)<input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Nombre si es un encargo" className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" /></label>
            <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49] sm:col-span-2 lg:col-span-3">Notas<input value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" /></label>
          </div>
        )}
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
        {recetas.length > 0 && <div className="flex justify-end"><button type="submit" className="rounded-xl bg-[#3E2010] px-4 py-2 text-xs font-semibold text-white">Guardar planificación</button></div>}
      </form>

      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold">Calendario de producción prevista</h2>
        {productionPlans.length === 0 ? <div className="rounded-2xl border border-dashed border-[#3E2010]/20 p-8 text-center text-xs text-[#8C6D58]">No hay planificaciones registradas.</div> : [...productionPlans].sort((a,b)=>new Date(a.plannedFor).getTime()-new Date(b.plannedFor).getTime()).map((plan) => (
          <article key={plan.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#3E2010]/15 bg-white p-3 dark:bg-[#1E1613]">
            <div className="flex min-w-0 items-start gap-3"><div className="rounded-lg bg-[#F1ECE4] p-2 dark:bg-[#2A1F1B]"><CalendarDays className="h-4 w-4 text-[#7A5B49]" /></div><div><strong className="block text-xs">{plan.recipeNameSnapshot} · {plan.plannedUnits} unidades</strong><span className="block text-[10px] text-[#8C6D58]">{new Date(plan.plannedFor).toLocaleDateString('es-VE')} {plan.customerNameSnapshot ? `· Encargo: ${plan.customerNameSnapshot}` : ''}</span>{plan.notes && <span className="block text-[10px] text-[#8C6D58]">{plan.notes}</span>}<span className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[9px] font-semibold ${plan.status==='planned'?'bg-amber-50 text-amber-800':'bg-gray-100 text-gray-600'}`}>{plan.status==='planned'?'Pendiente':'Cancelada'}</span></div></div>
            <div className="flex gap-2">{plan.status==='planned' && <button onClick={()=>cancel(plan.id)} className="inline-flex items-center gap-1 rounded-lg border border-amber-200 px-2 py-1.5 text-[10px] text-amber-800"><XCircle className="h-3 w-3" />Cancelar</button>}<button onClick={()=>remove(plan.id)} className="rounded-lg p-2 text-red-600 hover:bg-red-50" aria-label="Eliminar planificación"><Trash2 className="h-4 w-4" /></button></div>
          </article>
        ))}
      </section>
    </div>
  );
};

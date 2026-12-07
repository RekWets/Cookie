import React, { useMemo, useState } from 'react';
import { Hammer, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { EquipmentRecord } from '../../db/schema';

const conditions: EquipmentRecord['condition'][] = ['Nuevo', 'Bueno', 'Requiere mantenimiento', 'Fuera de servicio'];
const availabilities: EquipmentRecord['availability'][] = ['Disponible', 'En uso', 'Prestado', 'Fuera de servicio'];

export const EquiposView: React.FC = () => {
  const { equipment, addEquipment, updateEquipment, deleteEquipment, executeWithAdminAuth } = useApp();
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Utensilio');
  const [quantity, setQuantity] = useState(1);
  const [condition, setCondition] = useState<EquipmentRecord['condition']>('Bueno');
  const [availability, setAvailability] = useState<EquipmentRecord['availability']>('Disponible');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const totalItems = useMemo(() => equipment.reduce((sum, item) => sum + item.quantity, 0), [equipment]);
  const availableItems = useMemo(() => equipment.filter((item) => item.availability === 'Disponible').reduce((sum, item) => sum + item.quantity, 0), [equipment]);
  const maintenanceItems = useMemo(() => equipment.filter((item) => item.condition === 'Requiere mantenimiento' || item.availability === 'Fuera de servicio').reduce((sum, item) => sum + item.quantity, 0), [equipment]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    executeWithAdminAuth(() => {
      const result = addEquipment({ name, category, quantity, condition, availability, location, notes });
      if (!result.success) { setError(result.error || 'No se pudo registrar el equipo.'); return; }
      setName(''); setQuantity(1); setLocation(''); setNotes('');
    }, 'registrar utensilio o equipo');
  };

  const changeRecord = (record: EquipmentRecord, changes: Partial<EquipmentRecord>) => {
    executeWithAdminAuth(() => {
      const result = updateEquipment({ ...record, ...changes });
      if (!result.success) window.alert(result.error || 'No se pudo actualizar el equipo.');
    }, 'actualizar estado de equipo');
  };

  const remove = (record: EquipmentRecord) => {
    if (!window.confirm(`¿Eliminar «${record.name}» del inventario de equipos?`)) return;
    executeWithAdminAuth(() => {
      const result = deleteEquipment(record.id);
      if (!result.success) window.alert(result.error || 'No se pudo eliminar el equipo.');
    }, 'eliminar equipo');
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold text-[#2C1810] dark:text-[#F1EAE4]">Utensilios y equipos</h1>
        <p className="mt-1 text-xs text-[#8C6D58]">Controla cantidades, condición y disponibilidad. No se calcula depreciación ni desgaste automático.</p>
      </header>

      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-[#3E2010]/15 bg-white p-3 dark:bg-[#1E1613]"><span className="text-[10px] text-[#8C6D58]">Unidades registradas</span><strong className="mt-1 block font-mono text-xl">{totalItems}</strong></div>
        <div className="rounded-2xl border border-[#3E2010]/15 bg-white p-3 dark:bg-[#1E1613]"><span className="text-[10px] text-[#8C6D58]">Disponibles</span><strong className="mt-1 block font-mono text-xl text-emerald-700">{availableItems}</strong></div>
        <div className="rounded-2xl border border-[#3E2010]/15 bg-white p-3 dark:bg-[#1E1613]"><span className="text-[10px] text-[#8C6D58]">Atención necesaria</span><strong className="mt-1 block font-mono text-xl text-amber-700">{maintenanceItems}</strong></div>
      </div>

      <form onSubmit={submit} className="space-y-3 rounded-2xl border border-[#3E2010]/15 bg-white p-4 dark:bg-[#1E1613]">
        <div className="flex items-center gap-2"><Plus className="h-4 w-4" /><h2 className="text-sm font-bold">Agregar utensilio o equipo</h2></div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">Nombre<input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Bandeja 40×60" className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" /></label>
          <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">Categoría<input value={category} onChange={(e) => setCategory(e.target.value)} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" /></label>
          <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">Cantidad<input required type="number" min="1" step="1" value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" /></label>
          <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">Condición<select value={condition} onChange={(e) => setCondition(e.target.value as EquipmentRecord['condition'])} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">{conditions.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">Disponibilidad<select value={availability} onChange={(e) => setAvailability(e.target.value as EquipmentRecord['availability'])} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">{availabilities.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49]">Ubicación<input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Ej. Estante superior" className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" /></label>
          <label className="space-y-1 text-[11px] font-semibold text-[#7A5B49] sm:col-span-2 lg:col-span-3">Notas<input value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" /></label>
        </div>
        {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
        <div className="flex justify-end"><button type="submit" className="rounded-xl bg-[#3E2010] px-4 py-2 text-xs font-semibold text-white">Guardar equipo</button></div>
      </form>

      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold">Inventario de equipos</h2>
        {equipment.length === 0 ? <div className="rounded-2xl border border-dashed border-[#3E2010]/20 p-8 text-center text-xs text-[#8C6D58]">No hay utensilios o equipos registrados.</div> : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {equipment.map((record) => (
              <article key={record.id} className="space-y-3 rounded-2xl border border-[#3E2010]/15 bg-white p-4 dark:bg-[#1E1613]">
                <div className="flex items-start justify-between gap-2"><div><h3 className="font-bold text-sm">{record.name}</h3><p className="text-[10px] text-[#8C6D58]">{record.category} · {record.quantity} unidad(es)</p></div><Hammer className="h-4 w-4 text-[#8C6D58]" /></div>
                <p className="text-[10px] text-[#8C6D58]">{record.location || 'Ubicación no indicada'}{record.notes ? ` · ${record.notes}` : ''}</p>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1 text-[10px] text-[#8C6D58]">Condición<select value={record.condition} onChange={(e) => changeRecord(record, { condition: e.target.value as EquipmentRecord['condition'] })} className="w-full rounded-lg border border-[#3E2010]/15 bg-[#FBF9F6] px-2 py-1.5 text-[10px] dark:bg-[#261C18]">{conditions.map((item) => <option key={item}>{item}</option>)}</select></label>
                  <label className="space-y-1 text-[10px] text-[#8C6D58]">Disponibilidad<select value={record.availability} onChange={(e) => changeRecord(record, { availability: e.target.value as EquipmentRecord['availability'] })} className="w-full rounded-lg border border-[#3E2010]/15 bg-[#FBF9F6] px-2 py-1.5 text-[10px] dark:bg-[#261C18]">{availabilities.map((item) => <option key={item}>{item}</option>)}</select></label>
                </div>
                <div className="flex justify-end"><button onClick={() => remove(record)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] text-red-600 hover:bg-red-50"><Trash2 className="h-3 w-3" />Eliminar</button></div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

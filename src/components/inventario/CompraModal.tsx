import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { X, Plus, Trash2, ShoppingCart } from 'lucide-react';

interface CompraModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface PurchaseLineDraft {
  articleId: string;
  quantity: number;
  totalCost: number;
}

export const CompraModal: React.FC<CompraModalProps> = ({ isOpen, onClose }) => {
  const { insumos, suppliers, addSupplier, addPurchase, executeWithAdminAuth, config } = useApp();
  const [supplierId, setSupplierId] = useState('');
  const [newSupplierName, setNewSupplierName] = useState('');
  const [newSupplierPhone, setNewSupplierPhone] = useState('');
  const [currency, setCurrency] = useState<'USD' | 'VES'>(config.monedaPrincipal === '
  const [lines, setLines] = useState<PurchaseLineDraft[]>([{ articleId: '', quantity: 1, totalCost: 0 }]);
  const [error, setError] = useState('');

  const total = useMemo(() => lines.reduce((sum, line) => sum + (Number(line.totalCost) || 0), 0), [lines]);
  if (!isOpen) return null;

  const updateLine = (index: number, changes: Partial<PurchaseLineDraft>) => {
    setLines((previous) => previous.map((line, i) => i === index ? { ...line, ...changes } : line));
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    const validLines = lines.filter((line) => line.articleId);
    if (!validLines.length) {
      setError('Agrega al menos un insumo.');
      return;
    }
    if (validLines.length !== lines.length) {
      setError('Selecciona un insumo en cada línea o elimina las líneas vacías.');
      return;
    }
    if (validLines.some((line) => !Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.totalCost) || line.totalCost < 0)) {
      setError('Las cantidades deben ser mayores que cero y los costos no pueden ser negativos.');
      return;
    }
    if (new Set(validLines.map((line) => line.articleId)).size !== validLines.length) {
      setError('Unifica las líneas repetidas del mismo insumo antes de registrar la compra.');
      return;
    }
    if (!purchaseDate) {
      setError('Indica la fecha en que se realizó la compra.');
      return;
    }

    executeWithAdminAuth(() => {
      try {
        let selectedSupplierId = supplierId || null;
        if (newSupplierName.trim()) {
          const supplier = addSupplier({ name: newSupplierName, phone: newSupplierPhone, notes: '' });
          selectedSupplierId = supplier.id;
        }
        const result = addPurchase({ supplierId: selectedSupplierId, currency, purchasedAt: new Date(`${purchaseDate}T12:00:00`).toISOString(), lines: validLines });
        if (!result.success) {
          setError(result.error || 'No se pudo registrar la compra.');
          return;
        }
        setLines([{ articleId: '', quantity: 1, totalCost: 0 }]);
        setSupplierId('');
        setNewSupplierName('');
        setNewSupplierPhone('');
        setPurchaseDate(new Date().toLocaleDateString('en-CA'));
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo registrar la compra.');
      }
    }, 'registrar una compra de varios insumos');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs overflow-y-auto">
      <div className="my-6 w-full max-w-3xl overflow-hidden rounded-2xl border border-[#3E2010]/20 bg-white shadow-2xl dark:bg-[#1E1714]">
        <div className="flex items-center justify-between bg-[#3E2010] px-5 py-4 text-white">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5 text-[#E8C39E]" />
            <div>
              <h2 className="font-display text-base font-bold">Registrar compra</h2>
              <p className="text-[11px] text-[#D8B490]">Una operación puede incluir varios insumos</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-[#D8B490] hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
        </div>

        <form onSubmit={submit} className="space-y-5 p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Fecha de compra</label>
              <input type="date" required value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Proveedor registrado</label>
              <select value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setNewSupplierName(''); }} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">
                <option value="">Sin proveedor asociado</option>
                {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Moneda de la compra</label>
              <select value={currency} onChange={(e) => setCurrency(e.target.value as 'USD' | 'VES')} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">
                <option value="USD">Dólares (USD)</option>
                <option value="VES">Bolívares (VES)</option>
              </select>
            </div>
          </div>

          <div className="grid gap-2 rounded-xl border border-dashed border-[#3E2010]/25 bg-[#FBF9F6] p-3 dark:bg-[#261C18] sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Registrar proveedor nuevo (opcional)</label>
              <input value={newSupplierName} onChange={(e) => { setNewSupplierName(e.target.value); if (e.target.value) setSupplierId(''); }} placeholder="Nombre del proveedor" className="w-full rounded-lg border border-[#3E2010]/20 bg-white px-3 py-2 text-xs dark:bg-[#1E1714]" />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Teléfono (opcional)</label>
              <input value={newSupplierPhone} onChange={(e) => setNewSupplierPhone(e.target.value)} placeholder="Teléfono de contacto" className="w-full rounded-lg border border-[#3E2010]/20 bg-white px-3 py-2 text-xs dark:bg-[#1E1714]" />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#2C1810] dark:text-[#F1EAE4]">Insumos comprados</h3>
              <button type="button" onClick={() => setLines((previous) => [...previous, { articleId: '', quantity: 1, totalCost: 0 }])} className="inline-flex items-center gap-1 rounded-lg bg-[#3E2010] px-3 py-2 text-[11px] font-semibold text-white"><Plus className="h-3.5 w-3.5" />Agregar línea</button>
            </div>
            {lines.map((line, index) => {
              const article = insumos.find((item) => item.id === line.articleId);
              return (
                <div key={index} className="grid gap-2 rounded-xl border border-[#3E2010]/15 p-3 dark:border-[#38261E] sm:grid-cols-[minmax(0,2fr)_1fr_1fr_auto] sm:items-end">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-[#8C6D58]">Insumo</label>
                    <select value={line.articleId} onChange={(e) => updateLine(index, { articleId: e.target.value })} className="w-full rounded-lg border border-[#3E2010]/20 bg-[#FBF9F6] px-2 py-2 text-xs dark:bg-[#261C18]">
                      <option value="">Selecciona un insumo</option>
                      {insumos.map((item) => <option key={item.id} value={item.id}>{item.nombre} ({item.unidad})</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-[#8C6D58]">Cantidad {article ? '(' + article.unidad + ')' : ''}</label>
                    <input type="number" min="0.0001" step="any" value={line.quantity} onChange={(e) => updateLine(index, { quantity: Number(e.target.value) })} className="w-full rounded-lg border border-[#3E2010]/20 bg-[#FBF9F6] px-2 py-2 text-xs dark:bg-[#261C18]" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-[#8C6D58]">Costo total ({currency})</label>
                    <input type="number" min="0" step="0.01" value={line.totalCost} onChange={(e) => updateLine(index, { totalCost: Number(e.target.value) })} className="w-full rounded-lg border border-[#3E2010]/20 bg-[#FBF9F6] px-2 py-2 text-xs dark:bg-[#261C18]" />
                  </div>
                  <button type="button" disabled={lines.length === 1} onClick={() => setLines((previous) => previous.filter((_, i) => i !== index))} className="rounded-lg p-2 text-red-500 hover:bg-red-50 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F1ECE4] p-3 dark:bg-[#261C18]">
            <span className="text-xs font-semibold text-[#5C3D2E] dark:text-[#D7C5B8]">Total de la compra</span>
            <strong className="font-mono text-lg text-[#2C1810] dark:text-[#F1EAE4]">{total.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}</strong>
          </div>
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-xl border border-[#3E2010]/20 px-4 py-2.5 text-xs font-semibold text-[#5C3D2E]">Cancelar</button>
            <button type="submit" className="rounded-xl bg-[#3E2010] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#28150A]">Guardar compra</button>
          </div>
        </form>
      </div>
    </div>
  );
};
 ? 'USD' : 'VES');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toLocaleDateString('en-CA'));
  const [lines, setLines] = useState<PurchaseLineDraft[]>([{ articleId: '', quantity: 1, totalCost: 0 }]);
  const [error, setError] = useState('');

  const total = useMemo(() => lines.reduce((sum, line) => sum + (Number(line.totalCost) || 0), 0), [lines]);
  if (!isOpen) return null;

  const updateLine = (index: number, changes: Partial<PurchaseLineDraft>) => {
    setLines((previous) => previous.map((line, i) => i === index ? { ...line, ...changes } : line));
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    const validLines = lines.filter((line) => line.articleId);
    if (!validLines.length) {
      setError('Agrega al menos un insumo.');
      return;
    }
    if (validLines.length !== lines.length) {
      setError('Selecciona un insumo en cada línea o elimina las líneas vacías.');
      return;
    }
    if (validLines.some((line) => !Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.totalCost) || line.totalCost < 0)) {
      setError('Las cantidades deben ser mayores que cero y los costos no pueden ser negativos.');
      return;
    }

    executeWithAdminAuth(() => {
      try {
        let selectedSupplierId = supplierId || null;
        if (newSupplierName.trim()) {
          const supplier = addSupplier({ name: newSupplierName, phone: newSupplierPhone, notes: '' });
          selectedSupplierId = supplier.id;
        }
        const result = addPurchase({ supplierId: selectedSupplierId, currency, lines: validLines });
        if (!result.success) {
          setError(result.error || 'No se pudo registrar la compra.');
          return;
        }
        setLines([{ articleId: '', quantity: 1, totalCost: 0 }]);
        setSupplierId('');
        setNewSupplierName('');
        setNewSupplierPhone('');
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo registrar la compra.');
      }
    }, 'registrar una compra de varios insumos');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs overflow-y-auto">
      <div className="my-6 w-full max-w-3xl overflow-hidden rounded-2xl border border-[#3E2010]/20 bg-white shadow-2xl dark:bg-[#1E1714]">
        <div className="flex items-center justify-between bg-[#3E2010] px-5 py-4 text-white">
          <div className="flex items-center gap-2">
            <ShoppingCart className="h-5 w-5 text-[#E8C39E]" />
            <div>
              <h2 className="font-display text-base font-bold">Registrar compra</h2>
              <p className="text-[11px] text-[#D8B490]">Una operación puede incluir varios insumos</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-[#D8B490] hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
        </div>

        <form onSubmit={submit} className="space-y-5 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Proveedor registrado</label>
              <select value={supplierId} onChange={(e) => { setSupplierId(e.target.value); setNewSupplierName(''); }} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">
                <option value="">Sin proveedor asociado</option>
                {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Moneda de la compra</label>
              <select value={currency} onChange={(e) => setCurrency(e.target.value as 'USD' | 'VES')} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">
                <option value="USD">Dólares (USD)</option>
                <option value="VES">Bolívares (VES)</option>
              </select>
            </div>
          </div>

          <div className="grid gap-2 rounded-xl border border-dashed border-[#3E2010]/25 bg-[#FBF9F6] p-3 dark:bg-[#261C18] sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Registrar proveedor nuevo (opcional)</label>
              <input value={newSupplierName} onChange={(e) => { setNewSupplierName(e.target.value); if (e.target.value) setSupplierId(''); }} placeholder="Nombre del proveedor" className="w-full rounded-lg border border-[#3E2010]/20 bg-white px-3 py-2 text-xs dark:bg-[#1E1714]" />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Teléfono (opcional)</label>
              <input value={newSupplierPhone} onChange={(e) => setNewSupplierPhone(e.target.value)} placeholder="Teléfono de contacto" className="w-full rounded-lg border border-[#3E2010]/20 bg-white px-3 py-2 text-xs dark:bg-[#1E1714]" />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#2C1810] dark:text-[#F1EAE4]">Insumos comprados</h3>
              <button type="button" onClick={() => setLines((previous) => [...previous, { articleId: '', quantity: 1, totalCost: 0 }])} className="inline-flex items-center gap-1 rounded-lg bg-[#3E2010] px-3 py-2 text-[11px] font-semibold text-white"><Plus className="h-3.5 w-3.5" />Agregar línea</button>
            </div>
            {lines.map((line, index) => {
              const article = insumos.find((item) => item.id === line.articleId);
              return (
                <div key={index} className="grid gap-2 rounded-xl border border-[#3E2010]/15 p-3 dark:border-[#38261E] sm:grid-cols-[minmax(0,2fr)_1fr_1fr_auto] sm:items-end">
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-[#8C6D58]">Insumo</label>
                    <select value={line.articleId} onChange={(e) => updateLine(index, { articleId: e.target.value })} className="w-full rounded-lg border border-[#3E2010]/20 bg-[#FBF9F6] px-2 py-2 text-xs dark:bg-[#261C18]">
                      <option value="">Selecciona un insumo</option>
                      {insumos.map((item) => <option key={item.id} value={item.id}>{item.nombre} ({item.unidad})</option>)}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-[#8C6D58]">Cantidad {article ? '(' + article.unidad + ')' : ''}</label>
                    <input type="number" min="0.0001" step="any" value={line.quantity} onChange={(e) => updateLine(index, { quantity: Number(e.target.value) })} className="w-full rounded-lg border border-[#3E2010]/20 bg-[#FBF9F6] px-2 py-2 text-xs dark:bg-[#261C18]" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-semibold text-[#8C6D58]">Costo total ({currency})</label>
                    <input type="number" min="0" step="0.01" value={line.totalCost} onChange={(e) => updateLine(index, { totalCost: Number(e.target.value) })} className="w-full rounded-lg border border-[#3E2010]/20 bg-[#FBF9F6] px-2 py-2 text-xs dark:bg-[#261C18]" />
                  </div>
                  <button type="button" disabled={lines.length === 1} onClick={() => setLines((previous) => previous.filter((_, i) => i !== index))} className="rounded-lg p-2 text-red-500 hover:bg-red-50 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#F1ECE4] p-3 dark:bg-[#261C18]">
            <span className="text-xs font-semibold text-[#5C3D2E] dark:text-[#D7C5B8]">Total de la compra</span>
            <strong className="font-mono text-lg text-[#2C1810] dark:text-[#F1EAE4]">{total.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}</strong>
          </div>
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-xl border border-[#3E2010]/20 px-4 py-2.5 text-xs font-semibold text-[#5C3D2E]">Cancelar</button>
            <button type="submit" className="rounded-xl bg-[#3E2010] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#28150A]">Guardar compra</button>
          </div>
        </form>
      </div>
    </div>
  );
};

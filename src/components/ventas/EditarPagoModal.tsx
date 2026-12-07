import React, { useState, useEffect } from 'react';
import { useApp } from '../../context/AppContext';
import { Venta, MetodoPago } from '../../types';
import {
  X,
  CheckCircle2,
  AlertCircle,
  DollarSign,
  Clock,
  KeyRound,
  Sparkles,
  CreditCard,
  User,
  Package,
} from 'lucide-react';
import confetti from 'canvas-confetti';

interface EditarPagoModalProps {
  isOpen: boolean;
  onClose: () => void;
  venta: Venta | null;
}

export const EditarPagoModal: React.FC<EditarPagoModalProps> = ({
  isOpen,
  onClose,
  venta,
}) => {
  const { editVentaPayment, executeWithAdminAuth, formatMoney, config, payments } = useApp();

  const [unidadesPagadas, setUnidadesPagadas] = useState<number>(0);
  const [paidProductUnitIds, setPaidProductUnitIds] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [metodoPago, setMetodoPago] = useState<MetodoPago>('Pago Móvil');
  const [paymentCurrency, setPaymentCurrency] = useState<'USD' | 'VES'>(config.monedaPrincipal === '$' ? 'USD' : 'VES');
  const [referenciaPago, setReferenciaPago] = useState<string>('');
  const [nota, setNota] = useState<string>('');

  useEffect(() => {
    if (venta) {
      const paidIds = venta.paidProductUnitIds ?? (venta.productUnitIds ?? []).slice(0, venta.unidadesPagadas);
      setPaidProductUnitIds(paidIds);
      setUnidadesPagadas(venta.productUnitIds?.length ? paidIds.length : venta.unidadesPagadas);
      setFormError(null);
      setMetodoPago(venta.metodoPago);
      setPaymentCurrency(config.monedaPrincipal === '$' ? 'USD' : 'VES');
      setReferenciaPago(venta.referenciaPago || '');
      setNota(venta.nota || '');
    }
  }, [venta, isOpen]);

  if (!isOpen || !venta) return null;

  const hasIndividualUnits = (venta.productUnitIds?.length ?? 0) > 0;
  const salePayments = payments.filter((payment) => payment.saleId === venta.id).sort((a,b)=>new Date(a.paidAt).getTime()-new Date(b.paidAt).getTime());
  const totalCompradas = venta.cantidadComprada;
  const unidadesSinPagar = Math.max(0, totalCompradas - unidadesPagadas);
  const montoPagado = unidadesPagadas * venta.precioUnitario;
  const montoPendiente = unidadesSinPagar * venta.precioUnitario;
  const previouslyPaidIds = venta.paidProductUnitIds ?? [];
  const newPaidCount = hasIndividualUnits ? paidProductUnitIds.filter((id) => !previouslyPaidIds.includes(id)).length : Math.max(0, unidadesPagadas - venta.unidadesPagadas);
  const unitPriceUsd = venta.precioUnitarioUsd ?? (config.monedaPrincipal === '$' ? venta.precioUnitario : venta.precioUnitario / Math.max(config.tasaCambioBsUSD, 0.000001));
  const montoPagadoUsd = venta.montoPagadoUsd ?? unitPriceUsd * venta.unidadesPagadas;
  const montoPendienteUsd = venta.montoPendienteUsd ?? unitPriceUsd * unidadesSinPagar;
  const newPaymentUsd = unitPriceUsd * newPaidCount;
  const newPaymentOriginal = paymentCurrency === 'USD' ? newPaymentUsd : newPaymentUsd * config.tasaCambioBsUSD;
  const estaCompletamentePagado = unidadesSinPagar === 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPaidCount <= 0) {
      setFormError('Selecciona al menos una unidad pendiente para registrar un nuevo cobro.');
      return;
    }

    executeWithAdminAuth(() => {
      const result = editVentaPayment(venta.id, {
        unidadesPagadas,
        paidProductUnitIds: hasIndividualUnits ? paidProductUnitIds : undefined,
        paymentCurrency,
        metodoPago,
        referenciaPago,
        nota,
      });
      if (!result.success) {
        setFormError(result.error || 'No se pudo actualizar el pago.');
        return;
      }

      if (estaCompletamentePagado) {
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.6 },
          colors: ['#16A34A', '#3E2010', '#E8C39E'],
        });
      }

      onClose();
    }, `actualizar el pago de ${venta.clienteNombre} (${unidadesPagadas} de ${totalCompradas} unidades pagadas)`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs overflow-y-auto animate-in fade-in duration-150">
      <div className="w-full max-w-md bg-white dark:bg-[#1E1714] rounded-3xl shadow-2xl border border-[#3E2010]/20 dark:border-[#52301A] overflow-hidden my-6">
        {/* Header */}
        <div className="bg-[#3E2010] text-[#FBF9F6] px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[#552D17] rounded-xl text-amber-400">
              <DollarSign className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display font-bold text-sm sm:text-base">
                Editar Pago & Unidades
              </h3>
              <p className="text-[11px] text-[#D8B490]">
                Cliente: <span className="font-semibold text-white">{venta.clienteNombre}</span>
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

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {formError && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">{formError}</div>}
          {/* Resumen del pedido del cliente */}
          <div className="p-3.5 bg-[#FAF7F2] dark:bg-[#261C18] rounded-2xl border border-[#3E2010]/10 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#2C1810] dark:text-[#F1EAE4] flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5 text-amber-700" />
                {venta.productoNombre}
              </span>
              <span className="font-mono font-bold text-[#3E2010] dark:text-[#E8C39E]">
                {formatMoney(venta.montoTotal)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-[#8C6D58]">
              <span>Cantidad comprada: {totalCompradas} unidades</span>
              <span>Precio unitario: {formatMoney(venta.precioUnitario)} c/u</span>
            </div>
          </div>

          {/* Selector de unidades pagadas */}
          <div className="space-y-2">
            {hasIndividualUnits ? (
              <>
                <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Selecciona las unidades completas que el cliente ya pagó:</label>
                <div className="max-h-44 space-y-1 overflow-y-auto rounded-xl border border-[#3E2010]/15 bg-[#FBF9F6] p-2 dark:bg-[#261C18]">
                  {(venta.productUnitIds ?? []).map((unitId) => (
                    <label key={unitId} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-xs hover:bg-white dark:hover:bg-[#1E1714]">
                      <input type="checkbox" checked={paidProductUnitIds.includes(unitId)} disabled={previouslyPaidIds.includes(unitId)} onChange={(e) => {
                        const next = e.target.checked ? [...paidProductUnitIds, unitId] : paidProductUnitIds.filter((id) => id !== unitId);
                        setPaidProductUnitIds(next);
                        setUnidadesPagadas(next.length);
                        if (next.length > previouslyPaidIds.length && metodoPago === 'Ninguno') setMetodoPago('Efectivo');
                      }} />
                      <span className="font-mono">Unidad {unitId.slice(-8).toUpperCase()}</span>
                      <span className="ml-auto text-[10px] text-[#8C6D58]">{previouslyPaidIds.includes(unitId) ? 'Pago ya registrado' : 'Pago completo: ' + formatMoney(venta.precioUnitario)}</span>
                    </label>
                  ))}
                </div>
                <p className="text-[10px] text-[#8C6D58]">Cada casilla representa el pago completo de una unidad; no se permiten abonos parciales sobre una misma unidad.</p>
              </>
            ) : (
              <>
                <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898] flex items-center justify-between">
                  <span>¿Cuántas unidades ya pagó el cliente?</span>
                  <span className="font-mono text-xs font-bold text-[#3E2010] dark:text-[#E8C39E]">{unidadesPagadas} de {totalCompradas} unids</span>
                </label>
                <div className="space-y-2">
                  <div className="flex items-center gap-3">
                    <input type="number" min={venta.unidadesPagadas} max={totalCompradas} required value={unidadesPagadas} onChange={(e) => setUnidadesPagadas(Math.max(0, Math.min(totalCompradas, parseInt(e.target.value) || 0)))} className="w-28 rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2.5 text-center text-lg font-mono font-bold text-[#2C1810] outline-none focus:border-[#3E2010] dark:bg-[#261C18] dark:text-[#F1EAE4]" />
                    <div className="flex flex-1 gap-1.5">
                      <button type="button" onClick={() => setUnidadesPagadas(totalCompradas)} className="flex-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800">Pagó Todo ({totalCompradas})</button>
                      <button type="button" onClick={() => setUnidadesPagadas((prev) => Math.min(totalCompradas, prev + 1))} className="rounded-xl bg-[#F1ECE4] px-3 py-2 text-xs font-semibold text-[#5C3D2E]">+1</button>
                      <button type="button" disabled={venta.unidadesPagadas > 0} onClick={() => setUnidadesPagadas(0)} className="rounded-xl border border-red-200 disabled:opacity-30 bg-red-50 px-2.5 py-2 text-xs font-semibold text-red-700">Debe (0)</button>
                    </div>
                  </div>
                  <input type="range" min={venta.unidadesPagadas} max={totalCompradas} value={unidadesPagadas} onChange={(e) => setUnidadesPagadas(parseInt(e.target.value) || 0)} className="w-full cursor-pointer accent-[#3E2010]" />
                </div>
              </>
            )}
            {/* Resumen de estados y montos */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <div className="p-3 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl border border-emerald-200 dark:border-emerald-900/40 text-center">
                <span className="text-[10px] text-emerald-800 dark:text-emerald-300 font-semibold uppercase block">
                  Pagadas ({unidadesPagadas})
                </span>
                <span className="font-mono text-sm font-bold text-emerald-800 dark:text-emerald-300">
                  {formatMoney(montoPagadoUsd, '
                </span>
              </div>

              <div
                className={`p-3 rounded-xl border text-center ${
                  unidadesSinPagar > 0
                    ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/40'
                    : 'bg-stone-50 dark:bg-stone-900 border-stone-200'
                }`}
              >
                <span className="text-[10px] text-amber-800 dark:text-amber-300 font-semibold uppercase block">
                  Pendiente ({unidadesSinPagar})
                </span>
                <span className="font-mono text-sm font-bold text-amber-800 dark:text-amber-300">
                  {formatMoney(montoPendienteUsd, '
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#3E2010]/15 bg-[#F8F6F2] p-3 dark:bg-[#261C18]">
            <span className="block text-[10px] text-[#8C6D58]">Nuevo cobro de esta actualización</span>
            <strong className="block font-mono text-base">{formatMoney(newPaymentOriginal, paymentCurrency === 'USD' ? '$' : 'Bs')}</strong>
            <span className="text-[10px] text-[#8C6D58]">Equivalente: {formatMoney(newPaymentUsd, '$')} · {newPaidCount} unidad(es) · Tasa {config.tasaCambioBsUSD}</span>
          </div>

          <section className="space-y-2 rounded-xl border border-[#3E2010]/15 bg-white p-3 dark:bg-[#1E1613]">
            <h3 className="text-xs font-bold">Historial de cobros</h3>
            {salePayments.length === 0 ? <p className="text-[10px] text-[#8C6D58]">No hay cobros desglosados para esta venta. Puede tratarse de un registro anterior al historial de pagos.</p> : salePayments.map((payment) => (
              <div key={payment.id} className="flex flex-wrap items-start justify-between gap-2 border-t border-[#3E2010]/10 pt-2">
                <div><strong className="block text-[10px]">{new Date(payment.paidAt).toLocaleString('es-VE')} · {payment.method}</strong><span className="text-[9px] text-[#8C6D58]">{payment.unitCount} unidad(es){payment.reference ? ' · Ref. '+payment.reference : ''}</span>{payment.productUnitIds.length>0&&<span className="block max-w-xs truncate text-[9px] text-[#8C6D58]">IDs: {payment.productUnitIds.map(id=>id.slice(-6).toUpperCase()).join(', ')}</span>}</div>
                <div className="text-right"><strong className="block font-mono text-xs">{formatMoney(payment.amountOriginal,payment.currency==='USD'?'$':'Bs')}</strong><span className="text-[9px] text-[#8C6D58]">{formatMoney(payment.amountUsd,'$')} · Tasa {payment.exchangeRate}</span></div>
              </div>
            ))}
          </section>

          {/* Método de Pago & Referencia */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
                Método de Pago:
              </label>
              <select
                value={metodoPago}
                onChange={(e) => setMetodoPago(e.target.value as MetodoPago)}
                className="w-full py-2 px-3 bg-[#FBF9F6] dark:bg-[#261C18] border border-[#3E2010]/20 rounded-xl text-xs font-medium text-[#2C1810] dark:text-[#F1EAE4]"
              >
                <option value="Pago Móvil">Pago Móvil</option>
                <option value="Efectivo">Efectivo</option>
                <option value="Transferencia">Transferencia</option>
                <option value="Dólares Efectivo">Dólares Efectivo</option>
                <option value="Zelle">Zelle</option>
                <option value="Ninguno">Ninguno (Fiado)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Moneda del cobro:</label>
              <select value={paymentCurrency} onChange={(e)=>setPaymentCurrency(e.target.value as 'USD'|'VES')} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">
                <option value="USD">Dólares (USD)</option><option value="VES">Bolívares (VES)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
                Ref. Comprobante:
              </label>
              <input
                type="text"
                value={referenciaPago}
                onChange={(e) => setReferenciaPago(e.target.value)}
                placeholder="Ej: 9980 o 1234"
                className="w-full py-2 px-3 bg-[#FBF9F6] dark:bg-[#261C18] border border-[#3E2010]/20 rounded-xl text-xs font-mono text-[#2C1810] dark:text-[#F1EAE4]"
              />
            </div>
          </div>

          {/* Nota */}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
              Nota u Observación (Opcional):
            </label>
            <input
              type="text"
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Ej: Pagó la mitad hoy, cancela el resto el viernes"
              className="w-full py-2 px-3 bg-[#FBF9F6] dark:bg-[#261C18] border border-[#3E2010]/20 rounded-xl text-xs text-[#2C1810] dark:text-[#F1EAE4]"
            />
          </div>

          {/* Estado resultante badge */}
          <div className="p-2.5 rounded-xl bg-[#F8F6F2] dark:bg-[#261C18] border border-[#3E2010]/10 flex items-center justify-between text-xs">
            <span className="text-[#8C6D58]">Nuevo Estado:</span>
            <span
              className={`px-2.5 py-0.5 rounded-full font-bold text-xs flex items-center gap-1 ${
                estaCompletamentePagado
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : unidadesPagadas > 0
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
              }`}
            >
              {estaCompletamentePagado ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" /> Pagado Completo
                </>
              ) : unidadesPagadas > 0 ? (
                <>
                  <Clock className="w-3.5 h-3.5" /> Pago Parcial ({unidadesSinPagar} pendientes)
                </>
              ) : (
                <>
                  <AlertCircle className="w-3.5 h-3.5" /> Sin Pagar
                </>
              )}
            </span>
          </div>

          {/* Botones de acción */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#3E2010]/10">
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-4 text-xs font-medium text-[#6B4B38] bg-[#F1ECE4] rounded-xl hover:bg-[#E7DFD4]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="py-2.5 px-6 text-xs font-semibold text-white bg-[#3E2010] hover:bg-[#2C160B] rounded-xl shadow-xs flex items-center gap-1.5"
            >
              <KeyRound className="w-4 h-4 text-amber-400" />
              <span>Guardar Pago de Cliente</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
)}
                </span>
              </div>

              <div
                className={`p-3 rounded-xl border text-center ${
                  unidadesSinPagar > 0
                    ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/40'
                    : 'bg-stone-50 dark:bg-stone-900 border-stone-200'
                }`}
              >
                <span className="text-[10px] text-amber-800 dark:text-amber-300 font-semibold uppercase block">
                  Pendiente ({unidadesSinPagar})
                </span>
                <span className="font-mono text-sm font-bold text-amber-800 dark:text-amber-300">
                  {formatMoney(montoPendiente)}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#3E2010]/15 bg-[#F8F6F2] p-3 dark:bg-[#261C18]">
            <span className="block text-[10px] text-[#8C6D58]">Nuevo cobro de esta actualización</span>
            <strong className="block font-mono text-base">{formatMoney(newPaymentOriginal, paymentCurrency === 'USD' ? '$' : 'Bs')}</strong>
            <span className="text-[10px] text-[#8C6D58]">Equivalente: {formatMoney(newPaymentUsd, '$')} · {newPaidCount} unidad(es) · Tasa {config.tasaCambioBsUSD}</span>
          </div>

          <section className="space-y-2 rounded-xl border border-[#3E2010]/15 bg-white p-3 dark:bg-[#1E1613]">
            <h3 className="text-xs font-bold">Historial de cobros</h3>
            {salePayments.length === 0 ? <p className="text-[10px] text-[#8C6D58]">No hay cobros desglosados para esta venta. Puede tratarse de un registro anterior al historial de pagos.</p> : salePayments.map((payment) => (
              <div key={payment.id} className="flex flex-wrap items-start justify-between gap-2 border-t border-[#3E2010]/10 pt-2">
                <div><strong className="block text-[10px]">{new Date(payment.paidAt).toLocaleString('es-VE')} · {payment.method}</strong><span className="text-[9px] text-[#8C6D58]">{payment.unitCount} unidad(es){payment.reference ? ' · Ref. '+payment.reference : ''}</span>{payment.productUnitIds.length>0&&<span className="block max-w-xs truncate text-[9px] text-[#8C6D58]">IDs: {payment.productUnitIds.map(id=>id.slice(-6).toUpperCase()).join(', ')}</span>}</div>
                <div className="text-right"><strong className="block font-mono text-xs">{formatMoney(payment.amountOriginal,payment.currency==='USD'?'$':'Bs')}</strong><span className="text-[9px] text-[#8C6D58]">{formatMoney(payment.amountUsd,'$')} · Tasa {payment.exchangeRate}</span></div>
              </div>
            ))}
          </section>

          {/* Método de Pago & Referencia */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
                Método de Pago:
              </label>
              <select
                value={metodoPago}
                onChange={(e) => setMetodoPago(e.target.value as MetodoPago)}
                className="w-full py-2 px-3 bg-[#FBF9F6] dark:bg-[#261C18] border border-[#3E2010]/20 rounded-xl text-xs font-medium text-[#2C1810] dark:text-[#F1EAE4]"
              >
                <option value="Pago Móvil">Pago Móvil</option>
                <option value="Efectivo">Efectivo</option>
                <option value="Transferencia">Transferencia</option>
                <option value="Dólares Efectivo">Dólares Efectivo</option>
                <option value="Zelle">Zelle</option>
                <option value="Ninguno">Ninguno (Fiado)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Moneda del cobro:</label>
              <select value={paymentCurrency} onChange={(e)=>setPaymentCurrency(e.target.value as 'USD'|'VES')} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">
                <option value="USD">Dólares (USD)</option><option value="VES">Bolívares (VES)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
                Ref. Comprobante:
              </label>
              <input
                type="text"
                value={referenciaPago}
                onChange={(e) => setReferenciaPago(e.target.value)}
                placeholder="Ej: 9980 o 1234"
                className="w-full py-2 px-3 bg-[#FBF9F6] dark:bg-[#261C18] border border-[#3E2010]/20 rounded-xl text-xs font-mono text-[#2C1810] dark:text-[#F1EAE4]"
              />
            </div>
          </div>

          {/* Nota */}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
              Nota u Observación (Opcional):
            </label>
            <input
              type="text"
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Ej: Pagó la mitad hoy, cancela el resto el viernes"
              className="w-full py-2 px-3 bg-[#FBF9F6] dark:bg-[#261C18] border border-[#3E2010]/20 rounded-xl text-xs text-[#2C1810] dark:text-[#F1EAE4]"
            />
          </div>

          {/* Estado resultante badge */}
          <div className="p-2.5 rounded-xl bg-[#F8F6F2] dark:bg-[#261C18] border border-[#3E2010]/10 flex items-center justify-between text-xs">
            <span className="text-[#8C6D58]">Nuevo Estado:</span>
            <span
              className={`px-2.5 py-0.5 rounded-full font-bold text-xs flex items-center gap-1 ${
                estaCompletamentePagado
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : unidadesPagadas > 0
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
              }`}
            >
              {estaCompletamentePagado ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" /> Pagado Completo
                </>
              ) : unidadesPagadas > 0 ? (
                <>
                  <Clock className="w-3.5 h-3.5" /> Pago Parcial ({unidadesSinPagar} pendientes)
                </>
              ) : (
                <>
                  <AlertCircle className="w-3.5 h-3.5" /> Sin Pagar
                </>
              )}
            </span>
          </div>

          {/* Botones de acción */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#3E2010]/10">
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-4 text-xs font-medium text-[#6B4B38] bg-[#F1ECE4] rounded-xl hover:bg-[#E7DFD4]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="py-2.5 px-6 text-xs font-semibold text-white bg-[#3E2010] hover:bg-[#2C160B] rounded-xl shadow-xs flex items-center gap-1.5"
            >
              <KeyRound className="w-4 h-4 text-amber-400" />
              <span>Guardar Pago de Cliente</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
)}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#3E2010]/15 bg-[#F8F6F2] p-3 dark:bg-[#261C18]">
            <span className="block text-[10px] text-[#8C6D58]">Nuevo cobro de esta actualización</span>
            <strong className="block font-mono text-base">{formatMoney(newPaymentOriginal, paymentCurrency === 'USD' ? '$' : 'Bs')}</strong>
            <span className="text-[10px] text-[#8C6D58]">Equivalente: {formatMoney(newPaymentUsd, '$')} · {newPaidCount} unidad(es) · Tasa {config.tasaCambioBsUSD}</span>
          </div>

          <section className="space-y-2 rounded-xl border border-[#3E2010]/15 bg-white p-3 dark:bg-[#1E1613]">
            <h3 className="text-xs font-bold">Historial de cobros</h3>
            {salePayments.length === 0 ? <p className="text-[10px] text-[#8C6D58]">No hay cobros desglosados para esta venta. Puede tratarse de un registro anterior al historial de pagos.</p> : salePayments.map((payment) => (
              <div key={payment.id} className="flex flex-wrap items-start justify-between gap-2 border-t border-[#3E2010]/10 pt-2">
                <div><strong className="block text-[10px]">{new Date(payment.paidAt).toLocaleString('es-VE')} · {payment.method}</strong><span className="text-[9px] text-[#8C6D58]">{payment.unitCount} unidad(es){payment.reference ? ' · Ref. '+payment.reference : ''}</span>{payment.productUnitIds.length>0&&<span className="block max-w-xs truncate text-[9px] text-[#8C6D58]">IDs: {payment.productUnitIds.map(id=>id.slice(-6).toUpperCase()).join(', ')}</span>}</div>
                <div className="text-right"><strong className="block font-mono text-xs">{formatMoney(payment.amountOriginal,payment.currency==='USD'?'$':'Bs')}</strong><span className="text-[9px] text-[#8C6D58]">{formatMoney(payment.amountUsd,'$')} · Tasa {payment.exchangeRate}</span></div>
              </div>
            ))}
          </section>

          {/* Método de Pago & Referencia */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
                Método de Pago:
              </label>
              <select
                value={metodoPago}
                onChange={(e) => setMetodoPago(e.target.value as MetodoPago)}
                className="w-full py-2 px-3 bg-[#FBF9F6] dark:bg-[#261C18] border border-[#3E2010]/20 rounded-xl text-xs font-medium text-[#2C1810] dark:text-[#F1EAE4]"
              >
                <option value="Pago Móvil">Pago Móvil</option>
                <option value="Efectivo">Efectivo</option>
                <option value="Transferencia">Transferencia</option>
                <option value="Dólares Efectivo">Dólares Efectivo</option>
                <option value="Zelle">Zelle</option>
                <option value="Ninguno">Ninguno (Fiado)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Moneda del cobro:</label>
              <select value={paymentCurrency} onChange={(e)=>setPaymentCurrency(e.target.value as 'USD'|'VES')} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">
                <option value="USD">Dólares (USD)</option><option value="VES">Bolívares (VES)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
                Ref. Comprobante:
              </label>
              <input
                type="text"
                value={referenciaPago}
                onChange={(e) => setReferenciaPago(e.target.value)}
                placeholder="Ej: 9980 o 1234"
                className="w-full py-2 px-3 bg-[#FBF9F6] dark:bg-[#261C18] border border-[#3E2010]/20 rounded-xl text-xs font-mono text-[#2C1810] dark:text-[#F1EAE4]"
              />
            </div>
          </div>

          {/* Nota */}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
              Nota u Observación (Opcional):
            </label>
            <input
              type="text"
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Ej: Pagó la mitad hoy, cancela el resto el viernes"
              className="w-full py-2 px-3 bg-[#FBF9F6] dark:bg-[#261C18] border border-[#3E2010]/20 rounded-xl text-xs text-[#2C1810] dark:text-[#F1EAE4]"
            />
          </div>

          {/* Estado resultante badge */}
          <div className="p-2.5 rounded-xl bg-[#F8F6F2] dark:bg-[#261C18] border border-[#3E2010]/10 flex items-center justify-between text-xs">
            <span className="text-[#8C6D58]">Nuevo Estado:</span>
            <span
              className={`px-2.5 py-0.5 rounded-full font-bold text-xs flex items-center gap-1 ${
                estaCompletamentePagado
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : unidadesPagadas > 0
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
              }`}
            >
              {estaCompletamentePagado ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" /> Pagado Completo
                </>
              ) : unidadesPagadas > 0 ? (
                <>
                  <Clock className="w-3.5 h-3.5" /> Pago Parcial ({unidadesSinPagar} pendientes)
                </>
              ) : (
                <>
                  <AlertCircle className="w-3.5 h-3.5" /> Sin Pagar
                </>
              )}
            </span>
          </div>

          {/* Botones de acción */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#3E2010]/10">
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-4 text-xs font-medium text-[#6B4B38] bg-[#F1ECE4] rounded-xl hover:bg-[#E7DFD4]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="py-2.5 px-6 text-xs font-semibold text-white bg-[#3E2010] hover:bg-[#2C160B] rounded-xl shadow-xs flex items-center gap-1.5"
            >
              <KeyRound className="w-4 h-4 text-amber-400" />
              <span>Guardar Pago de Cliente</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
)}
                </span>
              </div>

              <div
                className={`p-3 rounded-xl border text-center ${
                  unidadesSinPagar > 0
                    ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/40'
                    : 'bg-stone-50 dark:bg-stone-900 border-stone-200'
                }`}
              >
                <span className="text-[10px] text-amber-800 dark:text-amber-300 font-semibold uppercase block">
                  Pendiente ({unidadesSinPagar})
                </span>
                <span className="font-mono text-sm font-bold text-amber-800 dark:text-amber-300">
                  {formatMoney(montoPendiente)}
                </span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#3E2010]/15 bg-[#F8F6F2] p-3 dark:bg-[#261C18]">
            <span className="block text-[10px] text-[#8C6D58]">Nuevo cobro de esta actualización</span>
            <strong className="block font-mono text-base">{formatMoney(newPaymentOriginal, paymentCurrency === 'USD' ? '$' : 'Bs')}</strong>
            <span className="text-[10px] text-[#8C6D58]">Equivalente: {formatMoney(newPaymentUsd, '$')} · {newPaidCount} unidad(es) · Tasa {config.tasaCambioBsUSD}</span>
          </div>

          <section className="space-y-2 rounded-xl border border-[#3E2010]/15 bg-white p-3 dark:bg-[#1E1613]">
            <h3 className="text-xs font-bold">Historial de cobros</h3>
            {salePayments.length === 0 ? <p className="text-[10px] text-[#8C6D58]">No hay cobros desglosados para esta venta. Puede tratarse de un registro anterior al historial de pagos.</p> : salePayments.map((payment) => (
              <div key={payment.id} className="flex flex-wrap items-start justify-between gap-2 border-t border-[#3E2010]/10 pt-2">
                <div><strong className="block text-[10px]">{new Date(payment.paidAt).toLocaleString('es-VE')} · {payment.method}</strong><span className="text-[9px] text-[#8C6D58]">{payment.unitCount} unidad(es){payment.reference ? ' · Ref. '+payment.reference : ''}</span>{payment.productUnitIds.length>0&&<span className="block max-w-xs truncate text-[9px] text-[#8C6D58]">IDs: {payment.productUnitIds.map(id=>id.slice(-6).toUpperCase()).join(', ')}</span>}</div>
                <div className="text-right"><strong className="block font-mono text-xs">{formatMoney(payment.amountOriginal,payment.currency==='USD'?'$':'Bs')}</strong><span className="text-[9px] text-[#8C6D58]">{formatMoney(payment.amountUsd,'$')} · Tasa {payment.exchangeRate}</span></div>
              </div>
            ))}
          </section>

          {/* Método de Pago & Referencia */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
                Método de Pago:
              </label>
              <select
                value={metodoPago}
                onChange={(e) => setMetodoPago(e.target.value as MetodoPago)}
                className="w-full py-2 px-3 bg-[#FBF9F6] dark:bg-[#261C18] border border-[#3E2010]/20 rounded-xl text-xs font-medium text-[#2C1810] dark:text-[#F1EAE4]"
              >
                <option value="Pago Móvil">Pago Móvil</option>
                <option value="Efectivo">Efectivo</option>
                <option value="Transferencia">Transferencia</option>
                <option value="Dólares Efectivo">Dólares Efectivo</option>
                <option value="Zelle">Zelle</option>
                <option value="Ninguno">Ninguno (Fiado)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">Moneda del cobro:</label>
              <select value={paymentCurrency} onChange={(e)=>setPaymentCurrency(e.target.value as 'USD'|'VES')} className="w-full rounded-xl border border-[#3E2010]/20 bg-[#FBF9F6] px-3 py-2 text-xs dark:bg-[#261C18]">
                <option value="USD">Dólares (USD)</option><option value="VES">Bolívares (VES)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
                Ref. Comprobante:
              </label>
              <input
                type="text"
                value={referenciaPago}
                onChange={(e) => setReferenciaPago(e.target.value)}
                placeholder="Ej: 9980 o 1234"
                className="w-full py-2 px-3 bg-[#FBF9F6] dark:bg-[#261C18] border border-[#3E2010]/20 rounded-xl text-xs font-mono text-[#2C1810] dark:text-[#F1EAE4]"
              />
            </div>
          </div>

          {/* Nota */}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-[#5C3D2E] dark:text-[#C5A898]">
              Nota u Observación (Opcional):
            </label>
            <input
              type="text"
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Ej: Pagó la mitad hoy, cancela el resto el viernes"
              className="w-full py-2 px-3 bg-[#FBF9F6] dark:bg-[#261C18] border border-[#3E2010]/20 rounded-xl text-xs text-[#2C1810] dark:text-[#F1EAE4]"
            />
          </div>

          {/* Estado resultante badge */}
          <div className="p-2.5 rounded-xl bg-[#F8F6F2] dark:bg-[#261C18] border border-[#3E2010]/10 flex items-center justify-between text-xs">
            <span className="text-[#8C6D58]">Nuevo Estado:</span>
            <span
              className={`px-2.5 py-0.5 rounded-full font-bold text-xs flex items-center gap-1 ${
                estaCompletamentePagado
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : unidadesPagadas > 0
                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
              }`}
            >
              {estaCompletamentePagado ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" /> Pagado Completo
                </>
              ) : unidadesPagadas > 0 ? (
                <>
                  <Clock className="w-3.5 h-3.5" /> Pago Parcial ({unidadesSinPagar} pendientes)
                </>
              ) : (
                <>
                  <AlertCircle className="w-3.5 h-3.5" /> Sin Pagar
                </>
              )}
            </span>
          </div>

          {/* Botones de acción */}
          <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#3E2010]/10">
            <button
              type="button"
              onClick={onClose}
              className="py-2.5 px-4 text-xs font-medium text-[#6B4B38] bg-[#F1ECE4] rounded-xl hover:bg-[#E7DFD4]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="py-2.5 px-6 text-xs font-semibold text-white bg-[#3E2010] hover:bg-[#2C160B] rounded-xl shadow-xs flex items-center gap-1.5"
            >
              <KeyRound className="w-4 h-4 text-amber-400" />
              <span>Guardar Pago de Cliente</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

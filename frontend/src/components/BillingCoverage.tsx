import { useState } from 'react';
import { api } from '../api/client';
import { useApi } from '../api/useApi';
import { useBillingRefresh } from '../api/useBillingRefresh';
import { dateTimeShort, money } from '../lib/format';
import { billingPaymentMessage, type BillingPaymentState } from '../lib/billing';
import { ConfirmDialog } from './ConfirmDialog';

type Coverage = {
  status: 'TRIALING' | 'EXPIRED' | 'GRANDFATHERED' | 'ACTIVE';
  daysRemaining: number | null;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  maximumHotels: number | null;
  maximumRoomsPerHotel: number | null;
  maximumUsersPerHotel: number | null;
  paidAccessTesting: boolean;
  paymentState?: BillingPaymentState;
  testCheckout?: { available: boolean; monthlyPrice: string | null; currency: string | null; unavailableReason?: string | null };
  hotels: Array<{ id: number; name: string; covered: boolean; activeRooms: number; activeUsers: number }>;
};

export function BillingCoverage() {
  const { data, error, loading, reload, refresh } = useApi<{ data: Coverage }>('/billing/coverage');
  const [selection, setSelection] = useState<number[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [checkoutConfirm, setCheckoutConfirm] = useState(false);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [payerEmail, setPayerEmail] = useState('');
  const coverage = data?.data;
  useBillingRefresh(coverage?.status === 'EXPIRED' ? coverage.paymentState?.status : undefined, refresh);
  const paymentMessage = coverage?.status === 'EXPIRED' ? billingPaymentMessage(coverage.paymentState) : null;
  const checkoutInProgress = coverage?.paymentState?.status === 'PENDING' || coverage?.paymentState?.status === 'REVIEW' || coverage?.paymentState?.status === 'CONFIRMED';
  const selected = selection ?? coverage?.hotels.filter((hotel) => hotel.covered).map((hotel) => hotel.id) ?? [];

  async function save() {
    setSaving(true);
    setSaveError(null);
    try {
      await api('/billing/coverage', { method: 'PUT', body: { companyIds: selected } });
      setConfirm(false);
      setSelection(null);
      setSaved(true);
      reload();
      window.dispatchEvent(new Event('billing:coverage-updated'));
    } catch (err) {
      setSaveError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function startCheckout() {
    setCheckoutBusy(true);
    setCheckoutError(null);
    try {
      const result = await api<{ data: { checkoutUrl: string } }>('/billing/checkout', { method: 'POST', body: { payerEmail: payerEmail.trim() } });
      openCheckout(result.data.checkoutUrl);
    } catch (err) {
      setCheckoutError((err as Error).message);
      setCheckoutBusy(false);
    }
  }

  function openCheckout(checkoutUrl: string) {
    const url = new URL(checkoutUrl);
    if (url.protocol !== 'https:' || url.username || url.password || (url.hostname !== 'mercadopago.com.ar' && !url.hostname.endsWith('.mercadopago.com.ar'))) throw new Error('La dirección de pago no es válida.');
    window.location.assign(url.toString());
  }

  function resumeCheckout() {
    if (!coverage?.paymentState?.checkoutUrl) return;
    try { openCheckout(coverage.paymentState.checkoutUrl); } catch (err) { setCheckoutError((err as Error).message); }
  }

  if (loading) return <p>Cargando suscripción…</p>;
  if (!coverage) return <div className="alert alert-danger">{error ?? 'No se pudo cargar la suscripción.'} <button type="button" className="btn btn-sm btn-outline-danger" onClick={reload}>Reintentar</button></div>;

  return <div className="d-grid gap-4">
    {error && <div className="alert alert-warning" role="status">No pudimos actualizar el estado: {error} <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => { void refresh(); }}>Reintentar</button></div>}
    <section className="card shadow-sm" aria-labelledby="subscription-status-title"><div className="card-body p-4">
      <h2 id="subscription-status-title" className="h5">Tu suscripción</h2>
      <p className="mb-1 fw-semibold">{coverage.status === 'GRANDFATHERED' ? 'Acceso anterior sin vencimiento' : coverage.status === 'EXPIRED' ? paymentMessage ? 'Tu suscripción está en verificación' : 'Tu prueba gratuita terminó' : coverage.status === 'ACTIVE' ? `Plan LAIXIA activo${coverage.paidAccessTesting ? ' · prueba interna' : ''}` : `Prueba gratuita · ${coverage.daysRemaining} días restantes`}</p>
      {coverage.status === 'ACTIVE' && coverage.currentPeriodEnd && <p className="text-secondary mb-0">Período vigente hasta {dateTimeShort(coverage.currentPeriodEnd)}.</p>}
      {coverage.status !== 'ACTIVE' && coverage.status !== 'GRANDFATHERED' && coverage.trialEndsAt && <p className="text-secondary mb-0">El período de prueba finaliza el {dateTimeShort(coverage.trialEndsAt)}.</p>}
      {paymentMessage && <div className="alert alert-info mt-3 mb-0" role="status" aria-live="polite">
        {coverage.paymentState?.status === 'PENDING' && <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />}
        {paymentMessage}
        {coverage.paymentState?.status === 'CONFIRMED' && !coverage.paidAccessTesting && <p className="small mt-2 mb-0">En el backend de testing debe estar habilitado BILLING_PAID_ACCESS_TESTING para activar el acceso de los pagos verificados.</p>}
        <div className="d-flex flex-wrap gap-2 mt-3">
          <button type="button" className="btn btn-sm btn-outline-primary" onClick={() => { void refresh(); }}>Verificar estado</button>
          {coverage.paymentState?.checkoutUrl && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={resumeCheckout}>Retomar checkout si no completaste el pago</button>}
        </div>
        {checkoutError && <p className="text-danger mt-2 mb-0">{checkoutError}</p>}
      </div>}
    </div></section>

    <section aria-labelledby="subscription-plans-title">
      <h2 id="subscription-plans-title" className="h5 mb-3">Conocé los planes</h2>
      <div className="row g-3">
        <div className="col-md-6"><div className="card h-100 shadow-sm border-primary"><div className="card-body p-4 d-flex flex-column">
          <div className="d-flex align-items-center justify-content-between gap-2"><h3 className="h5 mb-0">LAIXIA</h3><span className="badge text-bg-primary">Plan base</span></div>
          <p className="mt-3 mb-1"><strong className="fs-3">{money(15000)}</strong><span className="text-secondary"> / mes</span></p>
          <p className="small text-secondary">Precio comercial del plan. El checkout disponible en esta etapa es de prueba.</p>
          <ul className="list-unstyled d-grid gap-2 mt-2 mb-0"><li>✓ 1 hotel cubierto</li><li>✓ Hasta 5 habitaciones activas</li><li>✓ Hasta 3 usuarios activos</li></ul>
          <p className="mt-auto pt-3 mb-0 small text-secondary">La prueba gratuita incluye estos mismos límites.</p>
        </div></div></div>
        <div className="col-md-6"><div className="card h-100 shadow-sm"><div className="card-body p-4 d-flex flex-column">
          <div className="d-flex align-items-center justify-content-between gap-2"><h3 className="h5 mb-0">LAIXIA Multihotel</h3><span className="badge text-bg-secondary">Próximamente</span></div>
          <p className="mt-3 mb-1"><strong className="fs-3">{money(20000)}</strong><span className="text-secondary"> / mes</span></p>
          <p className="small text-secondary">Todavía no se puede contratar ni crear hoteles adicionales.</p>
          <ul className="list-unstyled d-grid gap-2 mt-2 mb-0"><li>✓ Hasta 3 hoteles</li><li>✓ Hasta 10 habitaciones activas por hotel</li><li>✓ Hasta 5 usuarios activos por hotel</li></ul>
          <p className="mt-auto pt-3 mb-0 small text-secondary">La contratación estará disponible más adelante.</p>
        </div></div></div>
      </div>
    </section>

    <section className="card shadow-sm" aria-labelledby="subscription-hotels-title"><div className="card-body p-4">
      <h2 id="subscription-hotels-title" className="h5">Hotel cubierto</h2>
      <p className="text-secondary">Elegí cuál de tus hoteles existentes utiliza el plan. Los demás conservan sus datos, pero no pueden realizar operaciones.</p>
      {saved && <div className="alert alert-success">Cobertura actualizada.</div>}
      <fieldset disabled={coverage.maximumHotels === null || saving}>
        <legend className="visually-hidden">Seleccionar hotel cubierto</legend>
        {coverage.hotels.map((hotel) => <div className="form-check border rounded p-3 ps-5 mb-2" key={hotel.id}>
          <input className="form-check-input" type="radio" name="covered-hotel" id={`billing-hotel-${hotel.id}`} checked={selected[0] === hotel.id && selected.length === 1}
            onChange={() => { setSaved(false); setSelection([hotel.id]); }} />
          <label className="form-check-label w-100" htmlFor={`billing-hotel-${hotel.id}`}>
            <strong>{hotel.name}</strong><span className="d-block text-secondary small">{hotel.activeRooms} / {coverage.maximumRoomsPerHotel ?? '∞'} habitaciones activas · {hotel.activeUsers} / {coverage.maximumUsersPerHotel ?? '∞'} usuarios activos</span>
          </label>
        </div>)}
        {coverage.maximumHotels !== null && <button type="button" className="btn btn-primary mt-2" disabled={selection === null || selected.length !== 1} onClick={() => { setSaveError(null); setConfirm(true); }}>Guardar hotel cubierto</button>}
      </fieldset>
    </div></section>

    <section className="card border-warning" aria-labelledby="subscription-testing-title"><div className="card-body p-4">
      <h2 id="subscription-testing-title" className="h5">Suscribirme con Mercado Pago · prueba interna</h2>
      {coverage.testCheckout?.available
        ? <p>Este flujo cobra <strong>{money(Number(coverage.testCheckout.monthlyPrice))} de prueba por mes</strong>, no el precio comercial de {money(15000)}. Usá exclusivamente cuentas y medios de pago de prueba; no es una contratación para clientes.</p>
        : <div className="alert alert-warning" role="status">{coverage.testCheckout?.unavailableReason ?? 'El checkout de suscripciones no está configurado en el backend. Revisá la configuración de Mercado Pago del entorno.'}</div>}
      {coverage.status === 'TRIALING' && <p className="text-secondary">Podrás probarlo cuando finalice el período gratuito.</p>}
      <p className="text-secondary">La tarjeta y el medio de pago los elegís directamente en Mercado Pago.</p>
      {!checkoutInProgress && <form onSubmit={(event) => { event.preventDefault(); setCheckoutError(null); setCheckoutConfirm(true); }}>
        <fieldset disabled={!coverage.testCheckout?.available || coverage.status !== 'EXPIRED' || checkoutBusy}>
          <legend className="visually-hidden">Email para el pago de la suscripción</legend>
          <div className="mb-3">
            <label htmlFor="billing-payer-email" className="form-label">Email para el pago</label>
            <input id="billing-payer-email" name="payerEmail" type="email" inputMode="email" autoComplete="off" className="form-control" value={payerEmail} maxLength={254} required aria-describedby="billing-payer-email-help billing-payer-email-testing" placeholder="Ingresá tu email de contacto" onChange={(event) => { setPayerEmail(event.target.value); setCheckoutError(null); }} />
            <div id="billing-payer-email-help" className="form-text">Ingresá tu email de contacto. No necesitás tener una cuenta de Mercado Pago y puede ser distinto al email que usás para ingresar a LAIXIA.</div>
            <div id="billing-payer-email-testing" className="form-text"><strong>Solo para testing:</strong> en este checkout de prueba usá el email de la cuenta compradora creada en Mercado Pago Developers y continuá allí con esa misma cuenta, distinta de la vendedora.</div>
          </div>
          <button type="submit" className="btn btn-outline-warning" disabled={!payerEmail.trim()}>Continuar en Mercado Pago</button>
        </fieldset>
      </form>}
      {checkoutInProgress && <p className="text-secondary mb-0">Ya hay una solicitud registrada. Consultá su estado en «Tu suscripción» antes de iniciar otro pago.</p>}
    </div></section>
    <ConfirmDialog open={confirm} title="Cambiar hotel cubierto" message="El hotel que deje de estar cubierto conservará sus datos, pero no podrá realizar operaciones." confirmLabel="Guardar cobertura" busy={saving} error={saveError} onCancel={() => setConfirm(false)} onConfirm={() => { void save(); }} />
    <ConfirmDialog open={checkoutConfirm} title="Continuar con el checkout de prueba" message={`Vas a continuar con ${payerEmail.trim()} en Mercado Pago para una suscripción de prueba de ${money(Number(coverage.testCheckout?.monthlyPrice))} por mes. Usá exclusivamente cuentas y medios de pago de prueba. La confirmación no activa automáticamente el acceso.`} confirmLabel="Ir a Mercado Pago" busy={checkoutBusy} error={checkoutError} onCancel={() => setCheckoutConfirm(false)} onConfirm={() => { void startCheckout(); }} />
  </div>;
}

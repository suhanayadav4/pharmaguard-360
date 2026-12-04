import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Boxes, Handshake, Plus, Search, Share2, X } from 'lucide-react';
import api from '../api/client';
import { EmptyState, MetricCard, PageHeader, StatusBadge } from '../components/ui';

interface Medicine {
  id: string;
  brandName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
}

interface Listing {
  id: string;
  pharmacyId: string;
  medicineId: string;
  availableQuantity: number;
  askingPrice: number | null;
  isActive: boolean;
  notes?: string;
}

interface Transfer {
  id: string;
  sourcePharmacyId: string;
  destinationPharmacyId: string;
  medicineId: string;
  requestedQuantity: number;
  approvedQuantity?: number;
  status: string;
  createdAt: string;
  requestNotes?: string;
}

type View = 'browse' | 'my-listings' | 'transfers';

function messageFrom(error: unknown) {
  if (isAxiosError(error)) return error.response?.data?.message || error.message;
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

export default function NetworkPage() {
  const [listings, setListings] = useState<Listing[]>([]);
  const [myListings, setMyListings] = useState<Listing[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [incoming, setIncoming] = useState<Transfer[]>([]);
  const [outgoing, setOutgoing] = useState<Transfer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [view, setView] = useState<View>('browse');
  const [search, setSearch] = useState('');
  const [publishOpen, setPublishOpen] = useState(false);
  const [requesting, setRequesting] = useState<Listing | null>(null);
  const [quantity, setQuantity] = useState('1');
  const [publishForm, setPublishForm] = useState({ medicineId: '', quantity: '', askingPrice: '', notes: '' });
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const responses = await Promise.all([
        api.get('/network/listings/search'),
        api.get('/network/listings/mine'),
        api.get('/medicines'),
        api.get('/network/transfers/incoming'),
        api.get('/network/transfers/outgoing'),
      ]);
      setListings(responses[0].data?.data ?? []);
      setMyListings(responses[1].data?.data ?? []);
      setMedicines(responses[2].data?.data ?? []);
      setIncoming(responses[3].data?.data ?? []);
      setOutgoing(responses[4].data?.data ?? []);
      setError('');
    } catch (requestError) {
      setError(messageFrom(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const medicineById = useMemo(() => new Map(medicines.map((medicine) => [medicine.id, medicine])), [medicines]);
  const visibleListings = useMemo(() => listings.filter((listing) => {
    const medicine = medicineById.get(listing.medicineId);
    return !search.trim() || [medicine?.brandName, medicine?.genericName, listing.medicineId]
      .some((value) => value?.toLowerCase().includes(search.trim().toLowerCase()));
  }), [listings, medicineById, search]);

  const publish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await api.post('/network/listings', {
        medicineId: publishForm.medicineId,
        quantity: Number(publishForm.quantity),
        askingPrice: publishForm.askingPrice === '' ? null : Number(publishForm.askingPrice),
        notes: publishForm.notes,
      });
      setSuccess('Your stock listing is now visible to the pharmacy network.');
      setPublishForm({ medicineId: '', quantity: '', askingPrice: '', notes: '' });
      setPublishOpen(false);
      setView('my-listings');
      await refresh();
    } catch (requestError) {
      setError(messageFrom(requestError));
    } finally {
      setSaving(false);
    }
  };

  const requestTransfer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!requesting) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await api.post('/network/transfers/request', {
        sourcePharmacyId: requesting.pharmacyId,
        medicineId: requesting.medicineId,
        quantity: Number(quantity),
      });
      setSuccess('Transfer request sent to the supplying pharmacy.');
      setRequesting(null);
      setQuantity('1');
      setView('transfers');
      await refresh();
    } catch (requestError) {
      setError(messageFrom(requestError));
    } finally {
      setSaving(false);
    }
  };

  const updateTransfer = async (transfer: Transfer, status: string) => {
    setError('');
    setSuccess('');
    try {
      await api.patch(`/network/transfers/${transfer.id}/status`, {
        status,
        approvedQuantity: transfer.requestedQuantity,
      });
      setSuccess(`Transfer marked ${status.toLowerCase()}.`);
      await refresh();
    } catch (requestError) {
      setError(messageFrom(requestError));
    }
  };

  const medicineName = (medicineId: string) => {
    const medicine = medicineById.get(medicineId);
    return medicine ? `${medicine.brandName} · ${medicine.strength}` : `Medicine ${medicineId.slice(0, 8)}`;
  };

  return (
    <div>
      <PageHeader
        eyebrow="Collaborative care"
        title="Pharmacy network"
        description="Find shared stock, coordinate transfers, and keep private pharmacy data protected."
        action={<button className="primary-button" onClick={() => setPublishOpen(true)} disabled={medicines.length === 0}><Plus size={15} /> Share stock</button>}
      />

      <section className="network-hero">
        <div className="network-hero-icon"><Handshake size={23} /></div>
        <div><strong>Share only what you choose</strong><p>Network partners can see listed products and quantities—not your customers, sales, or total inventory.</p></div>
        <Share2 className="network-hero-watermark" size={70} />
      </section>

      {error && <div className="alert-message" role="alert">{error}</div>}
      {success && <div className="success-message" role="status">{success}</div>}

      <section className="metric-grid">
        <MetricCard icon={Share2} label="Shared listings" value={loading ? '—' : listings.length} tone="blue" detail="Visible to the network" />
        <MetricCard icon={ArrowDownLeft} label="Incoming requests" value={loading ? '—' : incoming.filter((item) => item.status === 'REQUESTED').length} tone="amber" detail="Awaiting your response" />
        <MetricCard icon={ArrowUpRight} label="Outgoing requests" value={loading ? '—' : outgoing.length} tone="mint" detail="Sent by your pharmacy" />
        <MetricCard icon={Handshake} label="Medicine catalogue" value={loading ? '—' : medicines.length} tone="rose" detail="Available to share" />
      </section>

      <section className="surface-card">
        <div className="network-toolbar">
          <div className="filter-tabs" role="tablist" aria-label="Network views">
            {([
              ['browse', 'Browse stock'],
              ['my-listings', 'My listings'],
              ['transfers', 'Transfers'],
            ] as const).map(([key, label]) => <button key={key} role="tab" aria-selected={view === key} className={`filter-tab ${view === key ? 'is-active' : ''}`} onClick={() => setView(key)}>{label}</button>)}
          </div>
          {view === 'browse' && <label className="search-field"><Search size={14} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search shared medicines…" aria-label="Search network listings" /></label>}
        </div>

        {loading ? <div className="chart-empty">Loading pharmacy network…</div> : view === 'transfers' ? (
          <div className="transfer-columns">
            <div className="transfer-column">
              <div className="transfer-column-title"><ArrowDownLeft size={15} /> Incoming <span>{incoming.length}</span></div>
              {incoming.length === 0 ? <p className="inline-empty">No incoming requests right now.</p> : incoming.map((transfer) => (
                <article className="transfer-card" key={transfer.id}>
                  <div className="transfer-card-top"><StatusBadge tone={transfer.status === 'REQUESTED' ? 'warning' : 'info'}>{transfer.status}</StatusBadge><span>{new Date(transfer.createdAt).toLocaleDateString()}</span></div>
                  <div className="table-primary">{medicineName(transfer.medicineId)}</div>
                  <div className="table-secondary">From pharmacy {transfer.destinationPharmacyId?.slice(0, 8)} · {transfer.requestedQuantity} requested</div>
                  {transfer.status === 'REQUESTED' && <button className="secondary-button transfer-action" onClick={() => void updateTransfer(transfer, 'APPROVED')}>Approve & reserve</button>}
                  {transfer.status === 'APPROVED' && <button className="secondary-button transfer-action" onClick={() => void updateTransfer(transfer, 'DISPATCHED')}>Mark dispatched</button>}
                  {transfer.status === 'DISPATCHED' && <button className="secondary-button transfer-action" onClick={() => void updateTransfer(transfer, 'RECEIVED')}>Confirm received</button>}
                </article>
              ))}
            </div>
            <div className="transfer-column">
              <div className="transfer-column-title"><ArrowUpRight size={15} /> Outgoing <span>{outgoing.length}</span></div>
              {outgoing.length === 0 ? <p className="inline-empty">Requests you place will appear here.</p> : outgoing.map((transfer) => (
                <article className="transfer-card" key={transfer.id}>
                  <div className="transfer-card-top"><StatusBadge tone={transfer.status === 'REJECTED' ? 'danger' : 'info'}>{transfer.status}</StatusBadge><span>{new Date(transfer.createdAt).toLocaleDateString()}</span></div>
                  <div className="table-primary">{medicineName(transfer.medicineId)}</div>
                  <div className="table-secondary">To pharmacy {transfer.sourcePharmacyId?.slice(0, 8)} · {transfer.requestedQuantity} requested</div>
                </article>
              ))}
            </div>
          </div>
        ) : (view === 'browse' ? visibleListings : myListings).length === 0 ? (
          <EmptyState
            icon={view === 'browse' ? Boxes : Share2}
            title={view === 'browse' ? 'No shared stock yet' : 'No listings from your pharmacy'}
            description={view === 'browse' ? 'When a pharmacy publishes surplus stock, it will appear here. You can also share an eligible item.' : medicines.length ? 'Publish selected stock so nearby pharmacies can find it.' : 'Add a medicine and stock batch first, then share it with the network.'}
            action={medicines.length > 0 ? <button className="secondary-button" onClick={() => setPublishOpen(true)}><Plus size={14} /> Share stock</button> : undefined}
          />
        ) : (
          <div className="network-list">
            {(view === 'browse' ? visibleListings : myListings).map((listing) => (
              <article className="network-listing-card" key={listing.id}>
                <div className="network-medicine-icon"><Boxes size={18} /></div>
                <div className="network-listing-main">
                  <div className="table-primary">{medicineName(listing.medicineId)}</div>
                  <div className="table-secondary">{listing.notes || `Shared by pharmacy ${listing.pharmacyId.slice(0, 8)}`}</div>
                </div>
                <div className="network-listing-stock"><strong>{listing.availableQuantity}</strong><span>units</span></div>
                <div className="network-listing-price">{listing.askingPrice == null ? 'Contact pharmacy' : `₹${Number(listing.askingPrice).toFixed(2)} / unit`}</div>
                {view === 'browse' && <button className="secondary-button" onClick={() => { setRequesting(listing); setQuantity('1'); }}>Request stock <ArrowLeftRight size={13} /></button>}
              </article>
            ))}
          </div>
        )}
      </section>

      {publishOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setPublishOpen(false); }}>
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="share-title">
            <div className="modal-head"><div><h2 className="modal-title" id="share-title">Share stock with the network</h2><p className="modal-description">Only this selected quantity will be listed to other pharmacies.</p></div><button className="icon-button" onClick={() => setPublishOpen(false)} aria-label="Close dialog"><X size={16} /></button></div>
            <form onSubmit={publish} className="auth-form">
              <label className="field">Medicine<select required value={publishForm.medicineId} onChange={(event) => setPublishForm({ ...publishForm, medicineId: event.target.value })}><option value="">Choose a medicine</option>{medicines.map((medicine) => <option value={medicine.id} key={medicine.id}>{medicine.brandName} · {medicine.strength}</option>)}</select></label>
              <div className="form-grid">
                <label className="field">Quantity to share<input required type="number" min="1" value={publishForm.quantity} onChange={(event) => setPublishForm({ ...publishForm, quantity: event.target.value })} /></label>
                <label className="field">Asking price per unit (optional)<input type="number" min="0" step="0.01" value={publishForm.askingPrice} onChange={(event) => setPublishForm({ ...publishForm, askingPrice: event.target.value })} /></label>
              </div>
              <label className="field">Note for partner pharmacies<textarea value={publishForm.notes} onChange={(event) => setPublishForm({ ...publishForm, notes: event.target.value })} placeholder="Optional detail about availability" /></label>
              <div className="modal-actions"><button type="button" className="quiet-button" onClick={() => setPublishOpen(false)}>Cancel</button><button type="submit" className="primary-button" disabled={saving}>{saving ? 'Publishing…' : 'Publish listing'}</button></div>
            </form>
          </section>
        </div>
      )}

      {requesting && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setRequesting(null); }}>
          <section className="modal-card modal-card-narrow" role="dialog" aria-modal="true" aria-labelledby="request-title">
            <div className="modal-head"><div><h2 className="modal-title" id="request-title">Request a stock transfer</h2><p className="modal-description">{medicineName(requesting.medicineId)} · {requesting.availableQuantity} units listed</p></div><button className="icon-button" onClick={() => setRequesting(null)} aria-label="Close dialog"><X size={16} /></button></div>
            <form onSubmit={requestTransfer} className="auth-form">
              <label className="field">Quantity requested<input required type="number" min="1" max={requesting.availableQuantity} value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
              <div className="modal-actions"><button type="button" className="quiet-button" onClick={() => setRequesting(null)}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Sending…' : 'Send request'}</button></div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { Boxes, CalendarClock, CirclePlus, Download, PackagePlus, RefreshCw, Search, X } from 'lucide-react';
import api from '../api/client';
import { EmptyState, MetricCard, PageHeader, StatusBadge } from '../components/ui';

interface Batch {
  id: string;
  batchNumber: string;
  medicineId: string;
  brandName?: string;
  genericName?: string;
  expiryDate: string;
  quantityAvailable: number;
  purchasePrice: number;
  mrp: number;
  status: string;
}

interface Medicine {
  id: string;
  brandName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  regulatorySchedule?: string;
}

interface InventoryForm {
  medicineId: string;
  createMedicine: boolean;
  brandName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  regulatorySchedule: string;
  batchNumber: string;
  manufacturingDate: string;
  expiryDate: string;
  purchasePrice: string;
  mrp: string;
  sellingPrice: string;
  quantity: string;
  storageCondition: string;
}

const today = new Date().toISOString().slice(0, 10);
const nextYear = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
const initialForm: InventoryForm = {
  medicineId: '',
  createMedicine: false,
  brandName: '',
  genericName: '',
  strength: '',
  dosageForm: 'TABLET',
  regulatorySchedule: 'OTC',
  batchNumber: '',
  manufacturingDate: today,
  expiryDate: nextYear,
  purchasePrice: '',
  mrp: '',
  sellingPrice: '',
  quantity: '',
  storageCondition: 'ROOM_TEMPERATURE',
};

function errorMessage(error: unknown) {
  if (isAxiosError(error)) return error.response?.data?.message || error.message;
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

function statusTone(status: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'ACTIVE') return 'success';
  if (status === 'RECALLED') return 'danger';
  if (status === 'QUARANTINED') return 'warning';
  return 'neutral';
}

export default function InventoryPage() {
  const [batches, setBatches] = useState<Batch[]>([]);
  const [medicines, setMedicines] = useState<Medicine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'RECALLED' | 'LOW'>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(initialForm);

  const refresh = useCallback(async () => {
    try {
      const [batchResponse, medicineResponse] = await Promise.all([
        api.get('/inventory/batches'),
        api.get('/medicines'),
      ]);
      setError('');
      setBatches(batchResponse.data?.data ?? []);
      setMedicines(medicineResponse.data?.data ?? []);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const stats = useMemo(() => ({
    units: batches.reduce((sum, batch) => sum + Number(batch.quantityAvailable || 0), 0),
    active: batches.filter((batch) => batch.status === 'ACTIVE').length,
    recalled: batches.filter((batch) => ['RECALLED', 'QUARANTINED'].includes(batch.status)).length,
    low: batches.filter((batch) => batch.status === 'ACTIVE' && Number(batch.quantityAvailable) <= 10).length,
  }), [batches]);

  const filteredBatches = useMemo(() => batches.filter((batch) => {
    const term = search.trim().toLowerCase();
    const matchesText = !term || [batch.brandName, batch.genericName, batch.batchNumber].some((value) => value?.toLowerCase().includes(term));
    const matchesFilter = filter === 'ALL'
      || (filter === 'ACTIVE' && batch.status === 'ACTIVE')
      || (filter === 'RECALLED' && ['RECALLED', 'QUARANTINED'].includes(batch.status))
      || (filter === 'LOW' && batch.status === 'ACTIVE' && Number(batch.quantityAvailable) <= 10);
    return matchesText && matchesFilter;
  }), [batches, filter, search]);

  const changeForm = (key: keyof InventoryForm, value: string | boolean) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const saveBatch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    let medicineId = form.medicineId;
    let medicineCreated = false;
    try {
      if (form.createMedicine || medicines.length === 0) {
        const medicineResponse = await api.post('/medicines', {
          brandName: form.brandName,
          genericName: form.genericName,
          strength: form.strength,
          dosageForm: form.dosageForm,
          regulatorySchedule: form.regulatorySchedule,
          storageCondition: form.storageCondition,
        });
        medicineId = medicineResponse.data?.data?.id;
        if (typeof medicineId !== 'string') throw new Error('Medicine was created but the server did not return its identifier.');
        medicineCreated = true;
      }

      await api.post('/inventory/batches', {
        medicineId,
        batchNumber: form.batchNumber.trim(),
        manufacturingDate: form.manufacturingDate,
        expiryDate: form.expiryDate,
        purchasePrice: Number(form.purchasePrice),
        mrp: Number(form.mrp),
        sellingPrice: Number(form.sellingPrice),
        quantity: Number(form.quantity),
        storageCondition: form.storageCondition,
      });
      setSuccess(`Batch ${form.batchNumber} added to inventory.`);
      setForm(initialForm);
      setModalOpen(false);
      await refresh();
    } catch (requestError) {
      const detail = errorMessage(requestError);
      setError(medicineCreated
        ? `Medicine saved, but its batch could not be added: ${detail}. Refresh and select the saved medicine to retry.`
        : detail);
    } finally {
      setSaving(false);
    }
  };

  const field = (label: string, key: keyof InventoryForm, type = 'text', required = true, step?: string) => (
    <label className="field" key={key}>
      {label}
      <input
        type={type}
        required={required}
        step={step}
        min={type === 'number' ? '0' : undefined}
        value={String(form[key])}
        onChange={(event) => changeForm(key, event.target.value)}
      />
    </label>
  );

  return (
    <div>
      <PageHeader
        eyebrow="Stock control"
        title="Inventory"
        description="Track every batch, watch quantities, and keep expiry dates in view."
        action={
          <>
            <button className="quiet-button" onClick={() => void refresh()} disabled={loading}><RefreshCw size={14} /> Refresh</button>
            <button className="primary-button" onClick={() => { setError(''); setModalOpen(true); }}><CirclePlus size={15} /> Add inventory</button>
          </>
        }
      />

      {error && <div className="alert-message" role="alert">{error}</div>}
      {success && <div className="success-message" role="status">{success}</div>}

      <section className="metric-grid">
        <MetricCard icon={Boxes} label="Total units on hand" value={loading ? '—' : stats.units.toLocaleString()} tone="blue" detail={`${batches.length} tracked batches`} />
        <MetricCard icon={PackagePlus} label="Active batches" value={loading ? '—' : stats.active} tone="mint" detail="Available stock" />
        <MetricCard icon={CalendarClock} label="Low stock batches" value={loading ? '—' : stats.low} tone="amber" detail="10 units or fewer" />
        <MetricCard icon={Download} label="Recall / hold batches" value={loading ? '—' : stats.recalled} tone="rose" detail="Not available to dispense" />
      </section>

      <section className="surface-card">
        <div className="filter-bar">
          <div className="filter-tabs" role="tablist" aria-label="Filter inventory">
            {([
              ['ALL', 'All batches'],
              ['ACTIVE', 'Available'],
              ['LOW', 'Low stock'],
              ['RECALLED', 'Recall / hold'],
            ] as const).map(([key, label]) => (
              <button key={key} role="tab" aria-selected={filter === key} className={`filter-tab ${filter === key ? 'is-active' : ''}`} onClick={() => setFilter(key)}>{label}</button>
            ))}
          </div>
          <label className="search-field">
            <Search size={14} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search medicine or batch…" aria-label="Search inventory" />
          </label>
        </div>

        {loading ? <div className="chart-empty">Loading your inventory…</div> : filteredBatches.length === 0 ? (
          <EmptyState
            icon={Boxes}
            title={batches.length === 0 ? 'Your shelves are ready' : 'No matching batches'}
            description={batches.length === 0 ? 'Start by adding a medicine and its first batch. Stock levels and expiry signals update as soon as it is saved.' : 'Try a different search or filter to find the batch you need.'}
            action={batches.length === 0 ? <button className="primary-button" onClick={() => setModalOpen(true)}><CirclePlus size={14} /> Add first batch</button> : undefined}
          />
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Medicine</th><th>Batch no.</th><th>Expiry date</th><th>Units</th><th>Purchase cost</th><th>MRP</th><th>Status</th></tr>
              </thead>
              <tbody>
                {filteredBatches.map((batch) => (
                  <tr key={batch.id}>
                    <td><div className="table-primary">{batch.brandName || batch.genericName || 'Medicine'}</div><div className="table-secondary">{batch.genericName || `Catalogue ID ${batch.medicineId.slice(0, 8)}`}</div></td>
                    <td>{batch.batchNumber}</td>
                    <td>{new Date(batch.expiryDate).toLocaleDateString()}</td>
                    <td><strong>{Number(batch.quantityAvailable).toLocaleString()}</strong></td>
                    <td>₹{Number(batch.purchasePrice).toFixed(2)}</td>
                    <td>₹{Number(batch.mrp).toFixed(2)}</td>
                    <td><StatusBadge tone={statusTone(batch.status)}>{batch.status}</StatusBadge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {modalOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}>
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="add-inventory-title">
            <div className="modal-head">
              <div><h2 className="modal-title" id="add-inventory-title">Add inventory batch</h2><p className="modal-description">Record a medicine and its batch details. Required fields are marked by the browser.</p></div>
              <button className="icon-button" onClick={() => setModalOpen(false)} aria-label="Close dialog"><X size={16} /></button>
            </div>
            <form onSubmit={saveBatch} className="auth-form">
              {medicines.length > 0 && (
                <label className="field">
                  Medicine
                  <select required={!form.createMedicine} value={form.createMedicine ? '__new__' : form.medicineId} onChange={(event) => {
                    if (event.target.value === '__new__') changeForm('createMedicine', true);
                    else { changeForm('createMedicine', false); changeForm('medicineId', event.target.value); }
                  }}>
                    <option value="">Select a medicine</option>
                    {medicines.map((medicine) => <option key={medicine.id} value={medicine.id}>{medicine.brandName} · {medicine.strength} {medicine.dosageForm}</option>)}
                    <option value="__new__">+ Create a new medicine</option>
                  </select>
                </label>
              )}
              {medicines.length === 0 && !form.createMedicine && (
                <div className="success-message">There are no medicines in the catalogue yet. Create one below to continue.</div>
              )}
              {(form.createMedicine || medicines.length === 0) && (
                <div className="form-grid">
                  {field('Brand name', 'brandName')}
                  {field('Generic name', 'genericName')}
                  {field('Strength', 'strength')}
                  <label className="field">Dosage form
                    <select value={form.dosageForm} onChange={(event) => changeForm('dosageForm', event.target.value)}>
                      {['TABLET', 'CAPSULE', 'SYRUP', 'INJECTION', 'CREAM', 'DROPS', 'OTHER'].map((value) => <option key={value}>{value}</option>)}
                    </select>
                  </label>
                  <label className="field">Regulatory schedule
                    <select value={form.regulatorySchedule} onChange={(event) => changeForm('regulatorySchedule', event.target.value)}>
                      {['OTC', 'SCHEDULE_H', 'SCHEDULE_H1', 'SCHEDULE_X', 'NARCOTIC'].map((value) => <option key={value}>{value}</option>)}
                    </select>
                  </label>
                </div>
              )}
              <div className="modal-section-label">Batch details</div>
              <div className="form-grid">
                {field('Batch number', 'batchNumber')}
                {field('Quantity received', 'quantity', 'number')}
                {field('Manufacturing date', 'manufacturingDate', 'date')}
                {field('Expiry date', 'expiryDate', 'date')}
                {field('Purchase cost per unit (₹)', 'purchasePrice', 'number', true, '0.01')}
                {field('Maximum retail price (₹)', 'mrp', 'number', true, '0.01')}
                {field('Selling price (₹)', 'sellingPrice', 'number', true, '0.01')}
                <label className="field">Storage condition
                  <select value={form.storageCondition} onChange={(event) => changeForm('storageCondition', event.target.value)}>
                    {['ROOM_TEMPERATURE', 'REFRIGERATED', 'FROZEN', 'CONTROLLED'].map((value) => <option key={value}>{value}</option>)}
                  </select>
                </label>
              </div>
              <div className="modal-actions">
                <button type="button" className="quiet-button" onClick={() => setModalOpen(false)}>Cancel</button>
                <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Saving batch…' : 'Save batch'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

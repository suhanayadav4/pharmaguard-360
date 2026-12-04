import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { ArrowDownToLine, FileWarning, Plus, Search, ShieldAlert, ShieldCheck, Siren, X } from 'lucide-react';
import api from '../api/client';
import { EmptyState, MetricCard, PageHeader, StatusBadge } from '../components/ui';

interface Notice {
  id: string;
  noticeNumber: string;
  title: string;
  issuingAuthority: string;
  issueDate: string;
  medicineName: string;
  affectedBatches: string[];
  severity: string;
  status: string;
}

interface Recall {
  id: string;
  noticeId: string;
  batchNumber: string;
  recallStatus: string;
  unitsIsolated: number;
}

interface NoticeForm {
  noticeNumber: string;
  issuingAuthority: string;
  title: string;
  description: string;
  issueDate: string;
  medicineName: string;
  affectedBatches: string;
  severity: string;
}

const initialForm: NoticeForm = {
  noticeNumber: '',
  issuingAuthority: '',
  title: '',
  description: '',
  issueDate: new Date().toISOString().slice(0, 10),
  medicineName: '',
  affectedBatches: '',
  severity: 'HIGH',
};

function requestMessage(error: unknown) {
  if (isAxiosError(error)) return error.response?.data?.message || error.message;
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

export default function DrugTracePage() {
  const [notices, setNotices] = useState<Notice[]>([]);
  const [recalls, setRecalls] = useState<Recall[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState(initialForm);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [noticeResponse, recallResponse] = await Promise.all([
        api.get('/drugtrace/notices'),
        api.get('/drugtrace/recalled-batches'),
      ]);
      setError('');
      setNotices(noticeResponse.data?.data ?? []);
      setRecalls(recallResponse.data?.data ?? []);
    } catch (requestError) {
      setError(requestMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const visibleNotices = useMemo(() => notices.filter((notice) => (
    [notice.noticeNumber, notice.title, notice.issuingAuthority, notice.medicineName]
      .some((value) => value?.toLowerCase().includes(search.trim().toLowerCase()))
  )), [notices, search]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const affectedBatches = form.affectedBatches.split(/[,\n]/).map((value) => value.trim()).filter(Boolean);
      if (affectedBatches.length === 0) throw new Error('Enter at least one affected batch number.');
      const response = await api.post('/drugtrace/notices', { ...form, affectedBatches });
      const matched = response.data?.data?.matchedBatchCount ?? 0;
      setSuccess(`Notice recorded. ${matched} matching batch${matched === 1 ? '' : 'es'} quarantined.`);
      setForm(initialForm);
      setModalOpen(false);
      await refresh();
    } catch (requestError) {
      setError(requestMessage(requestError));
    } finally {
      setSaving(false);
    }
  };

  const recallCount = recalls.length;
  const isolatedUnits = recalls.reduce((sum, recall) => sum + Number(recall.unitsIsolated || 0), 0);

  return (
    <div>
      <PageHeader
        eyebrow="Safety & compliance"
        title="Recall monitor"
        description="Record regulatory notices and quickly see which batches need attention."
        action={<button className="primary-button" onClick={() => { setError(''); setModalOpen(true); }}><Plus size={15} /> Record notice</button>}
      />

      <section className="recall-banner">
        <div className="recall-banner-icon"><ShieldCheck size={19} /></div>
        <div>
          <strong>Backend-enforced dispensing checks</strong>
          <p>Recall and quarantine status is validated by the API before an eligibility check can pass.</p>
        </div>
        <span className="recall-api-label">POST /api/v1/eligibility/check</span>
      </section>

      {error && <div className="alert-message" role="alert">{error}</div>}
      {success && <div className="success-message" role="status">{success}</div>}

      <section className="metric-grid">
        <MetricCard icon={FileWarning} label="Regulatory notices" value={loading ? '—' : notices.length} tone="blue" detail="Recorded in this workspace" />
        <MetricCard icon={Siren} label="Affected batches" value={loading ? '—' : recallCount} tone="rose" detail="Recalled or quarantined" />
        <MetricCard icon={ShieldAlert} label="Units isolated" value={loading ? '—' : isolatedUnits.toLocaleString()} tone="amber" detail="Unavailable for dispensing" />
        <MetricCard icon={ShieldCheck} label="System protection" value="Active" tone="mint" detail="Eligibility API checks status" />
      </section>

      <section className="surface-card">
        <div className="surface-header">
          <div>
            <h2 className="surface-title">Regulatory notices</h2>
            <p className="surface-subtitle">A searchable record of recall communications</p>
          </div>
          <label className="search-field">
            <Search size={14} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search notices…" aria-label="Search recall notices" />
          </label>
        </div>

        {loading ? <div className="chart-empty">Loading recall records…</div> : visibleNotices.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title={notices.length === 0 ? 'No notices recorded' : 'No matching notices'}
            description={notices.length === 0 ? 'When a notice arrives, record its affected batch numbers here to quarantine matching stock.' : 'Try a different search term.'}
            action={notices.length === 0 ? <button className="secondary-button" onClick={() => setModalOpen(true)}><Plus size={14} /> Record a notice</button> : undefined}
          />
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead><tr><th>Reference</th><th>Medicine</th><th>Issuing authority</th><th>Affected batches</th><th>Issue date</th><th>Severity</th><th>Status</th></tr></thead>
              <tbody>
                {visibleNotices.map((notice) => (
                  <tr key={notice.id}>
                    <td><div className="table-primary">{notice.noticeNumber}</div><div className="table-secondary">{notice.title}</div></td>
                    <td>{notice.medicineName}</td>
                    <td>{notice.issuingAuthority}</td>
                    <td><span className="batch-count">{notice.affectedBatches?.length ?? 0} batches</span></td>
                    <td>{notice.issueDate ? new Date(notice.issueDate).toLocaleDateString() : '—'}</td>
                    <td><StatusBadge tone={notice.severity === 'CRITICAL' || notice.severity === 'HIGH' ? 'danger' : 'warning'}>{notice.severity}</StatusBadge></td>
                    <td><StatusBadge tone={notice.status === 'ACTIVE' ? 'success' : 'neutral'}>{notice.status}</StatusBadge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="surface-header">
          <div><h2 className="surface-title">Isolated batch log</h2><p className="surface-subtitle">Batch-level records created by notice matching</p></div>
          <ArrowDownToLine size={16} color="#8c9bb0" />
        </div>
        {recalls.length === 0 ? (
          <EmptyState icon={ShieldCheck} title="No batches on hold" description="Quarantined batch actions will be listed here as notices are matched." />
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead><tr><th>Batch no.</th><th>Units isolated</th><th>Recall status</th></tr></thead>
              <tbody>{recalls.map((recall) => (
                <tr key={recall.id}><td className="table-primary">{recall.batchNumber}</td><td>{recall.unitsIsolated}</td><td><StatusBadge tone="danger">{recall.recallStatus}</StatusBadge></td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      {modalOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}>
          <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="notice-title">
            <div className="modal-head">
              <div><h2 className="modal-title" id="notice-title">Record a regulatory notice</h2><p className="modal-description">Matching batch numbers in this pharmacy are quarantined immediately.</p></div>
              <button className="icon-button" onClick={() => setModalOpen(false)} aria-label="Close dialog"><X size={16} /></button>
            </div>
            <form onSubmit={submit} className="auth-form">
              <div className="form-grid">
                <label className="field">Notice reference<input required value={form.noticeNumber} onChange={(event) => setForm({ ...form, noticeNumber: event.target.value })} /></label>
                <label className="field">Issuing authority<input required value={form.issuingAuthority} onChange={(event) => setForm({ ...form, issuingAuthority: event.target.value })} /></label>
                <label className="field">Notice title<input required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
                <label className="field">Medicine name<input required value={form.medicineName} onChange={(event) => setForm({ ...form, medicineName: event.target.value })} /></label>
                <label className="field">Issue date<input type="date" required value={form.issueDate} onChange={(event) => setForm({ ...form, issueDate: event.target.value })} /></label>
                <label className="field">Severity<select value={form.severity} onChange={(event) => setForm({ ...form, severity: event.target.value })}>{['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((value) => <option key={value}>{value}</option>)}</select></label>
                <label className="field form-span-2">Affected batch numbers <textarea required placeholder="Separate batch numbers with commas or new lines" value={form.affectedBatches} onChange={(event) => setForm({ ...form, affectedBatches: event.target.value })} /></label>
                <label className="field form-span-2">Notice details <textarea required value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
              </div>
              <div className="modal-actions">
                <button type="button" className="quiet-button" onClick={() => setModalOpen(false)}><X size={14} /> Cancel</button>
                <button type="submit" className="primary-button" disabled={saving}>{saving ? 'Recording notice…' : 'Save and scan batches'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

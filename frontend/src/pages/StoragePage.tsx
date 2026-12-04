import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { AlertTriangle, CheckCircle2, RefreshCw, Thermometer, Wind } from 'lucide-react';
import api from '../api/client';
import { EmptyState, MetricCard, PageHeader, StatusBadge } from '../components/ui';

interface TemperatureLog {
  id: string;
  locationName: string;
  temperatureCelsius: number;
  minThreshold: number | null;
  maxThreshold: number | null;
  isExcursion: boolean;
  loggedAt: string;
  loggedBy: string;
}

interface Incident {
  id: string;
  description: string;
  status: string;
  severity: string;
  createdAt: string;
}

interface TemperatureForm {
  location: string;
  temperatureCelsius: string;
  minThreshold: string;
  maxThreshold: string;
  loggedBy: string;
  notes: string;
}

const initialForm: TemperatureForm = {
  location: '',
  temperatureCelsius: '',
  minThreshold: '2',
  maxThreshold: '8',
  loggedBy: '',
  notes: '',
};

function messageFrom(error: unknown) {
  if (isAxiosError(error)) return error.response?.data?.message || error.message;
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

export default function StoragePage() {
  const [logs, setLogs] = useState<TemperatureLog[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(initialForm);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [logsResponse, incidentsResponse] = await Promise.all([
        api.get('/storage/temperature-logs'),
        api.get('/storage/incidents/open'),
      ]);
      setError('');
      setLogs(logsResponse.data?.data ?? []);
      setIncidents(incidentsResponse.data?.data ?? []);
    } catch (requestError) {
      setError(messageFrom(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const normalLogs = useMemo(() => logs.filter((log) => !log.isExcursion).length, [logs]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const response = await api.post('/storage/temperature-logs', {
        ...form,
        temperatureCelsius: Number(form.temperatureCelsius),
        minThreshold: form.minThreshold === '' ? null : Number(form.minThreshold),
        maxThreshold: form.maxThreshold === '' ? null : Number(form.maxThreshold),
      });
      const excursion = Boolean(response.data?.data?.isExcursion);
      setSuccess(excursion
        ? 'Reading recorded. An open storage incident was created because the temperature is outside the configured range.'
        : 'Temperature reading recorded within the configured range.');
      setForm({ ...form, temperatureCelsius: '', notes: '' });
      await refresh();
    } catch (requestError) {
      setError(messageFrom(requestError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Operations"
        title="Cold-chain monitoring"
        description="Record storage readings and spot temperature excursions before they become bigger issues."
        action={<button className="quiet-button" onClick={() => void refresh()} disabled={loading}><RefreshCw size={14} /> Refresh readings</button>}
      />

      {error && <div className="alert-message" role="alert">{error}</div>}
      {success && <div className="success-message" role="status">{success}</div>}

      <section className="metric-grid">
        <MetricCard icon={Thermometer} label="Readings logged" value={loading ? '—' : logs.length} tone="blue" detail="All recorded readings" />
        <MetricCard icon={CheckCircle2} label="Within range" value={loading ? '—' : normalLogs} tone="mint" detail="No excursion detected" />
        <MetricCard icon={AlertTriangle} label="Open incidents" value={loading ? '—' : incidents.length} tone="rose" detail="Needs follow-up" />
        <MetricCard icon={Wind} label="Cold storage guide" value="2–8°C" tone="amber" detail="Common refrigerator range" />
      </section>

      <section className="page-grid-2 storage-layout">
        <article className="surface-card storage-form-card">
          <div className="surface-header"><div><h2 className="surface-title">Log a temperature</h2><p className="surface-subtitle">Create a reading for a storage location</p></div><span className="storage-form-icon"><Thermometer size={18} /></span></div>
          <form onSubmit={submit} className="auth-form">
            <div className="form-grid">
              <label className="field form-span-2">Storage location<input required placeholder="e.g. Vaccine refrigerator" value={form.location} onChange={(event) => setForm({ ...form, location: event.target.value })} /></label>
              <label className="field">Temperature (°C)<input required type="number" step="0.1" value={form.temperatureCelsius} onChange={(event) => setForm({ ...form, temperatureCelsius: event.target.value })} placeholder="e.g. 5.2" /></label>
              <label className="field">Recorded by<input value={form.loggedBy} onChange={(event) => setForm({ ...form, loggedBy: event.target.value })} placeholder="Your name" /></label>
              <label className="field">Minimum threshold<input type="number" step="0.1" value={form.minThreshold} onChange={(event) => setForm({ ...form, minThreshold: event.target.value })} /></label>
              <label className="field">Maximum threshold<input type="number" step="0.1" value={form.maxThreshold} onChange={(event) => setForm({ ...form, maxThreshold: event.target.value })} /></label>
              <label className="field form-span-2">Notes (optional)<textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} placeholder="Add context for the team" /></label>
            </div>
            <div className="storage-form-footer">
              <span>Out-of-range readings automatically open an incident.</span>
              <button className="primary-button" disabled={saving}>{saving ? 'Saving reading…' : 'Save reading'}</button>
            </div>
          </form>
        </article>

        <article className="surface-card incident-panel">
          <div className="surface-header"><div><h2 className="surface-title">Open incidents</h2><p className="surface-subtitle">Temperature excursions requiring follow-up</p></div><StatusBadge tone={incidents.length ? 'danger' : 'success'}>{incidents.length ? `${incidents.length} OPEN` : 'ALL CLEAR'}</StatusBadge></div>
          {loading ? <div className="chart-empty">Loading incident status…</div> : incidents.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="No open incidents" description="Excursions will be flagged here as soon as a reading crosses its thresholds." />
          ) : (
            <div className="incident-list">
              {incidents.map((incident) => (
                <article className="incident-item" key={incident.id}>
                  <span className="incident-icon"><AlertTriangle size={15} /></span>
                  <div className="incident-copy"><div className="table-primary">{incident.description}</div><div className="table-secondary">{new Date(incident.createdAt).toLocaleString()}</div></div>
                  <StatusBadge tone="danger">{incident.severity}</StatusBadge>
                </article>
              ))}
            </div>
          )}
        </article>
      </section>

      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="surface-header"><div><h2 className="surface-title">Reading history</h2><p className="surface-subtitle">Latest conditions by monitored location</p></div><span className="table-result-count">{logs.length} readings</span></div>
        {loading ? <div className="chart-empty">Loading temperature history…</div> : logs.length === 0 ? (
          <EmptyState icon={Thermometer} title="No readings yet" description="Log the first temperature above to start your storage history." />
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead><tr><th>Location</th><th>Temperature</th><th>Threshold range</th><th>Recorded at</th><th>Recorded by</th><th>Result</th></tr></thead>
              <tbody>{logs.map((log) => (
                <tr key={log.id}>
                  <td className="table-primary">{log.locationName}</td>
                  <td><strong className={log.isExcursion ? 'text-danger' : 'text-success'}>{Number(log.temperatureCelsius).toFixed(1)}°C</strong></td>
                  <td>{log.minThreshold ?? '—'}° to {log.maxThreshold ?? '—'}°C</td>
                  <td>{new Date(log.loggedAt).toLocaleString()}</td>
                  <td>{log.loggedBy || '—'}</td>
                  <td><StatusBadge tone={log.isExcursion ? 'danger' : 'success'}>{log.isExcursion ? 'EXCURSION' : 'NORMAL'}</StatusBadge></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

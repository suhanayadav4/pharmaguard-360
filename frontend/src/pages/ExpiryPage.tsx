import { useEffect, useMemo, useState } from 'react';
import { isAxiosError } from 'axios';
import { AlertTriangle, CalendarClock, CircleCheck, Search, Timer } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import api from '../api/client';
import { EmptyState, MetricCard, PageHeader, StatusBadge } from '../components/ui';

interface ExpiryAlert {
  batchId: string;
  medicineId: string;
  batchNumber: string;
  expiryDate: string;
  daysToExpiry: number;
  quantity: number;
  purchasePrice: number;
  financialExposure: number;
  riskTier: string;
}

interface Summary {
  totalExposureRupees: number;
  byRiskTier: Record<string, number>;
  affectedBatches: number;
  withinDays: number;
}

const riskTone = (risk: string): 'danger' | 'warning' | 'info' => (
  risk === 'CRITICAL' ? 'danger' : risk === 'HIGH' ? 'warning' : 'info'
);

function messageFrom(error: unknown) {
  if (isAxiosError(error)) return error.response?.data?.message || error.message;
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

export default function ExpiryPage() {
  const [alerts, setAlerts] = useState<ExpiryAlert[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [windowDays, setWindowDays] = useState(90);
  const [riskFilter, setRiskFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get(`/expiry/alerts?withinDays=${windowDays}`),
      api.get(`/expiry/financial-exposure?withinDays=${windowDays}`),
    ]).then(([alertsResponse, summaryResponse]) => {
      if (!active) return;
      setAlerts(alertsResponse.data?.data ?? []);
      setSummary(summaryResponse.data?.data ?? null);
      setError('');
    }).catch((requestError: unknown) => {
      if (active) setError(messageFrom(requestError));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [windowDays]);

  const visibleAlerts = useMemo(() => alerts.filter((alert) => {
    const matchesRisk = riskFilter === 'ALL' || alert.riskTier === riskFilter;
    const matchesSearch = !search.trim() || [alert.batchNumber, alert.medicineId]
      .some((value) => value?.toLowerCase().includes(search.trim().toLowerCase()));
    return matchesRisk && matchesSearch;
  }), [alerts, riskFilter, search]);

  const chartData = useMemo(() => ['CRITICAL', 'HIGH', 'MEDIUM'].map((tier) => ({
    tier,
    count: alerts.filter((alert) => alert.riskTier === tier).length,
    fill: tier === 'CRITICAL' ? '#e36b77' : tier === 'HIGH' ? '#edb354' : '#4c7fe8',
  })), [alerts]);

  return (
    <div>
      <PageHeader
        eyebrow="Safety & compliance"
        title="Expiry intelligence"
        description="Spot exposure early and prioritize stock with the shortest shelf life."
        action={
          <div className="filter-tabs" role="group" aria-label="Expiry window">
            {[30, 60, 90].map((days) => <button key={days} className={`filter-tab ${windowDays === days ? 'is-active' : ''}`} onClick={() => { setLoading(true); setWindowDays(days); }}>{days} days</button>)}
          </div>
        }
      />

      {error && <div className="alert-message" role="alert">{error}</div>}

      <section className="metric-grid">
        <MetricCard icon={AlertTriangle} label="Financial exposure" value={loading ? '—' : `₹${Number(summary?.totalExposureRupees ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`} tone="rose" detail={`Next ${windowDays} days`} />
        <MetricCard icon={CalendarClock} label="Affected batches" value={loading ? '—' : summary?.affectedBatches ?? 0} tone="amber" detail="Active stock only" />
        <MetricCard icon={Timer} label="Critical · 30 days" value={loading ? '—' : alerts.filter((alert) => alert.daysToExpiry <= 30).length} tone="blue" detail="Prioritize first" />
        <MetricCard icon={CircleCheck} label="Reviewed window" value={`${windowDays} days`} tone="mint" detail="Update using the selector" />
      </section>

      <section className="dashboard-grid">
        <article className="surface-card">
          <div className="surface-header"><div><h2 className="surface-title">Risk by urgency</h2><p className="surface-subtitle">Number of active batches in each expiry tier</p></div></div>
          {loading ? <div className="chart-empty">Loading expiry signals…</div> : alerts.length === 0 ? (
            <EmptyState icon={CircleCheck} title="Nothing approaching expiry" description={`No active inventory expires within ${windowDays} days.`} />
          ) : (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 12, left: -20, bottom: 0 }}>
                  <CartesianGrid stroke="#edf0f5" vertical={false} />
                  <XAxis dataKey="tier" axisLine={false} tickLine={false} tick={{ fill: '#8a97aa', fontSize: 10 }} />
                  <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#a1adbd', fontSize: 9 }} />
                  <Tooltip cursor={{ fill: '#f5f7fb' }} contentStyle={{ border: '1px solid #e8edf4', borderRadius: 10, fontSize: 11 }} />
                  <Bar dataKey="count" name="Batches" radius={[7, 7, 0, 0]} barSize={42}>
                    {chartData.map((item) => <Cell key={item.tier} fill={item.fill} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>
        <article className="surface-card exposure-card">
          <div className="surface-header"><div><h2 className="surface-title">Exposure summary</h2><p className="surface-subtitle">Estimated purchase cost tied to near-expiry stock</p></div></div>
          <div className="exposure-total">₹{Number(summary?.totalExposureRupees ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
          <div className="exposure-caption">across {summary?.affectedBatches ?? 0} batch{summary?.affectedBatches === 1 ? '' : 'es'} in the next {windowDays} days</div>
          <div className="risk-breakdown">
            {(['CRITICAL', 'HIGH', 'MEDIUM'] as const).map((tier) => (
              <div className="risk-breakdown-row" key={tier}>
                <span className={`risk-dot ${tier.toLowerCase()}`} />
                <span>{tier.toLowerCase()}</span>
                <strong>₹{Number(summary?.byRiskTier?.[tier] ?? 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</strong>
              </div>
            ))}
          </div>
        </article>
      </section>

      <section className="surface-card">
        <div className="surface-header">
          <div><h2 className="surface-title">Batches to review</h2><p className="surface-subtitle">Sort priority is based on days remaining</p></div>
          <label className="search-field"><Search size={14} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search batch or medicine ID…" aria-label="Search expiry list" /></label>
        </div>
        <div className="filter-bar">
          <div className="filter-tabs" role="tablist" aria-label="Filter by risk">
            {['ALL', 'CRITICAL', 'HIGH', 'MEDIUM'].map((risk) => <button key={risk} role="tab" aria-selected={riskFilter === risk} className={`filter-tab ${riskFilter === risk ? 'is-active' : ''}`} onClick={() => setRiskFilter(risk)}>{risk === 'ALL' ? 'All tiers' : risk}</button>)}
          </div>
          <span className="table-result-count">{visibleAlerts.length} of {alerts.length} batches</span>
        </div>
        {loading ? <div className="chart-empty">Loading expiry data…</div> : visibleAlerts.length === 0 ? (
          <EmptyState icon={CalendarClock} title="No batches to show" description="No batches match this risk tier and search. Try another filter." />
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead><tr><th>Batch</th><th>Days left</th><th>Expiry date</th><th>Units</th><th>Unit cost</th><th>Exposure</th><th>Risk tier</th></tr></thead>
              <tbody>
                {visibleAlerts.map((alert) => (
                  <tr key={alert.batchId}>
                    <td><div className="table-primary">{alert.batchNumber}</div><div className="table-secondary">Medicine {alert.medicineId.slice(0, 8)}</div></td>
                    <td><strong className={alert.daysToExpiry <= 30 ? 'text-danger' : alert.daysToExpiry <= 60 ? 'text-warning' : ''}>{alert.daysToExpiry} days</strong></td>
                    <td>{new Date(alert.expiryDate).toLocaleDateString()}</td>
                    <td>{Number(alert.quantity).toLocaleString()}</td>
                    <td>₹{Number(alert.purchasePrice).toFixed(2)}</td>
                    <td><strong>₹{Number(alert.financialExposure).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</strong></td>
                    <td><StatusBadge tone={riskTone(alert.riskTier)}>{alert.riskTier}</StatusBadge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

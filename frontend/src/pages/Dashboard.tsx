import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowRight, Boxes, CircleCheck, Clock3, PackagePlus,
  ShieldAlert, Sparkles, Thermometer, TrendingUp,
} from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import api from '../api/client';
import type { Page } from '../App';
import { EmptyState, MetricCard, PageHeader, StatusBadge } from '../components/ui';

interface Batch {
  id: string;
  batchNumber: string;
  brandName?: string;
  genericName?: string;
  quantityAvailable: number;
  expiryDate: string;
  status: string;
  createdAt?: string;
}

interface ExpiryAlert {
  batchId: string;
  batchNumber: string;
  daysToExpiry: number;
  financialExposure: number;
  riskTier: string;
}

interface Recall {
  id: string;
  batchNumber: string;
  recallStatus: string;
}

interface DashboardProps {
  onNavigate: (page: Page) => void;
  pharmacyName: string;
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export default function Dashboard({ onNavigate, pharmacyName }: DashboardProps) {
  const [batches, setBatches] = useState<Batch[]>([]);
  const [expiryAlerts, setExpiryAlerts] = useState<ExpiryAlert[]>([]);
  const [recalls, setRecalls] = useState<Recall[]>([]);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get('/inventory/batches'),
      api.get('/expiry/alerts?withinDays=90'),
      api.get('/drugtrace/recalled-batches'),
      api.get('/health'),
    ]).then(([batchResponse, expiryResponse, recallResponse, healthResponse]) => {
      if (!active) return;
      setBatches(batchResponse.data?.data ?? []);
      setExpiryAlerts(expiryResponse.data?.data ?? []);
      setRecalls(recallResponse.data?.data ?? []);
      setApiOnline(healthResponse.data?.data?.status === 'UP');
    }).catch(() => {
      if (active) {
        setApiOnline(false);
        setError('We could not load your workspace data. Check your connection and refresh.');
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const stats = useMemo(() => {
    const activeBatches = batches.filter((batch) => batch.status === 'ACTIVE');
    const units = batches.reduce((total, batch) => total + Number(batch.quantityAvailable || 0), 0);
    const exposure = expiryAlerts.reduce((total, alert) => total + Number(alert.financialExposure || 0), 0);
    const expiryBuckets = [
      { name: '0–30 days', count: expiryAlerts.filter((item) => item.daysToExpiry <= 30).length, fill: '#e36b77' },
      { name: '31–60 days', count: expiryAlerts.filter((item) => item.daysToExpiry > 30 && item.daysToExpiry <= 60).length, fill: '#edb354' },
      { name: '61–90 days', count: expiryAlerts.filter((item) => item.daysToExpiry > 60).length, fill: '#4c7fe8' },
    ];
    const stockMix = [
      { name: 'Active', value: batches.filter((item) => item.status === 'ACTIVE').length },
      { name: 'Recalled', value: batches.filter((item) => item.status === 'RECALLED').length },
      { name: 'Quarantined', value: batches.filter((item) => item.status === 'QUARANTINED').length },
      { name: 'Other', value: batches.filter((item) => !['ACTIVE', 'RECALLED', 'QUARANTINED'].includes(item.status)).length },
    ].filter((item) => item.value > 0);
    return { activeBatches, units, exposure, expiryBuckets, stockMix };
  }, [batches, expiryAlerts]);

  const [dateLabel] = useState(() => new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date()));

  return (
    <div>
      <PageHeader eyebrow={dateLabel} title="Good to see you" description={`Here’s the latest operational pulse for ${pharmacyName}.`} />

      <section className="overview-hero">
        <div className="hero-content">
          <div className="hero-kicker"><Sparkles size={13} /> Pharmacy operations, at a glance</div>
          <h2 className="hero-title">A healthier way to stay ahead of risk.</h2>
          <p className="hero-description">Track stock, spot expiry exposure early, and keep every batch traceable from one calm workspace.</p>
          <div className="hero-actions">
            <button className="hero-button" onClick={() => onNavigate('inventory')}><PackagePlus size={14} /> Manage inventory</button>
            <button className="hero-button subtle" onClick={() => onNavigate('drugtrace')}>Open recall monitor <ArrowRight size={13} /></button>
          </div>
        </div>
        <div className="hero-visual" aria-hidden="true">
          <div className="hero-visual-orbit" />
          <ShieldAlert size={51} strokeWidth={1.2} />
        </div>
      </section>

      {error && <div className="alert-message" role="alert">{error}</div>}

      <section className="metric-grid" aria-label="Pharmacy metrics">
        <MetricCard icon={Boxes} label="Units on hand" value={loading ? '—' : stats.units.toLocaleString()} tone="blue" detail="Across all batches" />
        <MetricCard icon={CircleCheck} label="Active batches" value={loading ? '—' : stats.activeBatches.length} tone="mint" detail="Available to dispense" />
        <MetricCard icon={Clock3} label="Expiring in 90 days" value={loading ? '—' : expiryAlerts.length} tone="amber" detail={inr.format(stats.exposure)} />
        <MetricCard icon={ShieldAlert} label="Recall records" value={loading ? '—' : recalls.length} tone="rose" detail="Requires review" />
      </section>

      <section className="dashboard-grid">
        <article className="surface-card">
          <div className="surface-header">
            <div>
              <h2 className="surface-title">Expiry watch</h2>
              <p className="surface-subtitle">Batches approaching expiry · next 90 days</p>
            </div>
            <button className="surface-action" onClick={() => onNavigate('expiry')}>View report <ArrowRight size={13} /></button>
          </div>
          {loading ? <div className="chart-empty">Loading expiry data…</div> : expiryAlerts.length === 0 ? (
            <EmptyState icon={CircleCheck} title="Clear horizon" description="No active batches expire in the next 90 days. New stock will appear here automatically." />
          ) : (
            <>
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={stats.expiryBuckets} margin={{ top: 10, right: 8, left: -18, bottom: 0 }}>
                    <CartesianGrid stroke="#edf0f5" vertical={false} />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#8a97aa', fontSize: 10 }} />
                    <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fill: '#a1adbd', fontSize: 9 }} />
                    <Tooltip cursor={{ fill: '#f5f7fb' }} contentStyle={{ border: '1px solid #e8edf4', borderRadius: 10, fontSize: 11 }} />
                    <Bar dataKey="count" name="Batches" radius={[7, 7, 0, 0]} barSize={34}>
                      {stats.expiryBuckets.map((entry) => <Cell key={entry.name} fill={entry.fill} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="chart-legend">
                {stats.expiryBuckets.map((item) => <span className="legend-item" key={item.name}><span className="legend-dot" style={{ background: item.fill }} />{item.name}: {item.count}</span>)}
              </div>
            </>
          )}
        </article>

        <article className="surface-card">
          <div className="surface-header">
            <div>
              <h2 className="surface-title">Stock health</h2>
              <p className="surface-subtitle">Current batch status distribution</p>
            </div>
            <StatusBadge tone={apiOnline ? 'success' : 'warning'}><span className="status-dot" />{apiOnline ? 'SYSTEM LIVE' : 'CHECK CONNECTION'}</StatusBadge>
          </div>
          {loading ? <div className="chart-empty">Loading stock data…</div> : stats.stockMix.length === 0 ? (
            <EmptyState icon={Boxes} title="Your stock starts here" description="Add your first medicine batch to see inventory health and expiry signals." action={<button className="secondary-button" onClick={() => onNavigate('inventory')}>Go to inventory <ArrowRight size={13} /></button>} />
          ) : (
            <>
              <div className="chart-wrap">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={stats.stockMix} dataKey="value" nameKey="name" innerRadius={58} outerRadius={83} paddingAngle={4} stroke="none">
                      {stats.stockMix.map((item) => <Cell key={item.name} fill={item.name === 'Active' ? '#27b899' : item.name === 'Recalled' ? '#e36b77' : item.name === 'Quarantined' ? '#edb354' : '#9da9b9'} />)}
                    </Pie>
                    <Tooltip contentStyle={{ border: '1px solid #e8edf4', borderRadius: 10, fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="chart-legend">
                {stats.stockMix.map((item) => <span className="legend-item" key={item.name}><span className="legend-dot" style={{ background: item.name === 'Active' ? '#27b899' : item.name === 'Recalled' ? '#e36b77' : item.name === 'Quarantined' ? '#edb354' : '#9da9b9' }} />{item.name} · {item.value}</span>)}
              </div>
            </>
          )}
        </article>
      </section>

      <section className="surface-card" style={{ marginBottom: 17 }}>
        <div className="surface-header">
          <div>
            <h2 className="surface-title">Your next best actions</h2>
            <p className="surface-subtitle">A few useful places to continue from</p>
          </div>
          <TrendingUp size={17} color="#7f91ad" />
        </div>
        <div className="quick-action-grid">
          <button className="quick-action" onClick={() => onNavigate('inventory')}>
            <span className="quick-action-icon"><PackagePlus size={17} /></span>
            <span><span className="quick-action-title">Receive new stock</span><span className="quick-action-description">Add batches and track quantities</span></span>
            <ArrowRight size={14} style={{ marginLeft: 'auto', color: '#a2adbd' }} />
          </button>
          <button className="quick-action" onClick={() => onNavigate('expiry')}>
            <span className="quick-action-icon" style={{ color: '#bf852c', background: '#fff5e5' }}><AlertTriangle size={17} /></span>
            <span><span className="quick-action-title">Review expiry risk</span><span className="quick-action-description">Prioritize stock nearing expiry</span></span>
            <ArrowRight size={14} style={{ marginLeft: 'auto', color: '#a2adbd' }} />
          </button>
          <button className="quick-action" onClick={() => onNavigate('storage')}>
            <span className="quick-action-icon" style={{ color: '#268eb4', background: '#eaf7fb' }}><Thermometer size={17} /></span>
            <span><span className="quick-action-title">Log cold-chain reading</span><span className="quick-action-description">Keep storage conditions visible</span></span>
            <ArrowRight size={14} style={{ marginLeft: 'auto', color: '#a2adbd' }} />
          </button>
        </div>
      </section>

      <section className="surface-card flush">
        <div className="surface-header" style={{ padding: '19px 20px 0' }}>
          <div>
            <h2 className="surface-title">Recently added batches</h2>
            <p className="surface-subtitle">A quick look at the latest inventory intake</p>
          </div>
          <button className="surface-action" onClick={() => onNavigate('inventory')}>All inventory <ArrowRight size={13} /></button>
        </div>
        {loading ? <div className="chart-empty">Loading batches…</div> : batches.length === 0 ? (
          <EmptyState icon={PackagePlus} title="No batches yet" description="Once you add stock, your latest batch activity will show up here." action={<button className="secondary-button" onClick={() => onNavigate('inventory')}>Add your first batch <ArrowRight size={13} /></button>} />
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th>Units</th><th>Status</th></tr></thead>
              <tbody>
                {batches.slice(0, 5).map((batch) => (
                  <tr key={batch.id}>
                    <td><div className="table-primary">{batch.brandName || batch.genericName || 'Medicine'}</div><div className="table-secondary">{batch.genericName || 'Catalogue item'}</div></td>
                    <td>{batch.batchNumber}</td>
                    <td>{batch.expiryDate ? new Date(batch.expiryDate).toLocaleDateString() : '—'}</td>
                    <td>{Number(batch.quantityAvailable).toLocaleString()}</td>
                    <td><StatusBadge tone={batch.status === 'ACTIVE' ? 'success' : batch.status === 'RECALLED' ? 'danger' : 'warning'}>{batch.status}</StatusBadge></td>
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

import { useState, type ChangeEvent, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { Activity, Check, LockKeyhole, Pill, ShieldCheck } from 'lucide-react';
import api from '../api/client';

interface AuthenticatedUser {
  fullName: string;
  email: string;
  pharmacyName?: string | null;
  roles?: string[];
}

interface Props {
  onAuthenticated: (user: AuthenticatedUser) => void;
}

interface SetupForm {
  fullName: string;
  email: string;
  password: string;
  pharmacyName: string;
  licenseNumber: string;
  contactEmail: string;
  contactPhone: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
}

const initialForm: SetupForm = {
  fullName: '',
  email: '',
  password: '',
  pharmacyName: '',
  licenseNumber: '',
  contactEmail: '',
  contactPhone: '',
  address: '',
  city: '',
  state: '',
  postalCode: '',
};

function messageFrom(error: unknown) {
  if (isAxiosError(error)) return error.response?.data?.message || error.message;
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

export default function AuthPage({ onAuthenticated }: Props) {
  const [mode, setMode] = useState<'login' | 'setup'>('login');
  const [form, setForm] = useState(initialForm);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const update = (key: keyof SetupForm) => (event: ChangeEvent<HTMLInputElement>) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
  };

  const field = (key: keyof SetupForm, label: string, type = 'text', autoComplete?: string, placeholder?: string) => (
    <label key={key} className="field auth-field">
      {label}
      <input
        required
        type={type}
        value={form[key]}
        onChange={update(key)}
        autoComplete={autoComplete}
        minLength={key === 'password' ? 8 : undefined}
        placeholder={placeholder}
      />
    </label>
  );

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const response = mode === 'login'
        ? await api.post('/auth/login', { email: form.email, password: form.password })
        : await api.post('/auth/setup', form);
      const data = response.data?.data;
      const token: unknown = data?.token;
      if (typeof token !== 'string' || token.length === 0) {
        throw new Error('The server response did not include an authentication token.');
      }
      localStorage.setItem('pharmaguard_token', token);
      onAuthenticated({
        fullName: typeof data.fullName === 'string' ? data.fullName : form.fullName,
        email: typeof data.email === 'string' ? data.email : form.email,
        pharmacyName: typeof data.pharmacyName === 'string' ? data.pharmacyName : null,
        roles: Array.isArray(data.roles) ? data.roles : [],
      });
    } catch (requestError) {
      setError(messageFrom(requestError));
    } finally {
      setBusy(false);
    }
  };

  const commonFields: [keyof SetupForm, string, string, string, string][] = [
    ['email', 'Email address', 'email', 'email', 'you@pharmacy.com'],
    ['password', 'Password', 'password', mode === 'login' ? 'current-password' : 'new-password', mode === 'login' ? 'Your password' : 'At least 8 characters'],
  ];
  const pharmacyFields: [keyof SetupForm, string, string, string, string][] = [
    ['pharmacyName', 'Pharmacy name', 'text', 'organization', 'e.g. Greenfield Pharmacy'],
    ['licenseNumber', 'Pharmacy license number', 'text', 'off', 'Enter your license number'],
    ['contactEmail', 'Pharmacy contact email', 'email', 'email', 'contact@pharmacy.com'],
    ['contactPhone', 'Contact phone', 'tel', 'tel', '+1 555 0100'],
    ['address', 'Street address', 'text', 'street-address', 'Street and number'],
    ['city', 'City', 'text', 'address-level2', 'City'],
    ['state', 'State / region', 'text', 'address-level1', 'State'],
    ['postalCode', 'Postal code', 'text', 'postal-code', 'Postal code'],
  ];

  return (
    <div className="auth-layout">
      <aside className="auth-story">
        <div className="auth-logo">
          <span className="auth-logo-mark"><Pill size={19} /></span>
          PharmaGuard <span style={{ color: '#91b5ff' }}>360</span>
        </div>
        <div className="auth-story-content">
          <div className="hero-kicker"><Activity size={13} /> Pharmacy operations, made clearer</div>
          <h1 className="auth-story-title">Protect every batch. Empower every decision.</h1>
          <p className="auth-story-copy">A calmer command center for inventory, recalls, expiry risk, and the everyday details that keep pharmacy care moving.</p>
          <div className="auth-points">
            <div className="auth-point"><Check size={16} /> Trace stock from intake to shelf</div>
            <div className="auth-point"><Check size={16} /> Catch expiry and recall risks earlier</div>
            <div className="auth-point"><Check size={16} /> Keep your pharmacy data in one place</div>
          </div>
        </div>
        <div className="auth-story-footer">PharmaGuard 360 · Pharmacy risk management</div>
      </aside>

      <main className="auth-panel">
        <section className="auth-card">
          <div className="auth-logo"><span className="auth-logo-mark"><Pill size={18} /></span>PharmaGuard 360</div>
          <h2 className="auth-title">{mode === 'login' ? 'Welcome back' : 'Set up your pharmacy'}</h2>
          <p className="auth-description">
            {mode === 'login'
              ? 'Sign in to pick up where your pharmacy left off.'
              : 'Create your pharmacy workspace and administrator account.'}
          </p>

          <form onSubmit={submit} className="auth-form">
            {mode === 'setup' && field('fullName', 'Your full name', 'text', 'name', 'e.g. Alex Morgan')}
            {commonFields.map(([key, label, type, autoComplete, placeholder]) => field(key, label, type, autoComplete, placeholder))}
            {mode === 'setup' && (
              <>
                <div className="auth-section-label"><span>Pharmacy profile</span><span>Step 1 of 1</span></div>
                <div className="form-grid auth-form-grid">
                  {pharmacyFields.map(([key, label, type, autoComplete, placeholder]) => field(key, label, type, autoComplete, placeholder))}
                </div>
              </>
            )}
            {error && <div className="alert-message" role="alert">{error}</div>}
            <button type="submit" className="primary-button auth-submit" disabled={busy}>
              {busy ? 'Please wait…' : mode === 'login' ? 'Sign in to workspace' : 'Create pharmacy workspace'}
            </button>
          </form>

          <button type="button" className="auth-switch" onClick={() => { setError(''); setMode(mode === 'login' ? 'setup' : 'login'); }}>
            {mode === 'login' ? 'New to PharmaGuard? Set up your pharmacy' : 'Already have a workspace? Sign in'}
          </button>
          <div className="auth-trust"><LockKeyhole size={12} /><ShieldCheck size={12} /> Secure access · Pharmacy-scoped data</div>
        </section>
      </main>
    </div>
  );
}

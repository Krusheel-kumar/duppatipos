import React, { useState } from 'react';
import { posApiClient } from '../api/posApiClient';

interface AuthLoginScreenProps {
  onLoginSuccess: (user: { name: string; email: string; role: string }) => void;
  connectivity: 'ONLINE' | 'RECONNECTING' | 'OFFLINE';
  sessionMessage?: string | null;
}

export const AuthLoginScreen: React.FC<AuthLoginScreenProps> = ({
  onLoginSuccess,
  connectivity,
  sessionMessage,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }
    setError(null);
    setIsLoading(true);
    try {
      const res = await posApiClient.login(email.trim(), password, rememberMe);
      onLoginSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Check your credentials or Wi-Fi.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #f8fafc 0%, #eff6ff 100%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '420px',
          background: '#ffffff',
          borderRadius: '16px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 20px 45px rgba(15, 23, 42, 0.08)',
          padding: '28px',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
          <img
            src="./krunnex-pos-logo.png"
            alt="Krunnex POS"
            style={{ height: '42px', width: 'auto', objectFit: 'contain', margin: '0 auto 10px', display: 'block' }}
          />
          <h1 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 800, color: '#0f172a' }}>
            Sign in to Duppati POS
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '0.84rem', color: '#64748b' }}>
            Enter your Staff or Admin credentials to load live inventory
          </p>
        </div>

        {sessionMessage && (
          <div
            role="status"
            style={{
              background: '#fffbeb',
              border: '1px solid #fcd34d',
              color: '#92400e',
              padding: '10px 12px',
              borderRadius: '8px',
              fontSize: '0.82rem',
              fontWeight: 600,
              marginBottom: '14px',
            }}
          >
            {sessionMessage}
          </div>
        )}

        {error && (
          <div
            role="alert"
            style={{
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#b91c1c',
              padding: '10px 12px',
              borderRadius: '8px',
              fontSize: '0.82rem',
              fontWeight: 600,
              marginBottom: '14px',
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <label htmlFor="auth-email" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
              Email / Username
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoFocus
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="cashier@krunnex.com or admin@krunnex.com"
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                fontSize: '0.9rem',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <label htmlFor="auth-password" style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#334155', marginBottom: '5px' }}>
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                fontSize: '0.9rem',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: '#475569', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
            />
            <span>Keep this counter signed in (7 days)</span>
          </label>

          <button
            type="submit"
            disabled={isLoading}
            style={{
              width: '100%',
              padding: '11px',
              borderRadius: '9px',
              border: 'none',
              background: isLoading ? '#94a3b8' : '#2563eb',
              color: '#ffffff',
              fontSize: '0.92rem',
              fontWeight: 700,
              cursor: isLoading ? 'not-allowed' : 'pointer',
              marginTop: '4px',
            }}
          >
            {isLoading ? 'Signing in & loading catalog...' : 'Sign In'}
          </button>
        </form>

        <div
          style={{
            marginTop: '18px',
            paddingTop: '14px',
            borderTop: '1px solid #f1f5f9',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.78rem',
            fontWeight: 600,
            color: connectivity === 'ONLINE' ? '#15803d' : connectivity === 'RECONNECTING' ? '#b45309' : '#b91c1c',
          }}
        >
          <span
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '999px',
              background: connectivity === 'ONLINE' ? '#10b981' : connectivity === 'RECONNECTING' ? '#f59e0b' : '#ef4444',
              display: 'inline-block',
            }}
          />
          <span>
            {connectivity === 'ONLINE'
              ? 'Server Connected (Online)'
              : connectivity === 'RECONNECTING'
              ? 'Reconnecting to Server...'
              : 'Offline — Check Store Wi-Fi'}
          </span>
        </div>
        <div style={{ textAlign: 'center', marginTop: '6px', fontSize: '0.7rem', color: '#94a3b8' }}>
          {posApiClient.getConfig().baseUrl.replace(/^https?:\/\//, '')} •{' '}
          {typeof window !== 'undefined' &&
          Boolean((window as unknown as { desktopPos?: { isDesktop?: boolean } }).desktopPos?.isDesktop)
            ? 'Desktop IPC'
            : 'Web'}
        </div>
      </div>
    </div>
  );
};

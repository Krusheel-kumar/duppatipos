import React, { useState } from 'react';
import { posApiClient } from '../api/posApiClient';

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (user: { name: string; email: string; role: string }) => void;
  defaultRole?: 'cashier' | 'admin';
}

export const LoginModal: React.FC<LoginModalProps> = ({ isOpen, onClose, onLoginSuccess, defaultRole = 'cashier' }) => {
  const [email, setEmail] = useState(defaultRole === 'admin' ? 'admin@krunnex.com' : 'cashier@krunnex.com');
  const [password, setPassword] = useState(defaultRole === 'admin' ? 'admin123' : 'cashier123');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      const res = await posApiClient.login(email, password);
      onLoginSuccess(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
      }}
    >
      <div
        style={{
          background: '#ffffff',
          borderRadius: '14px',
          width: '100%',
          maxWidth: '400px',
          padding: '24px',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.25)',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800, color: '#0f172a' }}>
            Sign In to Duppati POS
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'transparent', border: 'none', fontSize: '1.2rem', cursor: 'pointer', color: '#64748b' }}
          >
            ✕
          </button>
        </div>

        <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
          <button
            type="button"
            onClick={() => { setEmail('cashier@krunnex.com'); setPassword('cashier123'); setError(null); }}
            style={{
              flex: 1,
              padding: '7px 10px',
              borderRadius: '8px',
              border: email === 'cashier@krunnex.com' ? '2px solid #0f172a' : '1px solid #cbd5e1',
              background: email === 'cashier@krunnex.com' ? '#f1f5f9' : '#ffffff',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              color: '#0f172a',
            }}
          >
            👤 Cashier Login
          </button>
          <button
            type="button"
            onClick={() => { setEmail('admin@krunnex.com'); setPassword('admin123'); setError(null); }}
            style={{
              flex: 1,
              padding: '7px 10px',
              borderRadius: '8px',
              border: email === 'admin@krunnex.com' ? '2px solid #047857' : '1px solid #cbd5e1',
              background: email === 'admin@krunnex.com' ? '#ecfdf5' : '#ffffff',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              color: '#047857',
            }}
          >
            🛡️ Admin Login
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                fontSize: '0.9rem',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
              Password
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                fontSize: '0.9rem',
                boxSizing: 'border-box',
              }}
            />
          </div>

          {error && (
            <div style={{ background: '#fef2f2', color: '#b91c1c', padding: '8px 10px', borderRadius: '6px', fontSize: '0.82rem' }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            style={{
              background: '#0f172a',
              color: '#ffffff',
              border: 'none',
              borderRadius: '8px',
              padding: '10px 14px',
              fontWeight: 700,
              fontSize: '0.92rem',
              cursor: isLoading ? 'not-allowed' : 'pointer',
              marginTop: '4px',
            }}
          >
            {isLoading ? 'Signing in...' : 'Sign In & Sync Catalog'}
          </button>
        </form>
      </div>
    </div>
  );
};

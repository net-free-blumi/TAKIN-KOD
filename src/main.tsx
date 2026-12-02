import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ConfirmHost } from './components/ConfirmDialog';
import './index.css';
import { reportClientError } from './services/api.ts';

// כל שגיאה בדפדפן נרשמת ביומן הבאגים בשרת (כפתור "באגים") עם הדף, הדפדפן והשורה בקוד
window.addEventListener('error', (e) => {
  if (!e.message) return; // שגיאת טעינת תמונה/סקריפט חיצוני
  reportClientError('js_error', e.message, e.error?.stack, e.filename, `${e.lineno}:${e.colno}`);
});
window.addEventListener('unhandledrejection', (e) => {
  const r: any = e.reason;
  const msg = String(r?.message || r || '');
  // בקשות רשת שנכשלו כבר מטופלות במסך עצמו (שרת לא זמין וכו')
  if (/Failed to fetch|NetworkError|Load failed|נדרשת התחברות/i.test(msg)) return;
  reportClientError('promise', msg, r?.stack);
});

// אם מסך קורס: במקום דף לבן - הודעה ידידותית עם כפתור רענון, והשגיאה נשלחת ליומן הבאגים
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    reportClientError('react_crash', error.message, `${error.stack || ''}
--- רכיב:${info.componentStack || ''}`.slice(0, 3000));
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div dir="rtl" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, fontFamily: 'Heebo, system-ui, sans-serif' }}>
        <div style={{ maxWidth: 420, textAlign: 'center', background: '#0e1522', border: '1px solid #233348', borderRadius: 20, padding: 28, color: '#e8eef7' }}>
          <div style={{ fontSize: 44 }}>🛠️</div>
          <h1 style={{ fontSize: 20, fontWeight: 800, margin: '10px 0 6px' }}>משהו השתבש בתצוגה</h1>
          <p style={{ color: '#9fb0c4', fontSize: 14, lineHeight: 1.6 }}>הבוט ממשיך לעבוד כרגיל. התקלה נרשמה ביומן הבאגים עם כל הפרטים.</p>
          <button onClick={() => window.location.reload()} style={{ marginTop: 16, padding: '10px 22px', borderRadius: 12, background: '#f59e0b', color: '#111', fontWeight: 800, border: 0, cursor: 'pointer' }}>
            רענון הדף
          </button>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
    <ConfirmHost />
  </ErrorBoundary>,
);

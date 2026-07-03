import { useState } from 'react';
import { pb } from '../lib/pb';

export default function IngestSettings() {
  const model = pb.authStore.model;
  const [token, setToken] = useState<string>((model as { ingest_token?: string } | null)?.ingest_token ?? '');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  async function regenerate() {
    if (token && !confirm('Generate a new token? Existing automations will stop working until updated.')) return;
    setBusy(true);
    try {
      const bytes = new Uint8Array(24);
      crypto.getRandomValues(bytes);
      const fresh = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      const updated = await pb.collection('users').update(model!.id, { ingest_token: fresh });
      pb.authStore.save(pb.authStore.token, updated);
      setToken(fresh);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card ingest-card">
      <header className="card-header">
        <h3>Automatic tracking</h3>
        <span className="goal-badge">iOS Shortcuts · Tasker · scripts</span>
      </header>
      <p className="muted small">
        Automations can push counts (steps, hours slept…) without opening the app. Point them at:
      </p>
      <pre className="ingest-example">{`POST /api/habitgrid/ingest
X-Ingest-Token: ${token || '<generate a token below>'}

{"habit": "Steps", "count": 8432, "date": "YYYY-MM-DD"}`}</pre>
      <p className="muted small">
        The habit is matched by name. Automatic pushes never overwrite a day you logged manually.
      </p>
      <div className="form-actions">
        <button onClick={regenerate} disabled={busy}>
          {token ? 'Regenerate token' : 'Generate token'}
        </button>
        {token && (
          <button
            className="secondary"
            onClick={async () => {
              await navigator.clipboard.writeText(token);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? 'Copied ✓' : 'Copy token'}
          </button>
        )}
      </div>
    </section>
  );
}

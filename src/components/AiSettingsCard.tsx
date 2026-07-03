import { useState } from 'react';
import { pb } from '../lib/pb';

interface AiFields {
  ai_url?: string;
  ai_model?: string;
  ai_key?: string;
}

export default function AiSettingsCard() {
  const model = pb.authStore.model as (AiFields & { id: string }) | null;
  const [url, setUrl] = useState(model?.ai_url ?? '');
  const [name, setName] = useState(model?.ai_model ?? '');
  const [key, setKey] = useState(model?.ai_key ?? '');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [status, setStatus] = useState('');

  async function save() {
    setSaving(true);
    setSaved(false);
    try {
      const updated = await pb.collection('users').update(model!.id, {
        ai_url: url.trim(),
        ai_model: name.trim(),
        ai_key: key.trim(),
      });
      pb.authStore.save(pb.authStore.token, updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } finally {
      setSaving(false);
    }
  }

  async function generate() {
    setGenerating(true);
    setStatus('Asking your model… (local models can take a minute)');
    try {
      const res = await fetch('/api/habitgrid/analyze', {
        method: 'POST',
        headers: { Authorization: pb.authStore.token },
      });
      const data = await res.json();
      if (!res.ok) {
        setStatus(`⚠ ${data.error ?? `request failed (${res.status})`}`);
      } else {
        setStatus(`✓ ${data.created} insight${data.created === 1 ? '' : 's'} added — see the Life tab`);
      }
    } catch {
      setStatus('⚠ could not reach the server');
    } finally {
      setGenerating(false);
    }
  }

  return (
    <section className="card">
      <header className="card-header">
        <h3>Your AI model</h3>
        <span className="goal-badge">Ollama · LM Studio · any OpenAI-compatible</span>
      </header>
      <p className="muted small">
        Point HabitGrid at a model you control. It sends your stat pack there and posts the
        returned insights to your Life tab — nothing goes to a third party unless you point it at one.
      </p>
      <div className="ai-form">
        <label>
          Endpoint
          <input
            placeholder="http://127.0.0.1:11434/v1"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <span className="hint">Ollama default: http://127.0.0.1:11434/v1</span>
        </label>
        <label>
          Model
          <input placeholder="llama3.1" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          API key
          <input
            type="password"
            placeholder="not needed for Ollama"
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
        </label>
      </div>
      <div className="form-actions">
        <button onClick={save} disabled={saving}>
          {saved ? 'Saved ✓' : 'Save'}
        </button>
        <button className="secondary" onClick={generate} disabled={generating || !url || !name}>
          {generating ? 'Generating…' : '✨ Generate insights'}
        </button>
      </div>
      {status && <p className="muted small">{status}</p>}
    </section>
  );
}

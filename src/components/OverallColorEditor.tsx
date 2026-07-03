import { useState } from 'react';
import { pb } from '../lib/pb';
import { SWATCHES } from './HabitForm';

interface Props {
  color: string;
  outline: string; // '' = same as color
  onSaved: (color: string, outline: string) => void;
  onCancel: () => void;
}

export default function OverallColorEditor({ color, outline, onSaved, onCancel }: Props) {
  const [c, setC] = useState(color);
  const [o, setO] = useState(outline);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const updated = await pb.collection('users').update(pb.authStore.model!.id, {
        overall_color: c,
        overall_outline_color: o,
      });
      pb.authStore.save(pb.authStore.token, updated);
      onSaved(c, o);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overall-editor">
      <div className="swatches">
        <span className="hint">Cells</span>
        {SWATCHES.map((s) => (
          <button
            key={s}
            type="button"
            className={`swatch${s === c ? ' selected' : ''}`}
            style={{ background: s }}
            onClick={() => setC(s)}
            aria-label={`overall color ${s}`}
          />
        ))}
        <input type="color" value={c} onChange={(e) => setC(e.target.value)} title="Custom color" />
      </div>
      <div className="swatches outline-swatches">
        <span className="hint">Weekly outline</span>
        <button
          type="button"
          className={`swatch swatch-auto${o === '' ? ' selected' : ''}`}
          onClick={() => setO('')}
          title="Same as cell color"
        >
          auto
        </button>
        {SWATCHES.map((s) => (
          <button
            key={s}
            type="button"
            className={`swatch${s === o ? ' selected' : ''}`}
            style={{ background: s }}
            onClick={() => setO(s)}
            aria-label={`overall outline ${s}`}
          />
        ))}
        <input type="color" value={o || c} onChange={(e) => setO(e.target.value)} title="Custom outline color" />
      </div>
      <div className="form-actions">
        <button onClick={save} disabled={busy}>Save</button>
        <button className="secondary" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

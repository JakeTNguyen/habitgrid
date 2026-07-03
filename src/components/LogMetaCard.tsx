import { useEffect, useState } from 'react';
import { pb } from '../lib/pb';
import { deviceSummary, locationEnabled, setLocationEnabled } from '../lib/logmeta';

interface DeviceRow {
  device: string;
  logs: number;
  first: string;
  last: string;
}

export default function LogMetaCard() {
  const [locOn, setLocOn] = useState(locationEnabled());
  const [devices, setDevices] = useState<DeviceRow[] | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const events = await pb
          .collection('log_events')
          .getFullList<{ device: string; ts: string }>({ fields: 'device,ts', sort: 'ts' });
        const grouped = new Map<string, DeviceRow>();
        for (const e of events) {
          const key = e.device || 'Unknown';
          const day = e.ts.slice(0, 10);
          const row = grouped.get(key);
          if (row) {
            row.logs++;
            if (day > row.last) row.last = day;
          } else {
            grouped.set(key, { device: key, logs: 1, first: day, last: day });
          }
        }
        setDevices([...grouped.values()].sort((a, b) => (a.last < b.last ? 1 : -1)));
      } catch {
        setDevices([]);
      }
    })();
  }, []);

  return (
    <section className="card">
      <header className="card-header">
        <h3>Log metadata</h3>
        <span className="goal-badge">this device: {deviceSummary()}</span>
      </header>
      <p className="muted small">
        Every log records when it happened (local time + timezone), the device and browser,
        whether the app was installed as a PWA, and online/offline state — fuel for future
        time-of-day, travel, and device-history insights.
      </p>
      <label className="loc-toggle">
        <input
          type="checkbox"
          checked={locOn}
          onChange={(e) => {
            setLocationEnabled(e.target.checked);
            setLocOn(e.target.checked);
          }}
        />
        Also capture coarse location (~1&nbsp;km, per-device opt-in; the browser will ask for permission)
      </label>

      {devices && devices.length > 0 && (
        <table className="month-table">
          <thead>
            <tr><th>device</th><th>logs</th><th>first seen</th><th>last seen</th></tr>
          </thead>
          <tbody>
            {devices.map((d) => (
              <tr key={d.device}>
                <td>{d.device}</td>
                <td>{d.logs}</td>
                <td>{d.first}</td>
                <td>{d.last}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

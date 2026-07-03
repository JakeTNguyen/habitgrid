// Smoke test: spawns the MCP server over stdio, runs the JSON-RPC handshake,
// lists tools, and exercises a few of them against a live HabitGrid.
// Usage: HABITGRID_TOKEN=... node test/smoke.mjs
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const child = spawn(process.execPath, [path.join(here, '..', 'src', 'index.js')], {
  stdio: ['pipe', 'pipe', 'inherit'],
  env: process.env,
});

let buffer = '';
const pending = new Map();
child.stdout.on('data', (chunk) => {
  buffer += chunk.toString();
  let idx;
  while ((idx = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  }
});

let nextId = 1;
function rpc(method, params) {
  const id = nextId++;
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  return new Promise((resolve, reject) => {
    pending.set(id, resolve);
    setTimeout(() => reject(new Error(`timeout: ${method}`)), 15000);
  });
}

function notify(method, params) {
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
}

const fail = (msg) => {
  console.error('FAIL:', msg);
  child.kill();
  process.exit(1);
};

const init = await rpc('initialize', {
  protocolVersion: '2024-11-05',
  capabilities: {},
  clientInfo: { name: 'smoke', version: '0' },
});
if (init.result?.serverInfo?.name !== 'habitgrid') fail('bad initialize response');
notify('notifications/initialized', {});
console.log('initialize ok:', init.result.serverInfo);

const tools = await rpc('tools/list', {});
const names = tools.result.tools.map((t) => t.name);
console.log(`tools (${names.length}):`, names.join(', '));
for (const required of ['list_habits', 'correlations', 'wrapped', 'chart_heatmap', 'push_insight', 'export_csv']) {
  if (!names.includes(required)) fail(`missing tool ${required}`);
}

async function call(name, args = {}) {
  const res = await rpc('tools/call', { name, arguments: args });
  if (res.error) fail(`${name}: ${JSON.stringify(res.error)}`);
  const text = res.result.content?.[0]?.text ?? '';
  console.log(`\n== ${name} ==\n${text.slice(0, 600)}${text.length > 600 ? '…' : ''}`);
  return JSON.parse(text);
}

const habits = await call('list_habits');
if (!Array.isArray(habits) || habits.length === 0) fail('no habits returned');

await call('descriptive_stats');
await call('correlations', { lag: 0 });
await call('weekday_patterns');
await call('time_of_day');
await call('device_history');
await call('wrapped', { year: 2026 });

const csv = await call('export_csv', { filename: 'smoke.csv' });
if (!csv.path || csv.rows < 1) fail('csv export empty');

const chart = await call('chart_heatmap', { habit: habits[0].name });
if (!chart.path) fail('heatmap not written');

await call('chart_line', { habit: habits[0].name, rolling_days: 7 });
await call('chart_bar', { habit: habits[0].name });

const pushed = await call('push_insight', {
  text: 'MCP smoke test: your data pipeline is alive 🎉',
  tag: 'fun',
});
if (!pushed.ok) fail('push_insight failed');

console.log('\nSMOKE OK');
child.kill();
process.exit(0);

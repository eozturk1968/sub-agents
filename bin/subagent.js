#!/usr/bin/env node
// Called by the group leader to hand a task to a sub-agent:
//   node subagent.js AGENT_NAME "TASK"
// It asks the running Sub-Agents app to run that model's own CLI,
// so the call shows up on the sub-agent's box and in its chat window.
const http = require('http');
const fs = require('fs');
const path = require('path');

const [agent, ...rest] = process.argv.slice(2);
const task = rest.join(' ').trim();
// `subagent --list` prints the agents on the canvas (asks the app for a name that can't exist).
const listing = agent === '--list' || agent === '-l';
if (!listing && (!agent || !task)) {
  console.error('Usage: subagent AGENT_NAME "TASK"   or   subagent --list');
  process.exit(2);
}

let bridge;
try {
  bridge = JSON.parse(fs.readFileSync(path.join(require('os').homedir(), '.sub-agents', 'bridge.json'), 'utf8'));
} catch (e) {
  console.error('The Sub-Agents app is not running, so the sub-agent cannot be called.');
  process.exit(1);
}

if (listing) { listTeams(); } else { run(); }

// `subagent --list`: every open tab with its agents. Add --json for the raw data.
function listTeams() {
  const asJson = rest.includes('--json');
  const body = JSON.stringify({ token: bridge.token });
  const req = http.request({ host: '127.0.0.1', port: bridge.port, path: '/agents', method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => {
    let out = '';
    res.on('data', (d) => { out += d; });
    res.on('end', () => {
      if (res.statusCode === 404) return oldList();  // app from before tabs were listed
      if (res.statusCode !== 200) { console.error(out.trim() || 'Could not list agents.'); process.exit(1); }
      const data = JSON.parse(out);
      if (asJson) { console.log(JSON.stringify(data, null, 2)); process.exit(0); }
      const lines = [];
      for (const t of data.tabs) {
        lines.push('Team "' + t.title + '": ' + t.agents.length + ' agent' + (t.agents.length === 1 ? '' : 's') +
          (t.leader ? ', leader ' + t.leader : '') + (t.folder ? ', folder ' + t.folder : ''));
        for (const a of t.agents) {
          lines.push('  - ' + a.name + '  (' + a.model + (a.tool ? ', ' + a.tool : '') + ')' +
            (a.reportsTo ? '  reports to ' + a.reportsTo : '  [leader]') + (a.alsoReportsTo && a.alsoReportsTo.length ? ', also ' + a.alsoReportsTo.join(', ') : '') + (a.signedIn ? '' : '  [not signed in]') +
            (a.role ? '\n      role: ' + a.role : ''));
        }
        lines.push('');
      }
      console.log(lines.join('\n').trim() || '(no agents on the canvas)');
      process.exit(0);
    });
  });
  req.on('error', (e) => { console.error('Could not reach the Sub-Agents app: ' + e.message); process.exit(1); });
  req.end(body);
}

// Older apps: ask for a name that can't exist; the error lists every agent.
function oldList() {
  const body = JSON.stringify({ token: bridge.token, agent: '--list', task: 'list' });
  const req = http.request({ host: '127.0.0.1', port: bridge.port, path: '/run', method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => {
    let out = '';
    res.on('data', (d) => { out += d; });
    res.on('end', () => {
      const m = out.match(/Agents: (.*)$/s);
      if (!m) { console.error(out.trim() || 'Could not list agents.'); process.exit(1); }
      const names = m[1].split(',').map((x) => x.trim()).filter(Boolean);
      console.log(names.length ? names.join('\n') : '(no agents on the canvas)');
      process.exit(0);
    });
  });
  req.on('error', (e) => { console.error('Could not reach the Sub-Agents app: ' + e.message); process.exit(1); });
  req.end(body);
}

function run() {
const body = JSON.stringify({ token: bridge.token, agent, task, from: process.env.SUBAGENT_FROM || undefined });
const req = http.request({
  host: '127.0.0.1',
  port: bridge.port,
  path: '/run',
  method: 'POST',
  headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }
}, (res) => {
  let tail = '';
  res.on('data', (d) => {
    const t = d.toString();
    (res.statusCode === 200 ? process.stdout : process.stderr).write(t);
    tail = (tail + t).slice(-400);
  });
  res.on('end', () => {
    if (res.statusCode !== 200) process.exit(1);
    // Only the app's own last line says how the call ended.
    process.exit(tail.trimEnd().endsWith('[sub-agent finished]') ? 0 : 1);
  });
});
req.on('error', (e) => {
  console.error('Could not reach the Sub-Agents app: ' + e.message);
  process.exit(1);
});
req.end(body);
}

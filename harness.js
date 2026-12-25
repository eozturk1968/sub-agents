// Runs each model's own CLI (Claude Code, Codex, Antigravity CLI, Hermes Agent) as a child process.
const spawn = require('cross-spawn');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HARNESSES = {
  claude: {
    name: 'Claude Code',
    bin: 'claude',
    install: process.platform === 'win32' ? 'irm https://claude.ai/install.ps1 | iex   (in PowerShell)' : 'curl -fsSL https://claude.ai/install.sh | bash',
    keyEnv: ['ANTHROPIC_API_KEY'],
    provider: 'anthropic',
    args(model, prompt, opts) {
      const a = [];
      if (opts.leaderTools && opts.leaderTools.length) a.push('--allowedTools', opts.leaderTools.join(','));
      a.push('--model', model, '-p', prompt);
      return a;
    }
  },
  codex: {
    name: 'Codex',
    bin: 'codex',
    install: 'npm install -g @openai/codex',
    keyEnv: ['OPENAI_API_KEY', 'CODEX_API_KEY'],
    provider: 'openai',
    args(model, prompt, opts) {
      const a = ['exec', '--skip-git-repo-check', '--output-last-message', opts.outFile, '-m', model];
      if (opts.fullAccess) a.push('--sandbox', 'danger-full-access');
      for (const img of opts.images || []) a.push('--image', img);
      if ((opts.images || []).length) a.push('--');
      a.push(prompt);
      return a;
    }
  },
  // Google's replacement for Gemini CLI. Uses the Google login cached by running `agy` once.
  antigravity: {
    name: 'Antigravity CLI',
    bin: 'agy',
    // Some reports say agy -p hangs without a terminal. On macOS it works fine piped,
    // and `script` can't start from a GUI app, so this stays off. See spawnTool.
    needsTty: false,
    install: process.platform === 'win32' ? 'irm https://antigravity.google/cli/install.ps1 | iex   (in PowerShell)' : 'curl -fsSL https://antigravity.google/cli/install.sh | bash',
    keyEnv: [],
    clearEnv: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    provider: 'google',
    args(model, prompt, opts) {
      const a = [];
      if (model) a.push('--model', model);
      if (opts.fullAccess) a.push('--dangerously-skip-permissions');
      a.push('-p', prompt);
      return a;
    }
  },
  // Hermes Agent (Nous Research). Model-agnostic: it uses whatever provider and model
  // the user set up with `hermes setup` (Nous Portal, OpenRouter, OpenAI, ...), stored in
  // ~/.hermes. `hermes -z PROMPT` is its scripted one-shot: final answer on stdout only.
  // The model is passed with HERMES_INFERENCE_MODEL (the -z equivalent of -m), and
  // approvals are skipped only when the user turns on --yolo (HERMES_YOLO_MODE=1).
  hermes: {
    name: 'Hermes Agent',
    bin: 'hermes',
    install: process.platform === 'win32' ? 'iex (irm https://hermesagent.com/install.ps1)   (in PowerShell)' : 'curl -fsSL https://hermesagent.com/install.sh | bash',
    keyEnv: [],
    provider: 'nous',
    loginArgs: ['-z', 'Reply with just: OK'],
    env(model, opts) {
      const e = {};
      if (model && model !== 'default') e.HERMES_INFERENCE_MODEL = model;
      if (opts.hermesYolo) e.HERMES_YOLO_MODE = '1';
      return e;
    },
    args(model, prompt, opts) {
      // A team leader keeps one named, visible Hermes session (see hermesSessionArgs).
      if (opts && opts.hermesSession) return hermesSessionArgs(model, prompt, opts);
      return ['-z', prompt];
    }
  },
  gemini: {
    name: 'Gemini CLI',
    bin: 'gemini',
    install: 'npm install -g @google/gemini-cli',
    keyEnv: ['GEMINI_API_KEY'],
    // Also cleared when using the CLI's own Google login, so a stray key isn't billed.
    clearEnv: ['GOOGLE_API_KEY'],
    provider: 'google',
    args(model, prompt, opts) {
      const a = ['-m', model];
      if (opts.fullAccess) a.push('--yolo');
      a.push('-p', prompt);
      return a;
    }
  }
};

// Hermes leader sessions: `hermes chat -q` with an explicit `--source cli`, so the session
// shows in the Hermes desktop app's list (one-shot runs default to the hidden `oneshot` source),
// and `--format stream-json`, which reports the session id. Later messages resume that session.
function hermesSessionArgs(model, prompt, opts) {
  const a = ['chat'];
  if (opts.hermesSession.id) a.push('--resume', opts.hermesSession.id);
  a.push('-q', prompt, '--oneshot', '--source', 'cli', '--format', 'stream-json');
  if (model && model !== 'default') a.push('-m', model);
  if (opts.hermesYolo) a.push('--yolo');
  for (const img of opts.images || []) a.push('--image', img);
  return a;
}

// Reads `--format stream-json` output: one JSON event per line. Text deltas are streamed,
// the session id comes from the `system` init event or the final `result` event.
function hermesStream(onChunk) {
  let buf = '';
  const st = { sessionId: null, result: null, text: '', other: '' };
  const line = (raw) => {
    const l = raw.trim();
    if (!l) return;
    let ev;
    try { ev = JSON.parse(l); } catch (e) { st.other += raw + '\n'; return; }
    if (!ev || typeof ev !== 'object') return;
    if (ev.session_id) st.sessionId = ev.session_id;
    if (ev.type === 'text' && typeof ev.text === 'string') { st.text += ev.text; onChunk(ev.text); }
    else if (ev.type === 'tool_use' && ev.name) onChunk('\n[' + ev.name + ']\n');
    else if (ev.type === 'result') st.result = ev;
  };
  return {
    st,
    feed(t) { buf += t; let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); } },
    end() { if (buf) line(buf); buf = ''; }
  };
}

// The resumed session is gone (deleted in Hermes), so a new one must be started.
const HERMES_NO_SESSION = /(no|unknown|not found|could not find|couldn't find|no such)[^\n]{0,40}session|session[^\n]{0,40}(not found|does not exist|doesn't exist|unknown)/i;

const running = new Map();

const shQuote = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

// Start a tool. Tools marked needsTty run inside `script`, which gives them a
// pseudo-terminal, on macOS and Linux.
function spawnTool(h, args, options) {
  if (h.needsTty && process.platform === 'darwin') {
    return spawn('script', ['-q', '/dev/null', h.bin, ...args], options);
  }
  if (h.needsTty && process.platform === 'linux') {
    return spawn('script', ['-q', '-e', '-c', [h.bin, ...args].map(shQuote).join(' '), '/dev/null'], options);
  }
  return spawn(h.bin, args, options);
}

// Remove terminal color codes and carriage returns from pseudo-terminal output.
function cleanTty(text) {
  return String(text)
    .replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '')
    .replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, '')
    .replace(/\x1b[@-_]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '')
    .replace(/^\^D\x08\x08/gm, '');
}

function check(harness) {
  const h = HARNESSES[harness];
  if (!h) return false;
  const r = spawn.sync(h.bin, ['--version'], { stdio: 'ignore', timeout: 15000 });
  return !r.error;
}

// keys: { anthropic: 'sk-ant-...', ... } — only the providers this run needs.
// Only known names may be added to a tool's environment.
function safeExtraEnv(e) {
  const out = {};
  if (e && typeof e.SUBAGENT_FROM === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/.test(e.SUBAGENT_FROM)) out.SUBAGENT_FROM = e.SUBAGENT_FROM;
  return out;
}
function buildEnv(keys) {
  const env = { ...process.env };
  for (const h of Object.values(HARNESSES)) {
    const k = keys[h.provider];
    // No key for this provider means "use the tool's own login", so remove any
    // key the shell may have set, or the tool would silently bill that key.
    for (const name of h.keyEnv) { if (k) env[name] = k; else delete env[name]; }
    if (!k) for (const name of h.clearEnv || []) delete env[name];
  }
  return env;
}

function run(opts, keys, onChunk) {
  const h = HARNESSES[opts.harness];
  if (!h) return Promise.resolve({ ok: false, error: 'Unknown harness: ' + opts.harness });
  const outFile = opts.harness === 'codex' ? path.join(os.tmpdir(), 'subagents-' + Date.now() + '-' + process.pid + '.txt') : null;
  const args = h.args(opts.model, opts.prompt, { ...opts, outFile });

  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      running.delete(opts.runId);
      if (outFile) { try { fs.unlinkSync(outFile); } catch (e) { /* not written */ } }
      resolve(r);
    };

    let child;
    try {
      child = spawnTool(h, args, { cwd: opts.cwd || os.homedir(), env: { ...buildEnv(keys), ...(h.env ? h.env(opts.model, opts) : {}), ...safeExtraEnv(opts.extraEnv) } });
    } catch (e) {
      return finish({ ok: false, error: e.message });
    }
    running.set(opts.runId, child);
    child.stdin.end();

    const hs = opts.harness === 'hermes' && opts.hermesSession ? hermesStream(onChunk) : null;
    child.stdout.on('data', (d) => {
      const t = h.needsTty ? cleanTty(d.toString()) : d.toString();
      out += t;
      if (hs) hs.feed(t);
      else if (opts.harness !== 'codex') onChunk(t);
    });
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('error', (e) => {
      finish({
        ok: false,
        error: e.code === 'ENOENT' ? h.name + " isn't installed. Install it with: " + h.install : e.message
      });
    });
    child.on('close', (code, signal) => {
      if (hs) return finish(hermesSessionResult(hs, code, signal, err, opts));
      let text = out.trim();
      if (outFile) { try { text = fs.readFileSync(outFile, 'utf8').trim() || text; } catch (e) { /* keep stdout */ } }
      if (signal) return finish({ ok: false, error: 'Stopped.' });
      if (code === 0) return finish({ ok: true, text });
      // hermes -z: exit 1 means it finished but wrote no text.
      if (opts.harness === 'hermes' && code === 1 && !err.trim()) return finish({ ok: true, text: text || '(no output)' });
      finish({ ok: false, error: (err.trim() || text || h.name + ' exited with code ' + code).slice(-2000) });
    });
  });
}

function hermesSessionResult(hs, code, signal, err, opts) {
  hs.end();
  const st = hs.st;
  const res = st.result || {};
  const sessionId = st.sessionId || res.session_id || (err.match(/session_id:\s*(\S+)/) || [])[1] || null;
  const text = String(res.text != null && res.text !== '' ? res.text : st.text).trim();
  if (signal) return { ok: false, error: 'Stopped.', hermesSessionId: sessionId };
  const exit = typeof res.exit_code === 'number' ? res.exit_code : code;
  // Like `hermes -z`: 0 = finished, 1 = finished without text.
  if (exit === 0 || (exit === 1 && !res.error && !err.trim())) return { ok: true, text: text || '(no output)', hermesSessionId: sessionId };
  const error = String(res.error || err.trim() || st.other.trim() || text || 'Hermes Agent exited with code ' + exit).slice(-2000);
  return { ok: false, error, hermesSessionId: sessionId, resumeFailed: !!(opts.hermesSession.id && HERMES_NO_SESSION.test(error + '\n' + err)) };
}

// `hermes sessions rename <id> <title>`. Titles must be unique in Hermes, so if the title is
// taken, try "Title (2)", "Title (3)", ... Resolves { ok, title } or { ok: false, error }.
function runHermes(args, cwd) {
  return new Promise((resolve) => {
    let out = ''; let err = '';
    let child;
    try { child = spawn('hermes', args, { cwd: cwd || os.homedir(), env: process.env }); } catch (e) { return resolve({ code: -1, out, err: e.message }); }
    child.stdin.end();
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => resolve({ code: -1, out, err: e.message }));
    child.on('close', (code) => resolve({ code, out, err }));
  });
}
async function hermesRename(id, title, cwd) {
  const base = String(title || '').trim().slice(0, 90);
  if (!id || !base) return { ok: false, error: 'Missing session id or title.' };
  let last = '';
  for (let n = 1; n <= 9; n++) {
    const t = n === 1 ? base : base + ' (' + n + ')';
    const r = await runHermes(['sessions', 'rename', id, t], cwd);
    if (r.code === 0) return { ok: true, title: t };
    last = (r.err || r.out || '').trim();
    if (!/(already|in use|exists|taken|unique|duplicate)/i.test(last)) break;
  }
  return { ok: false, error: last || 'Could not rename the Hermes session.' };
}

function stop(runId) {
  const c = running.get(runId);
  if (c) c.kill();
}

// Subscription sign-in. Only Codex supports it here ("Sign in with ChatGPT").
// Claude Code / Gemini CLI: check the tool is already logged in on this computer
// by running a tiny prompt with no API key.
const TERM = process.platform === 'win32' ? 'PowerShell' : 'Terminal';
const LOGIN_HELP = {
  claude: "Claude Code isn't logged in. Open " + TERM + ", run: claude  then log in with your Claude account, quit it, and click the button again.",
  gemini: "Gemini CLI isn't logged in. Open " + TERM + ", run: gemini  then choose Login with Google, finish in your browser, quit it, and click the button again.",
  antigravity: "Antigravity CLI isn't signed in. Open " + TERM + ", run: agy  then sign in with your Google account, trust the folder if it asks, quit it with /quit, and click the button again.",
  hermes: "Hermes Agent isn't set up yet. Open " + TERM + ", run: hermes setup  then pick a provider and model (for example Nous Portal with: hermes setup --portal), and click the button again."
};
function checkCliLogin(harness) {
  const h = HARNESSES[harness];
  return new Promise((resolve) => {
    let out = '';
    let child;
    try { child = spawnTool(h, h.loginArgs || ['-p', 'Reply with just: OK'], { env: buildEnv({}) }); } catch (e) { return resolve({ ok: false, error: e.message }); }
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 120000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, error: e.code === 'ENOENT' ? h.name + " isn't installed. Install it with: " + h.install : e.message }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve({ ok: true });
      resolve({ ok: false, error: LOGIN_HELP[harness] + (out.trim() ? '\n\nDetails: ' + out.trim().slice(-300) : '') });
    });
  });
}

function login(harness, onUrl) {
  if (harness === 'claude' || harness === 'gemini' || harness === 'antigravity' || harness === 'hermes') return checkCliLogin(harness);
  if (harness !== 'codex') return Promise.resolve({ ok: false, error: 'Subscription sign-in is not available for this model.' });
  return new Promise((resolve) => {
    let log = '';
    let sentUrl = false;
    let child;
    try { child = spawn('codex', ['login']); } catch (e) { return resolve({ ok: false, error: e.message }); }
    const watch = (d) => {
      log += d.toString();
      const m = !sentUrl && log.match(/https:\/\/\S+/);
      if (m) { sentUrl = true; onUrl(m[0]); }
    };
    child.stdout.on('data', watch);
    child.stderr.on('data', watch);
    child.on('error', (e) => resolve({
      ok: false,
      error: e.code === 'ENOENT' ? "Codex isn't installed. Install it with: " + HARNESSES.codex.install : e.message
    }));
    child.on('close', (code) => resolve(code === 0 ? { ok: true } : { ok: false, error: log.trim().slice(-500) || 'Sign-in did not finish.' }));
  });
}

module.exports = {
  hermesRename, hermesSessionArgs, HARNESSES, check, run, stop, login };

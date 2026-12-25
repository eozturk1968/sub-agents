'use strict';
/* global api, S, TABS, ACTIVE, currentTab, save, notice, renderNodes */
// Hermes leader sessions: a Hermes Agent that leads a team keeps ONE named session in Hermes
// ("Spring27ECE"), visible in the Hermes desktop app. The first message creates it with the
// team brief; later messages resume it. Stored per tab in S.hermesSess = { agentName: { id, title, hash } }.

let HERMES_APP = { available: false, name: null };
api.hermesAppInfo().then((r) => { HERMES_APP = r || HERMES_APP; try { renderNodes(); } catch (e) { /* not drawn yet */ } }).catch(() => {});

const hermesSessionsOn = () => S.hermesNamedSessions !== false;

// Use a named session for this agent? Only Hermes agents that lead (the tab's leader or
// anyone with sub-agents), and only when the setting is on.
function usesHermesSession(m, info) {
  return !!m && m.harness === 'hermes' && hermesSessionsOn() && !!(info.isLead || info.isRoot);
}

function tabTitleOf(tab) { return (tab && tab.title) || 'Sub-Agents team'; }

// The tab's field lives in S while that tab is shown, otherwise on the tab object.
function tabSessions(tab) {
  const holder = tab && tab.id !== ACTIVE ? tab : S;
  if (!holder.hermesSess || typeof holder.hermesSess !== 'object') holder.hermesSess = {};
  return holder.hermesSess;
}

function strHash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

async function hermesTeamListing(tab) {
  const nodes = (tab && tab.id !== ACTIVE ? tab.nodes : S.nodes) || [];
  const leader = tab && tab.id !== ACTIVE ? tab.leader : S.leader;
  const cwd = tab && tab.id !== ACTIVE ? tab.cwd : S.cwd;
  return api.teamListing(tabTitleOf(tab), cwd, nodes.map((n) => ({ key: n.key, name: n.name, modelId: n.modelId, parent: n.parent, alsoParents: Array.isArray(n.alsoParents) ? n.alsoParents : [] })), leader);
}

// Builds the prompt for a Hermes leader session. Returns { prompt, session, hash, fresh }.
// parts: { rolePrompt, brief (leader brief or ''), history, attachments, text }
async function hermesSessionPrompt(tab, agent, parts) {
  const sessions = tabSessions(tab);
  const sess = sessions[agent] || null;
  const listing = await hermesTeamListing(tab);
  const hash = strHash(listing + '|' + parts.brief);
  const title = tabTitleOf(tab);
  if (!sess || !sess.id) {
    const prompt = [
      'Sub-Agents team: ' + title,
      'This Hermes session belongs to the team "' + title + '" in the Sub-Agents app. You are its leader, the agent named ' + agent + '. ' +
        'The user may keep chatting with you here or in the Hermes desktop app; it is the same conversation.',
      parts.rolePrompt.trim(),
      'Your team right now:\n' + listing,
      parts.brief || 'Calling sub-agents is turned off in the Sub-Agents app ("Let leader run sub-agents"), so answer by yourself for now.',
      parts.history,
      parts.attachments,
      'User: ' + parts.text
    ].filter(Boolean).join('\n\n');
    return { prompt, session: { id: null }, hash, fresh: true };
  }
  const update = sess.hash !== hash
    ? 'Team update: your team in Sub-Agents changed. It is now:\n' + listing + '\n\n' + (parts.brief || 'Calling sub-agents is turned off right now.')
    : '';
  const prompt = [update, parts.attachments, 'User: ' + parts.text].filter(Boolean).join('\n\n');
  return { prompt, session: { id: sess.id }, hash, fresh: false };
}

// After a successful run: remember the session, and name a new one after the team.
async function hermesAfterRun(tab, agent, r, info) {
  if (!r || !r.hermesSessionId) return null;
  const sessions = tabSessions(tab);
  const prev = sessions[agent];
  const entry = { id: r.hermesSessionId, title: prev && prev.id === r.hermesSessionId ? prev.title : null, hash: info.hash };
  sessions[agent] = entry;
  let note = null;
  if (!entry.title) {
    const want = tabTitleOf(tab);
    const rn = await api.hermesRename(entry.id, want, tab && tab.id !== ACTIVE ? tab.cwd : S.cwd);
    if (rn && rn.ok) { entry.title = rn.title; note = 'Hermes session "' + rn.title + '" is ready. You can also open it in the Hermes desktop app.'; }
    else note = 'Started a Hermes session, but could not name it "' + want + '": ' + ((rn && rn.error) || 'unknown error') + '.';
  }
  save();
  return note;
}

function hermesForget(tab, agent) { delete tabSessions(tab)[agent]; save(); }

// Team renamed (tab rename or saved under a new name): rename its Hermes sessions too. Best effort.
async function hermesRetitle(tab) {
  if (!tab) return;
  const sessions = tabSessions(tab);
  const want = tabTitleOf(tab);
  const base = (t) => String(t || '').replace(/ \(\d+\)$/, '');
  for (const s of Object.values(sessions)) {
    if (!s || !s.id || base(s.title) === want) continue;
    const r = await api.hermesRename(s.id, want, tab.id !== ACTIVE ? tab.cwd : S.cwd);
    if (r && r.ok) s.title = r.title;
  }
  save();
  renderNodes();
}

// Agent renamed on the canvas: carry its Hermes session along.
function hermesRenameAgent(from, to) {
  const s = tabSessions(currentTab());
  if (s[from]) { s[to] = s[from]; delete s[from]; save(); }
}

// Extra lines on a Hermes leader's card.
function hermesCardHtml(n, m, info, esc) {
  if (!usesHermesSession(m, info)) return '';
  const s = tabSessions(currentTab())[n.name];
  const label = s && s.title ? 'Hermes session: ' + s.title : 'Hermes session: starts with your first message';
  return '<div class="hsess"><span class="meta">' + esc(label) + '</span>' +
    (s && s.title ? '<button type="button" class="btn xs" data-act="hcopy" title="Copy the session name">Copy</button>' : '') +
    (HERMES_APP.available ? '<button type="button" class="btn xs" data-act="hopen" title="Open the Hermes desktop app">Open in Hermes</button>' : '') +
    '</div>';
}

async function hermesCardAction(act, n, btn) {
  if (act === 'hopen') {
    const r = await api.hermesOpenApp();
    if (!r.ok) notice(r.error, 'bad');
    else {
      const s = tabSessions(currentTab())[n.name];
      if (s && s.title) notice('Opened ' + (HERMES_APP.name || 'Hermes') + '. Look for the session "' + s.title + '" in its list.', 'ok');
    }
    return true;
  }
  if (act === 'hcopy') {
    const s = tabSessions(currentTab())[n.name];
    if (s && s.title) { try { await navigator.clipboard.writeText(s.title); btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy'; }, 1200); } catch (e) { /* no clipboard */ } }
    return true;
  }
  return false;
}

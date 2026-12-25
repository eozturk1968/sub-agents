# Sub-Agents

A desktop app for building teams of AI models. Drag models onto a canvas: the first one becomes the group leader, and the others become its sub-agents. Sub-agents can have their own sub-agents too, so a team can be several levels deep.


![Drawing on the canvas: a group box, a sticky note, arrows, a diamond and a hand-drawn circle around a team](docs/drawing-tools-2x.png)

Each model runs in its own company's tool:

| Models | Runs in | Sign-in |
|---|---|---|
| Claude | Claude Code (`claude`) | Your Claude Code login, or an API key |
| OpenAI | Codex (`codex`) | Sign in with ChatGPT, or an API key |
| Gemini | Antigravity CLI (`agy`) | Your Google sign-in in Antigravity CLI |
| Any model Hermes supports | Hermes Agent (`hermes`) | Whatever you set up with `hermes setup` (Nous Portal, OpenRouter, OpenAI, ...) |

## Setup (macOS)

1. Install Node.js (LTS) from nodejs.org.
2. Install the tools for the models you want. Use `sudo` if you get a permission error.

```
npm install -g @anthropic-ai/claude-code
```
```
npm install -g @openai/codex
```
```
curl -fsSL https://antigravity.google/cli/install.sh | bash
```

Then run `agy` once and sign in with your Google account. (Google stopped Google sign-in for personal accounts in Gemini CLI in June 2026; Antigravity CLI replaces it. Gemini CLI still works with a paid API key: use `"harness": "gemini"` in `models.json`.)

3. In this folder:

```
npm install
```
```
npm start
```

## Make the Mac app

This builds `Sub-Agents.dmg` so you can open the app from Applications with a double-click, with no terminal. In this folder:

```
npm install
```
```
npm run dist:mac
```

Then open the `dist` folder, double-click the `.dmg` file (`arm64` for Apple Silicon Macs, the other one for Intel Macs) and drag **Sub-Agents** into **Applications**.

The app isn't signed by Apple, so the first time macOS will block it. To open it anyway, either:

- right-click **Sub-Agents** in Applications, choose **Open**, then **Open** again, or
- try to open it once, then go to **System Settings > Privacy & Security** and click **Open Anyway**.

If macOS says **"Sub-Agents" is damaged and can't be opened**, the app isn't really damaged: macOS says this about downloaded apps that aren't signed by Apple. Open Terminal and run:

```
xattr -cr /Applications/Sub-Agents.app
```

Then open the app again.

To give the app to other people without that warning, it has to be signed with an Apple Developer ID and notarized by Apple (needs a paid Apple Developer account).

The app finds `claude`, `codex` and `agy` through your shell's `PATH`, so tools installed with Homebrew or npm work when it's opened from Finder too. The sub-agent command is written to `~/.sub-agents/bin/subagent` each time the app starts.

## Windows

Sub-Agents also runs on Windows 10 (1809 or newer) and Windows 11. Build the installer on the Windows PC itself.

**1. Install what the build needs (once):**

- **Node.js LTS** from nodejs.org.
- **Git for Windows** from git-scm.com. Claude Code uses its Git Bash for shell commands. Without it, Claude Code falls back to PowerShell, which also works.

**2. Install the AI tools you want (once), in PowerShell:**

- Claude Code: `irm https://claude.ai/install.ps1 | iex` (or `winget install Anthropic.ClaudeCode`), then run `claude` once to log in.
- Codex: `npm install -g @openai/codex`, then run `codex` once and choose **Sign in with ChatGPT**.
- Antigravity CLI (`agy`): in PowerShell run `irm https://antigravity.google/cli/install.ps1 | iex`, open a new PowerShell, then run `agy` once to sign in.

Open a new PowerShell window after installing, so the new commands are found.

**3. Build and install Sub-Agents.** In PowerShell, one line at a time:

```
git clone https://github.com/eozturk1968/sub-agents.git
```
```
cd sub-agents
```
```
npm install
```
```
npm run dist:win
```

The installer is `dist\Sub-Agents Setup 0.1.0.exe`. Double-click it. It installs for your user only and doesn't need admin rights.

The app isn't signed, so Windows SmartScreen may say **Windows protected your PC**. Click **More info**, then **Run anyway**. Removing that warning needs a paid code-signing certificate.

To update later: `git pull`, then `npm install`, then `npm run dist:win`, then run the new installer.

**How it differs on Windows:** the sub-agent launcher is written to `%USERPROFILE%\.sub-agents\bin` (`subagent.cmd` for PowerShell/CMD, `subagent` for Git Bash), and that folder is added to the PATH of every tool the app starts, so leaders just run `subagent AGENT_NAME "TASK"`. The app also reads your current PATH from the registry, so tools installed after you logged in are found. Shortcuts use Ctrl instead of Cmd.

## Using it

- **Add a model:** drag it from the list onto the canvas, or click it. The first time, it asks how to sign in. You can add the same model as many times as you want; each copy is its own agent.
- **Agent names:** every box has its own name (shown in bold). Double-click it to rename it, for example `opus-reviewer` and `opus-writer`. Names use letters, numbers, `-`, `_` and `.`; a name that's already taken gets `-2` added. Each agent has its own chat, role file, memory and status; sign-in is shared by all agents of the same model.
- **Moving around (like LTspice):** the canvas has no edges. Drag empty space (or use the middle mouse button) to move around; on a trackpad, two-finger scroll moves and pinch zooms. Cmd+scroll zooms with a mouse. Turn on **Scroll zooms** to make plain scrolling zoom instead. The zoom box in the bottom-left corner has **−**, the zoom % (click for 100%), **+** and **Fit**. Keys: Cmd + / Cmd − to zoom, Cmd 0 for 100%, Space to fit all agents, arrow keys to move (Shift for bigger steps). Saved teams remember the view.
- **Chat:** the chat button on a box opens the chat panel, which floats on top of the canvas (the canvas keeps its full size). Drag it by the dotted grip, resize it from its bottom-left corner, minimize it to a small pill in the bottom-right, or close it; its place and size are remembered. The round avatars at the top switch between the agents of this team: a teal dot means working, blue means a new message. Replies are formatted (headings, lists, tables, code blocks with a **Copy** button, links). Links open in your normal web browser. **Enter** sends, **Shift+Enter** adds a new line, and **Stop** ends a running task. Each reply shows how long it took.
- **Teams:** **Save team** saves the canvas as a file you name (it suggests `your-project/.sub-agents/teams/`). It keeps which models are on the canvas, who reports to whom, where the boxes are, the "Let leader run sub-agents" setting, and each agent's role file. It never stores API keys or sign-ins. **Open team** loads one again; teams in the project folder are also listed in the Files tab. Opening a team never overwrites role files the project already has.
- **Team tabs:** like LTspice, every team opens in its own tab above the canvas. **New team** (or **+**) opens a blank tab; **Open team** opens a team file in a new tab; **Save team** saves the tab you're on and names the tab after the file. Double-click a tab to rename it. Each tab has its own agents, chats, project folder and zoom. Agents in other tabs keep working, and their tab shows a pulsing dot while they do and a blue dot for new messages. A pink dot means unsaved changes: closing that tab asks Save / Don't save / Cancel. Closing a tab never deletes role files. Agent names are unique across all tabs, so a name that's already taken gets a number (`Opus-2`).
- **Files:** the **Files** tab in the sidebar shows your project folder. Click a file to open it: text and code open in an editor (**Save** or Cmd+S; change the path to save a copy under a new name), images show as pictures, and anything else can be opened in its Mac app. **+** makes a new file or folder. Everything stays inside the project folder.
- **Drafts:** notes and prompts you're working on, kept in `your-project/.sub-agents/drafts/`. **Send to chat** puts a draft into an agent's message box (for other files it adds a note pointing the agent to the file; images get attached). Every reply has a **Save as draft** link.
- **Files:** attach any kind of file (PDFs, Word and Excel files, code, images, zips, …) with the paperclip, by pasting, or by dropping files onto the chat panel. You can attach several at once. Each file is copied into `your-project/.sub-agents/uploads/YYYY-MM-DD/` (or `~/.sub-agents/uploads/` with no project folder), and the agent is told the paths, so every tool can open them. Images show a thumbnail; click any file to open it in its app. Codex also gets images with `--image`. Files over 100 MB get a warning, since some agents can't read very large files. If an attached file is later deleted, the chat shows it as missing.
- **Role and memory:** the document button on a box (or in its chat window) opens that agent's role file. See below.
- **Build a team:** each box has a **Reports to** menu. You can also drop a model from the list onto a box to make it that box's sub-agent. **Make leader** changes the top of the team.
- **Shared helpers:** under **Reports to**, **Also reports to** lets an agent work for more than one boss. Click **+ add** and pick another agent (the menu only lists bosses that don't create a loop); click **×** on a chip to remove it. Both bosses can call the helper, and it shows in both bosses' "Can call these sub-agents" lists. Extra links are drawn as dashed pink wires and are saved in team files. If two bosses call the same helper at once, the second call waits until the first is done (it says "queued").
- **Wires:** each boss has one line down to a short bar under its card, then a rounded branch with an arrow into each sub-agent. A sub-agent placed above or beside its boss gets a line that goes around to its side. Wires follow the boxes while you drag them.
- **Folder:** sets the project folder the agents work in. The default is your home folder.

### How sub-agents are called

When you message a model that has sub-agents, it's told it can run:

```
subagent AGENT_NAME "TASK"
```

(on a Mac the full path `~/.sub-agents/bin/subagent` is used)

That script asks the running app to run the sub-agent's own CLI. Because the app does the run, every call is visible:

- the sub-agent's box shows **working…**, then **Last task from … finished** (or **failed**)
- the sub-agent's chat shows the exact task it got and its answer

If a model claims a sub-agent answered but nothing shows up on that sub-agent's box, the call didn't really happen.

### Role files and memory

Each agent has a Markdown role file in the project folder you pick with **Folder**:

```
your-project/.sub-agents/roles/AGENT_NAME.md
```

It has `# Role`, `# Rules` and `# Memory` sections. The app puts the file at the top of every task the agent gets, whether from you or from the agent it reports to. When the agent ends a reply with lines like `REMEMBER: the user prefers TypeScript`, the app adds them under `# Memory`, so the agent sees them next time. You can edit or delete anything in the file, in the app or in any text editor.

**Removing an agent** (the × on its box, or **Clear canvas**) wipes it completely: its chat, memory and role file are gone from the app, so adding an agent with the same name starts blank. Nothing is lost, though. First the app moves its role file and saves its chat to:

```
your-project/.sub-agents/removed/AGENT_NAME-YYYY-MM-DD-HHMM.md
your-project/.sub-agents/removed/AGENT_NAME-YYYY-MM-DD-HHMM-chat.md
```

You can open them in the Files tab and copy anything back into a new agent's role. With no project folder picked, they go to `~/.sub-agents/removed` instead. Opening a team doesn't count as removing: role files stay.

### Permissions

- A **Claude** model that leads a team is only allowed to run the sub-agent command (on Windows: through Git Bash or PowerShell). Nothing else is auto-approved. To allow more (for example `Bash(python3:*)`, `Read`, `WebSearch`), click the gear button and add them under **Extra permissions for Claude leaders**, one per line.
- A **Codex, Antigravity or Gemini** model that leads a team needs **Let leader run sub-agents** turned on. That runs Codex with `--sandbox danger-full-access`, Antigravity with `--dangerously-skip-permissions` and Gemini CLI with `--yolo`, so **they can run any command without asking**. Only turn it on with a project folder you're OK with them changing.

### Hermes Agent

[Hermes Agent](https://hermesagent.com/docs) from Nous Research can be a leader or a sub-agent, like the other tools.

1. Install it. macOS/Linux: `curl -fsSL https://hermesagent.com/install.sh | bash`. Windows (PowerShell): `iex (irm https://hermesagent.com/install.ps1)`.
2. Open a new terminal and run `hermes setup` (or `hermes setup --portal` for a Nous Portal login) to pick a provider and model.
3. In the app, drag **nous/hermes-agent** onto the canvas and click **Use my Hermes setup**. The app checks it by running a tiny `hermes -z` prompt.

The app runs Hermes with `hermes -z "PROMPT"` (its scripted one-shot) in the project folder. Each Hermes card has a **Model** box: leave it as `default` to use your Hermes default, or type any model your setup can use (for example `anthropic/claude-sonnet-4.6`). The app passes it as `HERMES_INFERENCE_MODEL`.

**Approvals:** in a background run nobody can answer Hermes's approval questions, so Hermes blocks commands it thinks are dangerous and tries another way. Running the sub-agent command is normally fine. To let Hermes agents run anything without asking, turn on **Hermes: skip command approvals (--yolo)** in Settings (it sets `HERMES_YOLO_MODE=1`). Careful: that includes deleting files. Hermes's own hardline blocklist still applies.

#### Hermes leaders keep a named session

When a Hermes agent leads a team (it's the tab's leader, or it has sub-agents), the app keeps **one Hermes session per team**, named after the tab or team file, for example **Spring27ECE**:

- The first message starts it with `hermes chat -q … --oneshot --source cli --format stream-json` and names it with `hermes sessions rename`. It includes the team: who's on it, their models, who reports to whom, their roles, and how to call them.
- Later messages continue the same session with `--resume`. If the team changes, Hermes gets a short "Team update" first.
- The session shows up in the **Hermes desktop app**'s session list (the `cli` source isn't hidden like one-shot runs), so you can open it there and keep chatting with your team.
- Renaming the tab, or saving the team under a new name, renames the Hermes session. Hermes titles must be unique, so a second team with the same name gets "Name (2)".
- If you delete the session in Hermes, the next message starts a new one and says so in the chat.
- The leader card shows the session name with a **Copy** button, and **Open in Hermes** if the Hermes desktop app is in your Applications folder (Mac).
- Hermes agents that are only sub-agents keep using `hermes -z`.
- Turn it off in Settings: **Hermes leaders keep a named session in the Hermes app**.

#### Talk to your team from the Hermes desktop app

You can also chat in Hermes's own app and let it hand work to your Sub-Agents team. Keep the Sub-Agents app open, then install the included Hermes skill (one command at a time):

```
mkdir -p ~/.hermes/skills/productivity/sub-agents-team
```
```
cp skills/hermes/sub-agents-team/SKILL.md ~/.hermes/skills/productivity/sub-agents-team/
```

Run the second command from the `sub-agents` folder. Then tell Hermes things like "ask my team who's available" or "ask claude-sonnet-5.5 to review main.py". It uses `subagent --list` to see your agents and `subagent AGENT_NAME "TASK"` to send them work. Any program can use those two commands while the app is open.

### Drawing on the canvas

The toolbar on the left edge of the canvas lets you draw notes around your team, like in a diagram app. Drawings are just for you: agents never see them.

- **Tools:** Select (V), Rectangle (R), Rounded box, Ellipse (O), Diamond (D), Line (L), Arrow (A), Text (T), Sticky note (N) and Pen (P). Drag on the canvas to draw; a single click makes a default size. Hold Shift for squares and circles, or to snap lines to 45°. After a shape you're back on Select; the pen stays on until you press Escape.
- **Text:** with Text, click where it should go and type. Double-click a text, a sticky note or inside a shape to edit its text (double-click empty space to start a new text). Escape or a click elsewhere finishes.
- **Select:** click a drawing to select it, Shift-click to add more, or Shift+drag on empty space to select everything in a box. Drag to move, drag the handles to resize, Delete or Backspace to remove. Plain drag on empty space still moves the canvas.
- **Style:** pick a color, line width and dashed lines in the toolbar. New drawings use the last style, and the small bar above a selection changes its color (sticky notes have their own 5 colors) or deletes it.
- **Undo:** Cmd+Z, and Shift+Cmd+Z (or Ctrl+Y on Windows) to redo, or the arrow buttons. Each tab keeps its last 100 steps while the app is open.
- Drawings sit behind the agent cards, pan and zoom with the canvas, and stay sharp at any zoom. Each tab has its own drawings; they're saved automatically and included in team files (older team files without drawings still open). **Clear canvas** removes agents only; to remove every drawing, use **⋯ → Clear drawings** at the bottom of the toolbar.

### Terminal

Click **Terminal** in the toolbar to open a terminal under the canvas. It's your normal shell (zsh or bash on a Mac, PowerShell on Windows), started in the current tab's project folder, so you can run `claude`, `codex`, `agy` or `subagent NAME "TASK"` without leaving the app. Press **+** for more tabs, drag the top edge to make it taller, and close a tab to end its shell. The panel's size is remembered, but shells don't survive a restart.

Each agent card also has a terminal button. It opens a read-only **live view** of that agent: the task it got, everything its tool prints while the app runs it, the sub-agents it calls, and whether it finished. Open it any time during a run and it replays what's been printed so far. It only shows what the app is already running; it doesn't start anything. The live view keeps about the last 2,000 lines per agent and isn't saved.

## Models

Click the gear button, then **Edit model list**. Save the file, then click **Reload**. (In the Mac app this edits a copy in the app's user data folder; when running with `npm start` it edits `models.json` in this folder.) Each entry has:

- `id`: the name shown in the app
- `harness`: `claude`, `codex`, `antigravity`, `hermes` or `gemini`
- `model`: the model name that tool expects

To see which names a tool accepts, run it and use its model command (for example, `/model` in Codex). For Antigravity, run `agy models` to list model names. An empty `model` uses Antigravity's default.

## Where things are saved

In the app's user data folder (`~/Library/Application Support/sub-agents` on macOS):

- `state.json`: the canvas, the team layout and which models are connected
- `keys.bin`: API keys, encrypted with the system keychain when available

Chat history is saved automatically and comes back after you restart the app (the last 500 messages per agent). It's stored in `chats.json` in the app's data folder: `~/Library/Application Support/sub-agents` on a Mac, `%APPDATA%\sub-agents` on Windows. Removing an agent, Clear canvas or closing a tab clears that agent's saved chat; a removed agent's chat is first copied to `.sub-agents/removed`. Role files and memory are saved in the project folder.

## Notes

- Using your own Claude Code or Antigravity login is meant for your own use on your own computer. To use it, run `claude` or `agy` once in a terminal and sign in.
- Using your own Claude Code login is meant for your own use on your own computer. Anthropic doesn't allow apps to offer Claude sign-in to other people, so if you share this app, Claude models should use API keys.

## License

Copyright (c) 2026 Erdinc Ozturk. All rights reserved. See [LICENSE](LICENSE).

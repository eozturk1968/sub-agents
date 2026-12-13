---
name: sub-agents-team
description: Hand tasks to the user's AI team in the Sub-Agents desktop app (Claude, Codex, Gemini and other agents on a canvas). Use when the user says "ask my team", "ask my agents", "use Sub-Agents", or names one of their agents.
version: 1.0.0
author: Erdinc Ozturk
metadata:
  hermes:
    tags: [Agents, Delegation, Sub-Agents]
---

# Sub-Agents team

The user runs a desktop app called **Sub-Agents**. It holds a team of AI agents (Claude Code, Codex, Antigravity and Hermes models) arranged on a canvas. Each agent has a name, its own role and memory, and works in the user's project folder. You can send any agent a task with one terminal command and get its answer back.

The Sub-Agents app must be open for this to work.

## 1. See who is on the team

```bash
~/.sub-agents/bin/subagent --list
```

This prints one agent name per line, for every tab open in the app.

If it prints a usage message instead (an older app version), run this; the error message ends with the list of agents:

```bash
~/.sub-agents/bin/subagent __list__ "list"
```

## 2. Give an agent a task

```bash
~/.sub-agents/bin/subagent AGENT_NAME "TASK"
```

- Use the exact agent name from the list.
- Put the whole task in double quotes. Escape any double quotes inside it.
- The command waits until the agent is done, then prints its answer. The last line is `[sub-agent finished]` on success or `[sub-agent failed: ...]` on failure (exit code 0 or 1).
- Agents can take minutes on big tasks. Allow a long timeout (10 minutes or more), or run it in the background and check back.

## How to work with the team

- **Pick by name and model.** Names show the model, for example `claude-opus-5.5-2`, `gpt-6.2-sol`, `gemini-3.8-flash-high`. Use Claude or Codex agents for code and writing, Gemini agents for research and quick summaries, unless the user says otherwise.
- **Write complete tasks.** Each agent starts fresh for every task and sees only what you send, plus its own role and memory. Include the goal, the files to look at, and the format you want back.
- **Split big jobs.** Send separate, clear tasks to different agents, then combine their answers for the user.
- **Group leaders delegate further.** An agent that leads its own sub-agents may hand parts of your task to them. That's expected.
- **Report back.** Tell the user which agents you used and summarize what each returned. Show the final result, not every intermediate step.

## If something goes wrong

- `The Sub-Agents app is not running` → ask the user to open the Sub-Agents app.
- `No agent named X on the canvas` → run `--list` again and use a name from it.
- `[sub-agent failed: ...]` → tell the user the reason. If it says the agent isn't signed in, the user needs to sign that model in inside Sub-Agents.

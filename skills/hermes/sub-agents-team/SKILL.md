---
name: sub-agents-team
description: Hand tasks to the user's AI team in the Sub-Agents desktop app (Claude, Codex, Gemini and other agents on a canvas). Use when the user says "ask my team", "ask my agents", "use Sub-Agents", or names one of their agents.
version: 1.1.0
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

This prints every team (one per tab open in the app) with its agents. For each agent you get its name, model and tool, who it reports to (`[leader]` for the team leader), whether it's signed in, and the start of its role:

```
Team "Spring27ECE": 3 agents, leader claude-opus-5.5, folder /Users/me/school
  - claude-opus-5.5  (anthropic/claude-opus-5.5, claude)  [leader]
  - gpt-6.2-sol  (openai/gpt-6.2-sol, codex)  reports to claude-opus-5.5
      role: You are the ECE 315 tutor...
```

Add `--json` for the same data as JSON. Team names in the app don't have to match exactly what the user says ("spring 27 ece" means the team "Spring27ECE").

If `--list` prints only bare names with no teams, the user's app is an older version: the list is still right, it just doesn't show teams.

## 2. Give an agent a task

```bash
~/.sub-agents/bin/subagent AGENT_NAME "TASK"
```

- Use the exact agent name from the list.
- Put the whole task in double quotes. Escape any double quotes inside it.
- The command waits until the agent is done, then prints its answer. The last line is `[sub-agent finished]` on success or `[sub-agent failed: ...]` on failure (exit code 0 or 1).
- Agents can take minutes on big tasks. Allow a long timeout (10 minutes or more), or run it in the background and check back.

## How to work with the team

- **Asking a whole team:** when the user says "ask my Spring27ECE team…", send the task to that team's **leader**. The leader splits the work among its own sub-agents and returns one answer.
- **Pick by name, model and role.** Names show the model, for example `claude-opus-5.5-2`, `gpt-6.2-sol`, `gemini-3.8-flash-high`. Use Claude or Codex agents for code and writing, Gemini agents for research and quick summaries, unless the user says otherwise.
- **Write complete tasks.** Each agent starts fresh for every task and sees only what you send, plus its own role and memory. Include the goal, the files to look at, and the format you want back.
- **Split big jobs.** Send separate, clear tasks to different agents, then combine their answers for the user.
- **Group leaders delegate further.** An agent that leads its own sub-agents may hand parts of your task to them. That's expected.
- **Report back.** Tell the user which agents you used and summarize what each returned. Show the final result, not every intermediate step.

## If something goes wrong

- `The Sub-Agents app is not running` → ask the user to open the Sub-Agents app.
- `No agent named X on the canvas` → run `--list` again and use a name from it.
- `[sub-agent failed: ...]` → tell the user the reason. If it says the agent isn't signed in, the user needs to sign that model in inside Sub-Agents.

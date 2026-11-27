# Local model workflow

This repository uses LM Studio as a small-task assistant. The main coding agent
chooses a bounded task, sends only relevant context, reviews the proposal, and
applies/verifies useful changes. This does not replace the main chat model.
The routing preference lives in `AGENTS.md` and applies to this repository.

## Start and check

Run from the repository root in PowerShell. Node.js and LM Studio's `lms` CLI
are already installed on this machine. No npm packages or API subscription are
needed for the helper.

```powershell
lms server start --bind 127.0.0.1 --port 1234
lms load 'qwen/qwen3.5-9b' --identifier 'qwen3.5-9b' --context-length 8192 --parallel 1 --ttl 3600 --yes
node scripts/local-model.mjs --check
```

Skip the load command if `lms ps` already shows `qwen3.5-9b`. The model unloads
after one hour idle; load it again when needed. Starting the server is a local
session action, not an automatic Windows startup change. Keep it bound to
localhost. If CLI preference writes are blocked, use LM Studio's Developer
screen to start the server and load the model with the same identifier.

The helper uses LM Studio's native `/api/v1/chat` API with `reasoning: "off"`.
Configure the endpoint/model and budgets in `.codex/local-model.json`. For an
authenticated server, set `LM_STUDIO_API_KEY` in the calling environment.
`--check` verifies API/model discovery; an inference call verifies generation.

## Delegate one task

```powershell
node scripts/local-model.mjs --task 'Suggest three edge cases for an HTML filename validator. Return three bullets.'

New-Item -ItemType Directory -Force .cache | Out-Null
@{
  task = 'Suggest a focused fix for the supplied function. Return only a replacement snippet and one sentence explaining it.'
  context = 'Paste the exact Graft source excerpt and relevant error here.'
} | ConvertTo-Json | Set-Content -Encoding utf8 .cache/local-task.json
node scripts/local-model.mjs --input .cache/local-task.json
```

The helper returns JSON containing `answer`, `model`, `usage`, and `elapsedMs`.
It has no shell, file editing, repository browsing, or tool execution capability.
It reads only its configuration and the supplied task file/stdin. Patch proposals
are text for the main agent to review. It rejects nonlocal endpoints, oversized
prompts, empty answers, and incomplete generations. There is no cloud fallback.

Use short Graft excerpts rather than whole files. Default limits are 14,000
input characters, 1,536 output tokens, and a two-minute request timeout. Character
limits are only an approximate token budget; narrow the context if LM Studio
reports a context overflow. Reasoning is disabled in the API request to keep
simple tasks short. If your LM Studio runtime ignores that setting, disable
Thinking in the model settings. Do not rely on `/no_think` for Qwen3.5.

Good tasks include concise log summaries, doc drafts, focused edge cases,
boilerplate, and small patch proposals with clear requirements. Keep complicated
debugging, architecture, security decisions, review, and builds with the main
agent. Allow at most one correction attempt before doing the task directly.
Local token counts measure local work, not net cloud tokens saved; task setup
and review still use cloud context.

## Model choice for this laptop

Detected hardware: NVIDIA RTX 4070 Laptop GPU (8 GB VRAM), about 32 GB system
RAM. Start with the installed official Qwen3.5 9B model. A Q4_K_M quantization
is a practical candidate when more VRAM headroom is needed; compare its results
against the installed quantization on representative tasks. An 8K context and
one request at a time are conservative starting settings, not a fit guarantee.

For a coding-focused alternative, benchmark Qwen3-Coder-30B-A3B-Instruct at
4-bit. It has 30B total parameters and 3B active parameters: the full weights
still need memory, so expect CPU/RAM offload on an 8 GB GPU and potentially much
slower responses. It is a candidate for quality comparison, not a guaranteed
upgrade. Qwen3.5 27B has the same memory tradeoff and is less attractive for a
fast small-task helper on this machine. No extra models are downloaded here.

Sources: [LM Studio native Chat API](https://lmstudio.ai/docs/developer/rest/chat),
[Qwen3.5 9B](https://huggingface.co/Qwen/Qwen3.5-9B),
[Qwen3-Coder 30B A3B](https://huggingface.co/Qwen/Qwen3-Coder-30B-A3B-Instruct),
[Qwen3.5 27B](https://huggingface.co/Qwen/Qwen3.5-27B).

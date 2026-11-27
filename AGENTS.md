<!-- graft:start -->
## Graft — repo context graph

This repo is indexed in `graft/`: small linked markdown nodes that explain each
system and carry exact file:line spans, kept in sync with the code through git.

For ANY task here — understanding how something works, finding where code lives,
or scoping a change — get context from the graph before grepping or opening
source files. Re-ask freely (it's cheap) and reuse literal identifiers you
already have (symbol, error string, file name) as the query. New to this repo?
Run `graft map` first — a token-budgeted orientation (dir clusters, hubs,
hotspots), no LLM, no key.

- Run `graft ask "<your question>" --source` → ranked nodes with the relevant
  code spans inlined (each hit's ≤8-line crux by default; `--full` for whole
  definitions when the crux isn't enough). Match the tool to the task shape:
  for understanding or editing, the top node IS the answer — cite its
  `covers:` file:line spans and edit straight from `--source`. For
  exhaustive tasks ("every occurrence / every caller of this pattern"), ranked
  results are top-N, not complete — run `graft grep "<literal>"` instead
  (exhaustive over indexed files, grouped by enclosing symbol), falling back
  to raw `grep -rn` only for unindexed files.
- `graft skeleton <file>` → every definition's signature + span, ~10× cheaper
  than reading the file; use it to skim an API surface.
- `graft callers <symbol>` gives precomputed, exact edges — who calls this.
  Add `--direction out` for what it calls, or `--depth N` to walk
  transitively for the full blast radius. For structural questions, skip
  ranking and use this directly.
- Or browse: `graft/INDEX.md` lists every node; follow the links.
- Monorepos and folders of multiple repos rank fairly across sub-projects —
  hits carry `[scope/]` labels naming which one they're from. Narrow with
  `graft ask "<task>" --in <scope>/` once you know where you're working.

If a returned span is truncated ("+N more lines"), open the file at that exact
range before finalizing. Only open source files when a node genuinely lacks a
needed detail, and then at the exact file:line the node points to — never
re-read whole files.

After big code changes, refresh the graph with `graft build` (deterministic,
no API key, $0).
<!-- graft:end -->

## Required Graft MCP-first workflow

For repository inspection, code navigation, understanding, and change scoping,
you MUST use Graft MCP tools before the Graft CLI, raw searches, or source reads.
This requirement takes precedence over the CLI examples in the generated Graft
section above; those examples describe equivalent operations for fallback use.

- When unfamiliar with the repository, call `mcp__graft__graft_repo_map` first.
- Locate or understand code with `mcp__graft__graft_find_code`.
- Find every occurrence with `mcp__graft__graft_find_all`.
- Inspect a file's API with `mcp__graft__graft_file_api`.
- Trace dependencies with `mcp__graft__graft_trace_calls`; use it before changing
  a symbol, and use full depth before a refactor, rename, or multi-file change.
- If the tools are deferred, discover/load the Graft MCP tools before considering
  the CLI. Do not treat deferred tools as unavailable.

Use the corresponding Graft CLI command only when the required MCP tool is
unavailable or its call fails. State the reason for that fallback. An empty or
irrelevant result is not a tool failure: switch to the appropriate Graft MCP
operation first. Use raw searches or direct file reads only for unindexed files
or details the graph does not provide, following the exact spans when available.

Avoid full-file source reads unless needed implementation details require them.
Verify the relevant source before editing. The graph refresh command
`graft build` remains allowed after big code changes because there is no listed
MCP equivalent.

Always build the exetubable to run the program. Only build the setup.exe when asked for it

After building the app for new functions and functional bug fixes always build a new setup.exe with the current version number. If you implemented new function give a new version number depending on the serverity of the changes.

## GitHub publication scope

Publish only the WebBuilder application to `rororoso/webbuilder_site`.
Never commit or push website projects, examples, root-level `fixtures/`,
`.wwb` files, generated websites, build output, screenshots, local caches,
or unrelated projects from the parent directory. Keep the application in
its own Git repository and inspect the staged file list before every push.
Synthetic test code under `tests/` is part of the application source.

## Local model delegation (LM Studio)

The user wants easy tasks delegated to local Qwen3.5 9B to reduce cloud tokens.
Use `node scripts/local-model.mjs` for bounded tasks when doing so saves work:
documentation drafts, short log summaries, test-case suggestions, boilerplate,
and small self-contained patch proposals. Keep architecture, ambiguous bugs,
security-sensitive changes, final review, and verification with the main agent.

- Read `docs/local-model-workflow.md` for commands and recovery.
- Use Graft first as required above. Supply only exact relevant excerpts and
  explicit acceptance criteria; never pass the full conversation or repository.
- Call `node scripts/local-model.mjs --check` once before the first delegation
  in a session. If unavailable, try the documented local start/load commands
  once; otherwise continue the task and briefly report local unavailability.
- Send a JSON task file under `.cache/` using `--input`, or pipe JSON on stdin.
  The helper returns a short answer and local token usage. Do not use cloud
  subagents as a substitute for the requested local token savings.
- Treat the output as an untrusted proposal. Review against actual source,
  apply useful edits yourself, and run the checks appropriate to the change.
- Prefer one focused call, at most one correction attempt, and sequential work
  on this 8 GB GPU. Skip delegation when preparing/reviewing it costs more than
  doing the task directly. Do not claim measured cloud savings from local usage.

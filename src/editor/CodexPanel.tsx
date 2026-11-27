import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { AgentEvent, AgentStatus, AgentProvider } from "../shared/agent";
import type { Project } from "../shared/model";
import { find, pageList, walk } from "../shared/model";
import { useEditor } from "./store";

type Entry = {
  id: string;
  kind: "user" | "assistant" | "activity" | "error";
  text: string;
  label?: string;
  done?: boolean;
};
type Interaction = Extract<AgentEvent, { type: "approval" | "question" }>;
function changeSummary(before: Project, after: Project): string[] {
  const changes: string[] = [];
  const previous = new Map(pageList(before).map((page) => [page.path, page]));
  for (const page of pageList(after)) {
    const old = previous.get(page.path);
    previous.delete(page.path);
    if (!old) {
      changes.push("+ Seite: " + page.path);
      continue;
    }
    if (page.title !== old.title)
      changes.push(`${page.path} · Titel: ${old.title} → ${page.title}`);
    if (page.language !== old.language)
      changes.push(
        `${page.path} · Sprache: ${old.language} → ${page.language}`,
      );
    if (JSON.stringify(page.source) !== JSON.stringify(old.source))
      changes.push(page.path + " · CSS / Seitenkopf geändert");
    const nodes = new Map<string, Project["root"]>();
    walk(old.root, (node) => nodes.set(node.id, node));
    walk(page.root, (node) => {
      const was = nodes.get(node.id);
      nodes.delete(node.id);
      if (!was) {
        changes.push("+ " + node.name + " · " + page.path);
        return;
      }
      const fields = (
        ["text", "attrs", "styles", "hidden", "tag", "name"] as const
      ).filter(
        (field) => JSON.stringify(was[field]) !== JSON.stringify(node[field]),
      );
      if (
        was.children.map((n) => n.id).join("\n") !==
        node.children.map((n) => n.id).join("\n")
      )
        changes.push(node.name + " · Struktur geändert");
      if (fields.length)
        changes.push(
          node.name +
            " · " +
            fields.join(", ") +
            (fields.includes("text")
              ? `\n− ${was.text.slice(0, 300)}\n+ ${node.text.slice(0, 300)}`
              : ""),
        );
    });
    for (const node of nodes.values())
      changes.push("− " + node.name + " · " + page.path);
  }
  for (const page of previous.keys()) changes.push("− Seite: " + page);
  if (before.navbarBreakpoint !== after.navbarBreakpoint)
    changes.push(
      `Navigation-Breakpoint: ${before.navbarBreakpoint} → ${after.navbarBreakpoint}`,
    );
  return changes;
}
function MessageText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(```[\s\S]*?```)/g).map((part, index) =>
        part.startsWith("```") ? (
          <pre key={index}>
            <code>{part.replace(/^```[^\n]*\n?/, "").replace(/```$/, "")}</code>
          </pre>
        ) : (
          <div className="codex-prose" key={index}>
            {part
              .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
              .map((piece, i) =>
                piece.startsWith("**") ? (
                  <strong key={i}>{piece.slice(2, -2)}</strong>
                ) : piece.startsWith("`") ? (
                  <code key={i}>{piece.slice(1, -1)}</code>
                ) : (
                  <Fragment key={i}>{piece}</Fragment>
                ),
              )}
          </div>
        ),
      )}
    </>
  );
}
export function CodexPanel({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const [provider, setProvider] = useState<AgentProvider>("codex");
  const [opened, setOpened] = useState<AgentProvider[]>(["codex"]);
  function chooseProvider(value: AgentProvider) {
    setOpened((old) => (old.includes(value) ? old : [...old, value]));
    setProvider(value);
  }
  return (
    <>
      {opened.map((value) => (
        <AgentSession
          key={value}
          provider={value}
          visible={visible && provider === value}
          onClose={onClose}
          onProvider={chooseProvider}
        />
      ))}
    </>
  );
}
function AgentSession({
  visible,
  onClose,
  provider,
  onProvider,
}: {
  visible: boolean;
  onClose: () => void;
  provider: AgentProvider;
  onProvider: (provider: AgentProvider) => void;
}) {
  const api = window.desktop[provider];
  const name = provider === "codex" ? "Codex" : "Gemini";
  const accountName = provider === "codex" ? "ChatGPT" : "Google";
  const selected = useEditor((s) => s.selected),
    title = useEditor((s) => s.project.title);
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const authenticated =
    provider === "codex" ? status?.authType === "chatgpt" : !!status?.authType;
  const [connecting, setConnecting] = useState(false),
    [running, setRunning] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]),
    [prompt, setPrompt] = useState("");
  const [model, setModel] = useState(""),
    [effort, setEffort] = useState("");
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [proposal, setProposal] = useState<Project | null>(null);
  const [width, setWidth] = useState(390);
  const baseline = useRef({ revision: -1, page: "" });
  const baselineProject = useRef<Project | null>(null);
  const log = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null);
  const serial = useRef(0);
  const error = useCallback((value: unknown) => {
    setEntries((old) => [
      ...old,
      {
        id: "error-" + ++serial.current,
        kind: "error",
        text:
          value instanceof Error
            ? value.message.replace(
                /^Error invoking remote method '[^']+': Error: /,
                "",
              )
            : String(value),
      },
    ]);
  }, []);
  const connect = useCallback(async () => {
    setConnecting(true);
    try {
      setStatus(await api.connect());
    } catch (value) {
      setStatus(null);
      error(value);
    } finally {
      setConnecting(false);
    }
  }, [api, error]);
  useEffect(() => {
    if (visible) void connect();
  }, [visible, connect]);
  useEffect(
    () =>
      api.onEvent((event) => {
        if (event.type === "account") {
          void connect();
          return;
        }
        if (event.type === "resolved") {
          setInteractions((old) => old.filter((item) => item.id !== event.id));
          return;
        }
        if (event.type === "error") {
          error(event.message);
          return;
        }
        if (event.type === "approval" || event.type === "question") {
          setInteractions((old) => [...old, event]);
          return;
        }
        if (event.type === "done") {
          setRunning(false);
          setInteractions([]);
          if (event.project) setProposal(event.project);
          if (event.status === "interrupted")
            setEntries((old) => [
              ...old,
              {
                id: "stop-" + ++serial.current,
                kind: "activity",
                label: "Aufgabe gestoppt",
                text: "",
                done: true,
              },
            ]);
          return;
        }
        if (event.type === "message" || event.type === "activity") {
          setEntries((old) => {
            const index = old.findIndex((entry) => entry.id === event.id);
            const entry: Entry =
              event.type === "message"
                ? {
                    id: event.id,
                    kind: "assistant",
                    text: event.delta
                      ? (index < 0 ? "" : old[index].text) + event.text
                      : event.text,
                  }
                : {
                    id: event.id,
                    kind: "activity",
                    label: event.label,
                    text: event.detail || "",
                    done: event.done,
                  };
            return index < 0
              ? [...old, entry]
              : old.map((value, i) => (i === index ? entry : value));
          });
        }
      }),
    [api, connect, error],
  );
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [entries, interactions, proposal]);
  async function send() {
    if (
      running ||
      proposal ||
      !prompt.trim() ||
      !authenticated ||
      connecting ||
      signingIn
    )
      return;
    const s = useEditor.getState(),
      text = prompt.trim();
    baseline.current = {
      revision: s.revision,
      page: s.project.pagePath || "index.html",
    };
    baselineProject.current = structuredClone(s.project);
    setEntries((old) => [
      ...old,
      { id: "user-" + ++serial.current, kind: "user", text },
    ]);
    setPrompt("");
    setRunning(true);
    try {
      await api.send({
        prompt: text,
        project: s.project,
        selected: s.selected,
        model,
        effort,
      });
    } catch (value) {
      error(value);
      setRunning(false);
      setPrompt(text);
    }
  }
  async function respond(
    interaction: Interaction,
    answer: boolean | Record<string, string>,
  ) {
    try {
      await api.respond(interaction.id, answer);
      setInteractions((old) =>
        old.filter((item) => item.id !== interaction.id),
      );
    } catch (value) {
      error(value);
    }
  }
  function apply() {
    if (!proposal) return;
    try {
      useEditor
        .getState()
        .applyAgent(proposal, baseline.current.revision, baseline.current.page);
      setProposal(null);
      setEntries((old) => [
        ...old,
        {
          id: "applied-" + ++serial.current,
          kind: "activity",
          label: "Änderungen übernommen · Strg+Z zum Rückgängigmachen",
          text: "",
          done: true,
        },
      ]);
    } catch (value) {
      error(value);
    }
  }
  async function newChat() {
    try {
      await api.reset();
      setEntries([]);
      setInteractions([]);
      setProposal(null);
      setPrompt("");
      await connect();
      input.current?.focus();
    } catch (value) {
      error(value);
    }
  }
  async function login() {
    setSigningIn(true);
    try {
      await api.login();
      await connect();
    } catch (value) {
      error(value);
    } finally {
      setSigningIn(false);
    }
  }
  const selectedNode = find(useEditor.getState().project.root, selected);
  const additions = proposal
    ? (() => {
        let count = 0;
        const visit = (node: Project["root"]) => {
          count++;
          node.children.forEach(visit);
        };
        visit(proposal.root);
        return count;
      })()
    : 0;
  return (
    <aside
      className="codex-panel"
      aria-label={name + " Chat"}
      hidden={!visible}
      style={{ width }}
    >
      <div
        className="codex-resize"
        role="separator"
        aria-label="Chatbreite"
        aria-orientation="vertical"
        tabIndex={0}
        onKeyDown={(event) => {
          if (["ArrowLeft", "ArrowRight"].includes(event.key)) {
            event.preventDefault();
            setWidth((old) =>
              Math.max(
                320,
                Math.min(650, old + (event.key === "ArrowLeft" ? 20 : -20)),
              ),
            );
          }
        }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            setWidth(
              Math.max(320, Math.min(650, window.innerWidth - event.clientX)),
            );
        }}
        onPointerUp={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
        }}
      />
      <header className="codex-header">
        <span>
          <span className="codex-mark">{provider === "codex" ? "✳" : "✦"}</span>
          <select
            aria-label="KI-Anbieter"
            value={provider}
            disabled={running || signingIn}
            onChange={(event) =>
              onProvider(event.target.value as AgentProvider)
            }
          >
            <option value="codex">Codex</option>
            <option value="gemini">Gemini · Antigravity</option>
          </select>
          <small>CHAT</small>
        </span>
        <div>
          <button
            title="Neuer Chat"
            aria-label={"Neuer " + name + " Chat"}
            disabled={running || signingIn}
            onClick={() => void newChat()}
          >
            ＋
          </button>
          <button
            title="Verbindung aktualisieren"
            aria-label={name + " erneut verbinden"}
            disabled={connecting || running || signingIn}
            onClick={() => void connect()}
          >
            ↻
          </button>
          <button
            title="Chat schließen"
            aria-label={name + " Chat schließen"}
            onClick={onClose}
          >
            ×
          </button>
        </div>
      </header>
      <div className="codex-connection">
        <span className={"codex-dot " + (status?.account ? "online" : "")} />
        <span
          title={[status?.account, status?.engine].filter(Boolean).join("\n")}
        >
          {connecting
            ? "Verbinden …"
            : signingIn
              ? "Anmeldung im Browser …"
              : status?.account || "Mit " + accountName + " verbinden"}
        </span>
        <span className={"graft-pill " + (status?.graft ? "enabled" : "")}>
          🌱 Graft {status?.graft ? "aktiv" : "fehlt"}
        </span>
      </div>
      {status && !authenticated && (
        <div className="codex-login">
          <p>Nutze dein {accountName}-Konto. Kein API-Key erforderlich.</p>
          <button
            disabled={signingIn || connecting}
            onClick={() => void login()}
          >
            {signingIn
              ? "Anmeldung läuft …"
              : "Mit " + accountName + " anmelden ↗"}
          </button>
        </div>
      )}
      {status && !status.graft && (
        <div className="codex-warning">
          Für Graft installiere <code>npm install -g @nanonets/graft</code> und
          starte die App neu.
        </div>
      )}
      <div
        className="codex-log"
        ref={log}
        role="log"
        aria-label={name + " Unterhaltung"}
        aria-live="polite"
      >
        {!entries.length && (
          <div className="codex-welcome">
            <div className="codex-welcome-icon">✳</div>
            <h2>Was bauen wir als Nächstes?</h2>
            <p>
              Beschreibe deine Idee. {name} bearbeitet deine Website und nutzt
              Graft, um gezielt den passenden Kontext zu finden.
            </p>
            {[
              "Verbessere das Layout für Mobilgeräte.",
              "Ergänze einen passenden Preisbereich.",
              "Erkläre mir die Struktur dieser Website.",
            ].map((suggestion) => (
              <button
                key={suggestion}
                onClick={() => {
                  setPrompt(suggestion);
                  input.current?.focus();
                }}
              >
                {suggestion}
                <span>↗</span>
              </button>
            ))}
          </div>
        )}
        {entries.map((entry) =>
          entry.kind === "activity" ? (
            <details className="codex-activity" key={entry.id}>
              <summary>
                <span>{entry.done ? "✓" : "◌"}</span>
                {entry.label}
              </summary>
              {entry.text && <pre>{entry.text}</pre>}
            </details>
          ) : (
            <article className={"codex-message " + entry.kind} key={entry.id}>
              <div className="codex-message-author">
                {entry.kind === "user"
                  ? "Du"
                  : entry.kind === "error"
                    ? "Hinweis"
                    : (provider === "codex" ? "✳ " : "✦ ") + name}
              </div>
              <MessageText text={entry.text} />
            </article>
          ),
        )}
        {interactions.map((interaction) => (
          <div className="codex-interaction" key={interaction.id}>
            {interaction.type === "approval" ? (
              <>
                <strong>{interaction.label}</strong>
                <pre>{interaction.detail}</pre>
                <div className="codex-buttons">
                  <button onClick={() => void respond(interaction, false)}>
                    Ablehnen
                  </button>
                  <button
                    className="codex-primary"
                    onClick={() => void respond(interaction, true)}
                  >
                    Einmal erlauben
                  </button>
                </div>
              </>
            ) : (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void respond(interaction, answers);
                }}
              >
                {interaction.questions.map((question) => (
                  <label key={question.id}>
                    {question.question}
                    {question.options?.length ? (
                      <select
                        required
                        value={answers[question.id] || ""}
                        onChange={(event) =>
                          setAnswers((old) => ({
                            ...old,
                            [question.id]: event.target.value,
                          }))
                        }
                      >
                        <option value="">Bitte wählen</option>
                        {question.options.map((option) => (
                          <option key={option.label} value={option.label}>
                            {option.label} — {option.description}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        required
                        value={answers[question.id] || ""}
                        onChange={(event) =>
                          setAnswers((old) => ({
                            ...old,
                            [question.id]: event.target.value,
                          }))
                        }
                      />
                    )}
                  </label>
                ))}
                <button className="codex-primary" type="submit">
                  Antwort senden
                </button>
              </form>
            )}
          </div>
        ))}
        {proposal && (
          <div className="codex-proposal">
            <strong>Website-Änderungen bereit</strong>
            <p>
              {proposal.title} · {additions} Elemente ·{" "}
              {proposal.pages?.length || 1} Seite(n)
            </p>
            <p>
              Im Editor übernehmen und bei Bedarf mit Strg+Z rückgängig machen.
            </p>
            {baselineProject.current && (
              <details className="codex-change-summary">
                <summary>Änderungen ansehen</summary>
                <pre>
                  {changeSummary(baselineProject.current, proposal).join(
                    "\n\n",
                  )}
                </pre>
              </details>
            )}
            <div className="codex-buttons">
              <button onClick={() => setProposal(null)}>Verwerfen</button>
              <button className="codex-primary" onClick={apply}>
                Änderungen übernehmen
              </button>
            </div>
          </div>
        )}
        {running && (
          <div className="codex-working">
            <span />
            {name} arbeitet …
          </div>
        )}
      </div>
      <div className="codex-composer-area">
        <div className="codex-context" title={title + " · " + selected}>
          <span>▧</span> Aktuelle Website{" "}
          <span className="codex-context-node">
            {selectedNode?.name || "Auswahl"}
          </span>
        </div>
        <form
          className="codex-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <textarea
            ref={input}
            aria-label={"Nachricht an " + name}
            placeholder="Beschreibe, was du ändern möchtest …"
            value={prompt}
            disabled={!!proposal}
            onChange={(event) => setPrompt(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <div className="codex-composer-toolbar">
            <span className="codex-agent-label">Agent</span>
            <select
              aria-label={name + " Modell"}
              value={model}
              disabled={running}
              onChange={(event) => setModel(event.target.value)}
            >
              <option value="">Standardmodell</option>
              {status?.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            {(provider === "codex" || !!status?.efforts?.length) && (
              <select
                aria-label={name + " Denktiefe"}
                value={effort}
                disabled={running}
                onChange={(event) => setEffort(event.target.value)}
              >
                <option value="">Auto</option>
                {(provider === "codex"
                  ? [
                      { id: "low", name: "Niedrig" },
                      { id: "medium", name: "Mittel" },
                      { id: "high", name: "Hoch" },
                    ]
                  : status?.efforts || []
                ).map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            )}
            {running ? (
              <button
                type="button"
                className="codex-send stop"
                aria-label={name + " stoppen"}
                onClick={() => void api.stop().catch(error)}
              >
                ■
              </button>
            ) : (
              <button
                className="codex-send"
                type="submit"
                aria-label={"An " + name + " senden"}
                disabled={
                  !prompt.trim() ||
                  !authenticated ||
                  signingIn ||
                  !!proposal ||
                  connecting
                }
              >
                ↑
              </button>
            )}
          </div>
        </form>
        <div className="codex-footnote">
          Enter zum Senden · Shift+Enter für neue Zeile
          <br />
          {name} nutzt einen Onlinedienst und dein Kontingent.
        </div>
      </div>
    </aside>
  );
}

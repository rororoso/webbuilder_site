import type { Project } from "./model";

export type AgentProvider = "codex" | "gemini";
export interface AgentStatus {
  connected: boolean;
  account: string;
  authType: "chatgpt" | "google" | "gemini" | "apiKey" | null;
  graft: boolean;
  models: { id: string; name: string; isDefault: boolean }[];
  engine?: string;
  efforts?: { id: string; name: string }[];
}
export type AgentEvent =
  | { type: "message"; id: string; text: string; delta?: boolean }
  | {
      type: "activity";
      id: string;
      label: string;
      detail?: string;
      done?: boolean;
    }
  | { type: "approval"; id: string; label: string; detail: string }
  | { type: "resolved"; id: string }
  | {
      type: "question";
      id: string;
      questions: {
        id: string;
        question: string;
        options?: { label: string; description: string }[];
      }[];
    }
  | { type: "done"; status: string; project?: Project }
  | { type: "error"; message: string }
  | { type: "account" };
export interface AgentRequest {
  prompt: string;
  project: Project;
  selected: string;
  model: string;
  effort: string;
}
export interface AgentAPI {
  connect: () => Promise<AgentStatus>;
  login: () => Promise<void>;
  send: (request: AgentRequest) => Promise<void>;
  stop: () => Promise<void>;
  reset: () => Promise<void>;
  respond: (
    id: string,
    answer: boolean | Record<string, string>,
  ) => Promise<void>;
  onEvent: (listener: (event: AgentEvent) => void) => () => void;
}

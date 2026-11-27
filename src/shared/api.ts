import type { Project, Asset } from "./model";
import type { ImportResult } from "../serialization/import";
import type { CodexAPI } from "./codex";
import type { AgentAPI } from "./agent";
export interface DesktopAPI {
  codex: CodexAPI;
  gemini: AgentAPI;
  open: () => Promise<{ project: Project; path: string } | null>;
  save: (project: Project, saveAs: boolean) => Promise<string | null>;
  importHtml: () => Promise<ImportResult | null>;
  export: (project: Project) => Promise<string | null>;
  assets: () => Promise<Asset[]>;
  confirmDiscard: () => Promise<boolean>;
  dirty: (dirty: boolean) => void;
  external: (url: string) => Promise<void>;
  publishPreview: (
    project: Project,
  ) => Promise<{ baseUrl: string; token: string }>;
}
declare global {
  interface Window {
    desktop: DesktopAPI;
  }
}

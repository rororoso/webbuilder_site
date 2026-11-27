import { parse, type Expression, type Pattern } from "acorn";

export type ContentValue = string | number | boolean | null | ContentValue[] | { [key: string]: ContentValue };
export interface ContentSection { name: string; start: number; end: number; value: ContentValue }

function literal(node: Expression, depth = 0): ContentValue {
  if (depth > 30) throw new Error("Zu tief verschachtelte Daten");
  if (node.type === "Literal" && (node.value === null || ["string", "boolean", "number"].includes(typeof node.value))) return node.value as ContentValue;
  if (node.type === "UnaryExpression" && ["-", "+"].includes(node.operator)) {
    const value = literal(node.argument, depth + 1);
    if (typeof value === "number") return node.operator === "-" ? -value : value;
  }
  if (node.type === "ArrayExpression") return node.elements.map((el) => {
    if (!el || el.type === "SpreadElement") throw new Error("Berechnete Daten");
    return literal(el, depth + 1);
  });
  if (node.type === "ObjectExpression") {
    const entries = node.properties.map((property): [string, ContentValue] => {
      if (property.type !== "Property" || property.computed || property.method || property.kind !== "init" || property.shorthand) throw new Error("Berechnete Daten");
      const key = property.key.type === "Identifier" ? property.key.name : property.key.type === "Literal" ? String(property.key.value) : "";
      if (!key || ["__proto__", "constructor", "prototype"].includes(key)) throw new Error("Ungültiger Feldname");
      return [key, literal(property.value, depth + 1)];
    });
    if (new Set(entries.map(([key]) => key)).size !== entries.length) throw new Error("Doppelte Feldnamen");
    return Object.fromEntries(entries);
  }
  throw new Error("Dieser Wert wird berechnet");
}

function nameOf(node: Pattern): string | undefined {
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression" && !node.computed && node.object.type === "Identifier" && ["window", "globalThis"].includes(node.object.name) && node.property.type === "Identifier") return node.property.name;
}

/** Read literal data only. Website code is parsed, never executed. */
export function contentSections(source: string, json = false): ContentSection[] {
  if (json) {
    try { return [{ name: "Inhalte", start: 0, end: source.length, value: JSON.parse(source) as ContentValue }]; }
    catch { return []; }
  }
  const sections: ContentSection[] = [];
  try {
    const program = parse(source, { ecmaVersion: "latest", sourceType: "module" });
    const add = (name: string | undefined, node: Expression | null | undefined) => {
      if (!name || !node) return;
      try { sections.push({ name, start: node.start, end: node.end, value: literal(node) }); }
      catch { /* Expressions and functions stay in the expert view. */ }
    };
    for (const statement of program.body) {
      if (statement.type === "VariableDeclaration") for (const declaration of statement.declarations) add(nameOf(declaration.id), declaration.init);
      if (statement.type === "ExpressionStatement" && statement.expression.type === "AssignmentExpression" && statement.expression.operator === "=") add(nameOf(statement.expression.left), statement.expression.right);
    }
  } catch { /* Unrecognized scripts remain available in the expert view. */ }
  return sections;
}

export function writeContentSection(source: string, section: ContentSection, value: ContentValue): string {
  // Escaping '<' also keeps embedded script terminators inert.
  const text = JSON.stringify(value, null, 2).replace(/</g, "\\u003c");
  return source.slice(0, section.start) + text + source.slice(section.end);
}

const labels: Record<string, string> = {
  date: "Datum", time: "Beginn", end: "Ende", tag: "Kategorie", title: "Titel", name: "Name", text: "Beschreibung", description: "Beschreibung", info: "Eintritt / Hinweise", location: "Veranstaltungsort", address: "Adresse", image: "Bild", img: "Bild", photo: "Bild", src: "Bilddatei", fallback: "Ersatzbild", link: "Linkadresse", linkLabel: "Beschriftung des Links", icon: "Symbol", url: "Internetadresse", enabled: "Aktiv", active: "Aktiv",
};
export const contentLabel = (key: string) => labels[key] || (/EVENTS/i.test(key) ? "Veranstaltungen" : /THEKE/i.test(key) ? "Regelmäßiger Thekenabend" : /ADDRESS/i.test(key) ? "Standardadresse" : key.replace(/[_-]/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/^./, (c) => c.toUpperCase()));
export const isImageField = (key: string) => /^(image|img|photo|picture|poster|src|fallback)$/i.test(key);

export function isEventCollection(name: string, value: ContentValue): value is ContentValue[] {
  return Array.isArray(value) && (/events|veranstaltungen|termine/i.test(name) ||
    (value.length > 0 && value.every((item) => item !== null && typeof item === "object" && !Array.isArray(item) && typeof item.date === "string" && typeof item.title === "string")));
}

/** Start with empty content; retain the venue and the existing record shape. */
export function newEvent(records: ContentValue[]): ContentValue {
  const objects = records.filter((item): item is Record<string, ContentValue> => item !== null && typeof item === "object" && !Array.isArray(item));
  const template = Object.assign({}, ...objects) as Record<string, ContentValue>;
  const empty = (value: ContentValue): ContentValue => typeof value === "string" ? "" : typeof value === "number" ? 0 : typeof value === "boolean" ? false : Array.isArray(value) ? [] : value === null ? null : Object.fromEntries(Object.entries(value).map(([key, item]) => [key, empty(item)]));
  const event: Record<string, ContentValue> = { date: "", title: "", tag: "", text: "", info: "", location: "", image: "", link: "", ...Object.fromEntries(Object.entries(template).map(([key, value]) => [key, empty(value)])) };
  for (const key of ["location", "address"]) if (typeof template[key] === "string") event[key] = template[key];
  for (const key of ["active", "enabled"]) if (typeof template[key] === "boolean") event[key] = true;
  for (const key of ["id", "uuid"]) {
    if (typeof template[key] === "string") event[key] = "event-" + crypto.randomUUID();
    if (typeof template[key] === "number") event[key] = Math.max(0, ...objects.map((item) => typeof item[key] === "number" ? item[key] as number : 0)) + 1;
  }
  return event;
}

export function eventErrors(value: ContentValue, name: string): string[] {
  if (isEventCollection(name, value)) return value.flatMap((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [`Veranstaltung ${index + 1}: Die Eingaben konnten nicht gelesen werden.`];
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const date = typeof item.date === "string" ? item.date : "";
    const errors: string[] = [];
    if (!title) errors.push(`Veranstaltung ${index + 1}: Bitte einen Titel eingeben.`);
    const parsed = new Date(date + "T12:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date)
      errors.push(`${title || "Veranstaltung " + (index + 1)}: Bitte ein gültiges Datum wählen.`);
    return errors;
  });
  if (Array.isArray(value)) return value.flatMap((item) => eventErrors(item, name));
  if (value !== null && typeof value === "object") return Object.entries(value).flatMap(([key, item]) => eventErrors(item, key));
  return [];
}


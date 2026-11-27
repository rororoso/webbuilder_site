import { expect, it } from "vitest";
import { contentSections, eventErrors, isEventCollection, newEvent, writeContentSection, type ContentValue } from "../src/serialization/content-data";

it("creates a blank event without inheriting another event's date, image, link or identity", () => {
  const records = [{ id: "old", title: "Altes Event", date: "2026-12-11", text: "Alter Text", image: "old.jpg", link: "https://example.com", location: "Alter Bahnhof", address: "Bahnhofstraße 1", enabled: false, tickets: 20 }];
  const event = newEvent(records);
  expect(event).toMatchObject({ title: "", date: "", text: "", image: "", link: "", location: "Alter Bahnhof", address: "Bahnhofstraße 1", enabled: true, tickets: 0 });
  expect(event).not.toHaveProperty("id", "old");
  expect(newEvent(records)).not.toEqual(event);
  expect(records[0].title).toBe("Altes Event");
});

it("supports the first event after deleting every record, including nested JSON collections", () => {
  expect(isEventCollection("KOKO_EVENTS", [])).toBe(true);
  expect(isEventCollection("items", [{ title: "Termin", date: "2026-12-01" }])).toBe(true);
  expect(isEventCollection("pictures", [])).toBe(false);
  const event = newEvent([]);
  expect(event).toMatchObject({ title: "", date: "", image: "" });
  expect(eventErrors({ events: [event] }, "Inhalte").join(" ")).toContain("Titel");
  expect(eventErrors({ events: [event] }, "Inhalte").join(" ")).toContain("Datum");
  expect(eventErrors([], "KOKO_EVENTS")).toEqual([]);
});

it("validates titles and real calendar dates without rejecting valid event collections", () => {
  expect(eventErrors([{ title: " ", date: "2026-02-30" }], "EVENTS")).toHaveLength(2);
  expect(eventErrors([{ title: "Konzert", date: "2026-02-29" }], "EVENTS")).toHaveLength(1);
  expect(eventErrors([{ title: "Konzert", date: "2028-02-29" }], "EVENTS")).toEqual([]);
  expect(eventErrors([{ title: "Konzert", date: "2026-12-11" }], "EVENTS")).toEqual([]);
});

it("writes additions and an empty collection without changing adjacent website logic", () => {
  const source = 'window.KOKO_EVENTS = [{title:"Alt",date:"2026-12-11"}];\nwindow.KOKO_THEKE = { title: "Theke" };';
  const section = contentSections(source)[0];
  const event = { ...newEvent([]) as Record<string, string>, title: "Neues Konzert", date: "2027-01-10" };
  const added = writeContentSection(source, section, [...section.value as ContentValue[], event]);
  expect(contentSections(added)[0].value).toHaveLength(2);
  const removed = writeContentSection(added, contentSections(added)[0], []);
  expect(contentSections(removed)[0].value).toEqual([]);
  expect(removed).toContain('window.KOKO_THEKE = { title: "Theke" };');
});

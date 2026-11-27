import { node, type Project, type WebNode, type Styles } from "../shared/model";
const teal = "#087f73";
const image =
  "data:image/svg+xml;base64," +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="540" viewBox="0 0 800 540"><rect width="800" height="540" fill="#d5e5dc"/><circle cx="520" cy="200" r="170" fill="#a1bd9c"/><path d="M0 500L290 160 650 540H0" fill="#33675d"/><path d="M360 540L620 270 800 480V540" fill="#87a67e"/><circle cx="180" cy="120" r="45" fill="#f9e3a9"/></svg>',
  );
const sectionStyle: Styles = {
  padding: "64px 40px",
  "max-width": "1200px",
  margin: "0 auto",
};
const button = () => {
  const result = node(
    "a",
    "Button",
    "Mehr erfahren",
    {
      display: "inline-block",
      "background-color": teal,
      color: "#fff",
      padding: "14px 24px",
      "border-radius": "8px",
      "text-decoration": "none",
      "font-weight": "600",
    },
    [],
    { href: "#kontakt" },
  );
  result.kind = "button";
  return result;
};
const input = (type: string, label: string) =>
  node("label", label, label, { display: "grid", gap: "8px" }, [
    node(
      "input",
      label,
      "",
      {
        padding: "12px",
        border: "1px solid #b7c8c0",
        "border-radius": "6px",
        width: "100%",
      },
      [],
      {
        type,
        name: type,
        placeholder: label,
        ...(type === "email" ? { required: "" } : {}),
      },
    ),
  ]);
function navbar(): WebNode {
  const links = node(
    "div",
    "Navigationslinks",
    "",
    { display: "flex", gap: "28px", "align-items": "center" },
    [
      node("a", "Über uns", "Über uns", {}, [], { href: "#ueber-uns" }),
      node("a", "Kontakt-Link", "Kontakt", {}, [], { href: "#kontakt" }),
    ],
  );
  links.kind = "navlinks";
  links.attrs.id = "menu-" + links.id;
  const toggle = node(
    "button",
    "Menü-Schalter",
    "☰",
    {
      padding: "8px 14px",
      background: "transparent",
      border: "1px solid #c5d3ce",
      "border-radius": "6px",
      "font-size": "24px",
    },
    [],
    {
      type: "button",
      "aria-label": "Menü öffnen",
      "aria-expanded": "false",
      "aria-controls": links.attrs.id,
    },
  );
  toggle.kind = "navtoggle";
  const n = node(
    "nav",
    "Navigationsleiste",
    "",
    {
      display: "flex",
      "align-items": "center",
      "justify-content": "space-between",
      padding: "22px 40px",
      position: "relative",
      "background-color": "#ffffff",
    },
    [
      node(
        "a",
        "Marke",
        "studio.",
        {
          "font-size": "25px",
          "font-weight": "800",
          "text-decoration": "none",
          color: teal,
        },
        [],
        { href: "#" },
      ),
      toggle,
      links,
    ],
  );
  n.kind = "navbar";
  return n;
}
function form(): WebNode {
  return node(
    "form",
    "Kontaktformular",
    "",
    { display: "grid", gap: "20px", "max-width": "560px" },
    [
      input("text", "Name"),
      input("email", "E-Mail"),
      node("label", "Nachricht", "Nachricht", { display: "grid", gap: "8px" }, [
        node(
          "textarea",
          "Nachrichtenfeld",
          "",
          {
            padding: "12px",
            border: "1px solid #b7c8c0",
            "border-radius": "6px",
            "min-height": "120px",
          },
          [],
          { name: "message", placeholder: "Deine Nachricht", required: "" },
        ),
      ]),
      node(
        "label",
        "Einwilligung",
        "Ich stimme der Verarbeitung meiner Angaben zu.",
        { display: "flex", gap: "10px", "align-items": "center" },
        [
          node("input", "Checkbox", "", {}, [], {
            type: "checkbox",
            name: "consent",
            required: "",
          }),
        ],
      ),
      node(
        "button",
        "Senden",
        "Nachricht senden",
        {
          "background-color": teal,
          color: "#fff",
          padding: "14px 24px",
          border: "0",
          "border-radius": "8px",
          "font-weight": "600",
        },
        [],
        { type: "submit" },
      ),
    ],
    { method: "post" },
  );
}
export const catalog: { key: string; label: string; group: string }[] = [
  ...["section", "container", "grid1", "grid2", "grid3", "flex"].map(
    (key, i) => ({
      key,
      label: [
        "Sektion",
        "Container",
        "Grid · 1 Spalte",
        "Grid · 2 Spalten",
        "Grid · 3 Spalten",
        "Flexbox",
      ][i],
      group: "Layout",
    }),
  ),
  ...[
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "p",
    "img",
    "video",
    "button",
    "link",
    "hr",
    "spacer",
  ].map((key, i) => ({
    key,
    label: [
      "Überschrift H1",
      "Überschrift H2",
      "Überschrift H3",
      "Überschrift H4",
      "Überschrift H5",
      "Überschrift H6",
      "Textabsatz",
      "Bild",
      "Video",
      "Button",
      "Link",
      "Trennlinie",
      "Abstandhalter",
    ][i],
    group: "Inhalte",
  })),
  ...["form", "input", "email", "textarea", "checkbox", "submit"].map(
    (key, i) => ({
      key,
      label: [
        "Formular",
        "Textfeld",
        "E-Mail-Feld",
        "Textarea",
        "Checkbox",
        "Senden-Button",
      ][i],
      group: "Formulare",
    }),
  ),
  ...["navbar", "hero", "footer", "contact", "gallery"].map((key, i) => ({
    key,
    label: [
      "Navigationsleiste",
      "Hero-Sektion",
      "Footer",
      "Kontaktbereich",
      "Bildergalerie",
    ][i],
    group: "Vorlagen",
  })),
];
export function createComponent(key: string): WebNode {
  if (/^h[1-6]$/.test(key))
    return node(key, "Überschrift " + key.toUpperCase(), "Deine Überschrift", {
      "font-size":
        ({ h1: "56px", h2: "36px", h3: "28px" } as Record<string, string>)[
          key
        ] || "22px",
      "line-height": "1.15",
      margin: "0 0 20px",
      "font-weight": "700",
    });
  if (key.startsWith("grid")) {
    const count = Number(key.slice(-1));
    const n = node(
      "div",
      "Grid · " + count + " Spalten",
      "",
      {
        display: "grid",
        "grid-template-columns": `repeat(${count}, minmax(0, 1fr))`,
        gap: "24px",
        padding: "24px",
      },
      Array.from({ length: count }, () =>
        node(
          "div",
          "Spalte",
          "",
          {
            padding: "24px",
            "min-height": "80px",
            "background-color": "#f0f5f2",
          },
          [node("p", "Spaltentext", "Hier ist Platz für deine Ideen.")],
        ),
      ),
    );
    n.styles.mobile = { "grid-template-columns": "1fr" };
    return n;
  }
  switch (key) {
    case "section":
      return node("section", "Sektion", "", sectionStyle);
    case "container":
      return node("div", "Container", "", {
        padding: "24px",
        "min-height": "80px",
      });
    case "flex":
      return node("div", "Flexbox", "", {
        display: "flex",
        gap: "24px",
        padding: "24px",
        "min-height": "80px",
      });
    case "p":
      return node(
        "p",
        "Textabsatz",
        "Erzähle deine Geschichte. Mit einem Doppelklick kannst du diesen Text direkt bearbeiten.",
        { "line-height": "1.7", margin: "0 0 20px" },
      );
    case "img":
      return node(
        "img",
        "Bild",
        "",
        {
          width: "100%",
          height: "auto",
          display: "block",
          "border-radius": "12px",
        },
        [],
        { src: image, alt: "Abstrakte grüne Landschaft" },
      );
    case "video":
      return node(
        "video",
        "Video",
        "",
        { width: "100%", "min-height": "200px", "background-color": "#e3ece7" },
        [],
        { controls: "", poster: image },
      );
    case "button":
      return button();
    case "link":
      return node("a", "Link", "Linktext", { color: teal }, [], { href: "#" });
    case "hr":
      return node("hr", "Trennlinie", "", {
        border: "0",
        "border-top": "1px solid #d2ddd7",
        margin: "24px 0",
      });
    case "spacer":
      return node("div", "Abstandhalter", "", { height: "48px" });
    case "form":
      return form();
    case "input":
      return input("text", "Textfeld");
    case "email":
      return input("email", "E-Mail");
    case "textarea":
      return node(
        "textarea",
        "Textarea",
        "",
        { padding: "12px", "min-height": "120px", width: "100%" },
        [],
        {
          name: "message",
          "aria-label": "Nachricht",
          placeholder: "Deine Nachricht",
        },
      );
    case "checkbox":
      return node(
        "label",
        "Checkbox",
        "Option auswählen",
        { display: "flex", gap: "8px" },
        [
          node("input", "Checkbox", "", {}, [], {
            type: "checkbox",
            name: "option",
          }),
        ],
      );
    case "submit":
      return node(
        "button",
        "Senden-Button",
        "Senden",
        {
          "background-color": teal,
          color: "#fff",
          padding: "12px 20px",
          border: "0",
          "border-radius": "6px",
        },
        [],
        { type: "submit" },
      );
    case "navbar":
      return navbar();
    case "hero": {
      const n = node(
        "section",
        "Hero-Sektion",
        "",
        {
          ...sectionStyle,
          display: "grid",
          "grid-template-columns": "1fr 1fr",
          gap: "48px",
          "align-items": "center",
          "background-color": "#f4f7f1",
        },
        [
          node("div", "Hero-Inhalt", "", {}, [
            node("p", "Eyebrow", "DEIN NÄCHSTES KAPITEL", {
              color: teal,
              "font-size": "12px",
              "letter-spacing": "2px",
              "font-weight": "700",
            }),
            node("h1", "Hero-Titel", "Ideen bekommen Raum.", {
              "font-size": "64px",
              "line-height": "1.06",
              "letter-spacing": "-2px",
              margin: "20px 0",
            }),
            node(
              "p",
              "Hero-Text",
              "Gestalte eine Website, die sich nach dir anfühlt. Klar, lebendig und auf jedem Bildschirm zu Hause.",
              { "line-height": "1.8", color: "#536b60", margin: "0 0 28px" },
            ),
            button(),
          ]),
          createComponent("img"),
        ],
      );
      n.styles.mobile = {
        "grid-template-columns": "1fr",
        padding: "40px 24px",
      };
      n.children[0].children[1].styles.mobile = { "font-size": "40px" };
      return n;
    }
    case "gallery": {
      const n = createComponent("grid3");
      n.name = "Bildergalerie";
      n.children = [
        createComponent("img"),
        createComponent("img"),
        createComponent("img"),
      ];
      return n;
    }
    case "contact":
      return node(
        "section",
        "Kontaktbereich",
        "",
        sectionStyle,
        [
          node("h2", "Kontakt-Titel", "Lass uns sprechen.", {
            "font-size": "36px",
            margin: "0 0 28px",
          }),
          form(),
        ],
        { id: "kontakt" },
      );
    case "footer":
      return node(
        "footer",
        "Footer",
        "© " +
          new Date().getFullYear() +
          " Dein Studio. Mit Sorgfalt gestaltet.",
        {
          padding: "32px 40px",
          "background-color": "#163c34",
          color: "#e3ece7",
          "font-size": "14px",
        },
      );
    default:
      throw new Error("Unbekannte Komponente: " + key);
  }
}
export function newProject(): Project {
  return {
    version: 1,
    title: "Meine Website",
    language: "de",
    assets: [],
    navbarBreakpoint: 767,
    root: node(
      "body",
      "Seite",
      "",
      {
        "font-family": "Arial, sans-serif",
        color: "#163c34",
        margin: "0",
        "background-color": "#ffffff",
      },
      [
        navbar(),
        createComponent("hero"),
        node(
          "section",
          "Über uns",
          "",
          sectionStyle,
          [
            node(
              "h2",
              "Abschnittstitel",
              "Gute Dinge beginnen mit einer Idee.",
              { "font-size": "36px", margin: "0 0 20px" },
            ),
            createComponent("p"),
          ],
          { id: "ueber-uns" },
        ),
        createComponent("footer"),
      ],
    ),
  };
}

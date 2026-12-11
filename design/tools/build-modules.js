// Builds design/modules/*.md by copying sections out of the step files,
// so modules never drift from what was approved. Usage: node build-modules.js <designDir>
const fs = require("fs");
const path = require("path");

const dir = process.argv[2];
const read = (f) => fs.readFileSync(path.join(dir, f), "utf8").replace(/\r\n/g, "\n");
const scope = read("AOS26-03-scope.md");
const flows = read("AOS26-05-flows.md");
const wires = read("AOS26-06-wireframes.md");
const data = read("AOS26-09-data-and-roles.md");

// Split a document into sections that start with "## " (or "### " when level = 3)
function sections(text, level = 2) {
  const mark = "#".repeat(level) + " ";
  const out = [];
  let cur = null;
  for (const line of text.split("\n")) {
    if (line.startsWith(mark)) {
      if (cur) out.push(cur);
      cur = { heading: line.slice(mark.length), lines: [line] };
    } else if (cur) {
      // a higher-level heading ends the current section
      if (level === 3 && line.startsWith("## ")) { out.push(cur); cur = null; continue; }
      cur.lines.push(line);
    }
  }
  if (cur) out.push(cur);
  return out.map((s) => ({ heading: s.heading, body: s.lines.join("\n").replace(/\n-{3,}\s*$/, "").trim() }));
}

const hasId = (heading, ids) => ids.some((id) => new RegExp(`\\b${id}\\b`).test(heading));
const pick = (text, ids, level = 2) => sections(text, level).filter((s) => hasId(s.heading, ids));
const demote = (body) => body.replace(/^(#{2,3}) /gm, (m, h) => "#" + h + " "); // one level deeper inside a module

const storyHeader = "| ID | User story | Persona | Priority | Why this priority |\n|----|------------|---------|----------|-------------------|";
const storyRows = (ids) => scope.split("\n").filter((l) => ids.some((id) => l.startsWith(`| ${id} |`))).join("\n");
const acceptance = (ids) => {
  const acc = scope.split("## Acceptance criteria")[1].split("\n## ")[0];
  return pick(acc, ids, 3).map((s) => demote(s.body)).join("\n\n");
};
const entityHeader = data.split("\n").filter((l) => l.startsWith("| Entity |") || l.startsWith("|--------|-----------|")).join("\n");
const entityRows = (names) => data.split("\n").filter((l) => names.some((n) => l.startsWith(`| **${n}**`))).join("\n");
const permLines = data.split("## Permissions")[1].split("\n## ")[0].split("\n");
const permHeader = permLines.filter((l) => l.startsWith("| Entity / action") || l.startsWith("|-----------------")).join("\n");
const permRows = (prefixes) => permLines.filter((l) => prefixes.some((p) => l.startsWith(`| ${p}`))).join("\n");

const modules = require(path.join(__dirname, "modules-config.js"));
const outDir = path.join(dir, "modules");
fs.mkdirSync(outDir, { recursive: true });

for (const m of modules) {
  const parts = [`AOS26\n\n# ${m.id} · ${m.name}\n`, `> **Generated** from the step files on 2026-12-11. Hand-written parts: Purpose, API, Depends on, Notes.\n`];
  parts.push(`## Purpose\n\n${m.purpose}\n`);
  if (m.used) parts.push(`**Used by:** ${m.used}\n`);
  if (m.stories) {
    parts.push(`## User stories\n\n${storyHeader}\n${storyRows(m.stories)}\n`);
    const acc = acceptance(m.stories);
    if (acc) parts.push(`## Acceptance criteria\n\n${acc}\n`);
  }
  if (m.extraSections) for (const [file, heading] of m.extraSections) {
    const src = { scope, flows, wires, data }[file];
    const s = sections(src).find((x) => x.heading.startsWith(heading));
    if (s) parts.push(s.body + "\n");
  }
  if (m.flows) {
    parts.push(`## Flows\n`);
    for (const s of pick(flows, m.flows)) parts.push(demote(s.body) + "\n");
  }
  if (m.screens) {
    parts.push(`## Screens (wireframes)\n`);
    for (const s of pick(wires, m.screens)) parts.push(demote(s.body) + "\n");
  }
  if (m.entities) parts.push(`## Data\n\n${entityHeader}\n${entityRows(m.entities)}\n`);
  if (m.perms) parts.push(`## Permissions\n\n✓ = allowed · 👁 = view only · own = only their own data · — = no access\n\n${permHeader}\n${permRows(m.perms)}\n`);
  if (m.api) parts.push(`## API (Express, suggested)\n\n${m.api.trim()}\n`);
  if (m.depends) parts.push(`## Depends on\n\n${m.depends}\n`);
  if (m.notes) parts.push(`## Notes and open questions\n\n${m.notes}\n`);
  fs.writeFileSync(path.join(outDir, m.file), parts.join("\n"));
  console.log("wrote", m.file);
}

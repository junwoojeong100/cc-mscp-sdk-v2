#!/usr/bin/env node
// Builds docs/hands-on/enterprise/guide-enterprise.html: the customer guide for running Claude Code against the
// Claude, GPT and Gemini models that GitHub Copilot serves, through a LiteLLM gateway the customer already
// operates, with this repository's bridge on the same VM.
//
// The page's text is written by hand in guide/enterprise/template.html. This script fills in what must not be
// typed by hand twice: the screen captures (embedded), the video panel (guide/enterprise/media.json), the versions
// and the date the guide was verified on, the model table and the table of what was not tested (from
// guide/enterprise/evidence.json), the addresses, and the verification chip of every step.
//
//   node scripts/build-enterprise-guide.mjs                  writes docs/hands-on/enterprise/guide-enterprise.html
//   node scripts/build-enterprise-guide.mjs --out <file>     writes somewhere else
//   node scripts/build-enterprise-guide.mjs --allow-tbd      builds a draft: pending checks, ⟦TBD:…⟧ markers and
//                                                            unresolved {{…}} placeholders are reported, not refused
//
// A page with a `pending` check (not verified against this repository yet), a ⟦TBD:<check-id>⟧ marker in the
// template, or a placeholder left unresolved is a draft. Without --allow-tbd the build refuses to write one.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Fixed here, not read from package.json, so the page does not depend on how the package is named.
const REPO_WEB = "https://github.com/junwoojeong100/cc-mscp-sdk-v2";
const REPO_URL = `${REPO_WEB}.git`;
const PAGES_URL = "https://junwoojeong100.github.io/cc-mscp-sdk-v2/";
const GUIDE_URL = `${PAGES_URL}enterprise/guide-enterprise.html`;
const LANDING_URL = `${PAGES_URL}enterprise/`;

const TEMPLATE = "guide/enterprise/template.html";
const EVIDENCE = "guide/enterprise/evidence.json";
const MEDIA = "guide/enterprise/media.json";
const POSTER = "guide/enterprise/poster.webp";
const SHOTS = "guide/enterprise/shots";
const OUTPUT = "docs/hands-on/enterprise/guide-enterprise.html";

const args = process.argv.slice(2);
const allowTbd = args.includes("--allow-tbd");
const outFlag = args.indexOf("--out");
if (outFlag >= 0 && !args[outFlag + 1]) throw new Error("--out needs a file name");
for (const [index, arg] of args.entries()) {
  if (arg !== "--allow-tbd" && arg !== "--out" && args[index - 1] !== "--out") throw new Error(`Unknown option ${arg}. Usage: build-enterprise-guide.mjs [--out <file>] [--allow-tbd]`);
}
const outFile = outFlag >= 0 ? path.resolve(args[outFlag + 1]) : path.join(ROOT, OUTPUT);

const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), "utf8");
const evidence = JSON.parse(read(EVIDENCE));
const media = JSON.parse(read(MEDIA));
const template = read(TEMPLATE);

const esc = (text) => String(text).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// Text in the evidence file is plain; `code` spans become <code>.
const inline = (text) => esc(text).replace(/`([^`]+)`/g, "<code>$1</code>");
const number = (value) => (Number.isFinite(value) ? value.toLocaleString("en-US") : "-");

const STATUSES = Object.freeze({
  tested: { badge: "직접 확인" },
  doc: { badge: "공식 문서" },
  untested: { badge: "미검증" },
  pending: { badge: "확인 중" },
});
const TBD_MARKER = /⟦TBD:([^⟧]*)⟧/g;

const problems = [];
const problem = (message) => problems.push(message);

function validateEvidence() {
  const ids = new Set();
  for (const check of evidence.checks) {
    if (!/^[a-z0-9-]+$/.test(check.id ?? "")) throw new Error(`${EVIDENCE}: check id ${JSON.stringify(check.id)} must be lower-case words joined by hyphens, because a ⟦TBD:<id>⟧ marker names it`);
    if (ids.has(check.id)) throw new Error(`${EVIDENCE}: duplicate check id ${check.id}`);
    ids.add(check.id);
    if (!STATUSES[check.status]) throw new Error(`${EVIDENCE}: check ${check.id} has status ${check.status}`);
    if (!check.text) throw new Error(`${EVIDENCE}: check ${check.id} has no text`);
    if (check.status !== "untested" && !check.how) throw new Error(`${EVIDENCE}: check ${check.id} is ${check.status} but says nothing about how it was checked`);
    if (check.status === "untested" && check.how) throw new Error(`${EVIDENCE}: check ${check.id} is untested, so it cannot say how it was checked`);
  }
  for (const model of evidence.catalog) {
    if (!model.id || !model.alias || !Array.isArray(model.efforts) || !Number.isFinite(model.inputLimit)) {
      throw new Error(`${EVIDENCE}: catalog entry ${JSON.stringify(model.id)} needs an id, an alias, its efforts and the input limit`);
    }
  }
  const pending = evidence.checks.filter((check) => check.status === "pending");
  if (pending.length) problem(`${pending.length} pending check(s), not verified against this repository yet: ${pending.map((check) => check.id).join(", ")}`);
}

function validateMedia() {
  if (!/^[A-Za-z0-9._-]+\.mp4$/.test(media.file ?? "")) throw new Error(`${MEDIA}: "file" must be the name of an .mp4 beside the page`);
  if (!Array.isArray(media.chapters) || !media.chapters.length) throw new Error(`${MEDIA}: no chapters`);
  const sections = new Set([...template.matchAll(/<section id="([^"]+)"/g)].map((match) => match[1]));
  let previous = -1;
  for (const [index, chapter] of media.chapters.entries()) {
    if (!Number.isFinite(chapter.t) || chapter.t < 0 || chapter.t <= previous) throw new Error(`${MEDIA}: chapter times must be seconds in ascending order (${JSON.stringify(chapter)})`);
    if (index === 0 && chapter.t !== 0) throw new Error(`${MEDIA}: the first chapter must start at 0`);
    if (typeof chapter.label !== "string" || !chapter.label.trim()) throw new Error(`${MEDIA}: a chapter has no label`);
    if (!sections.has(chapter.target)) throw new Error(`${MEDIA}: chapter "${chapter.label}" targets "${chapter.target}", which is no section of ${TEMPLATE}`);
    previous = chapter.t;
  }
  if (media._todo) problem(`${MEDIA} is flagged _todo: its chapters are placeholders`);
}

function dataUri(file, mime) {
  return `data:${mime};base64,${fs.readFileSync(file).toString("base64")}`;
}

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

// The "영상으로 먼저 보기" panel of the hands-on guides: a video, a note shown when the file is missing, and one
// button per chapter that the page's script wires to the video. A chapter may span several steps; its link goes to
// the section where the text for that scene begins.
function videoPanel() {
  const posterFile = path.join(ROOT, POSTER);
  const poster = fs.existsSync(posterFile) ? ` poster="${dataUri(posterFile, "image/webp")}"` : "";
  const chapters = media.chapters.map((chapter) => `<li><button type="button" data-t="${chapter.t}"><time>${clock(chapter.t)}</time>${esc(chapter.label)}</button> <a class="to" href="#${esc(chapter.target)}" aria-label="${esc(chapter.label)} 본문으로">본문 ↓</a></li>`).join("\n      ");
  return `<div class="video">
    <video id="guideVideo" controls preload="metadata" playsinline${poster} src="${esc(media.file)}"></video>
    <p class="fallback" hidden>영상 파일(<code>${esc(media.file)}</code>)을 이 HTML과 같은 폴더에 두면 재생됩니다.</p>
    <ul class="chapters">
      ${chapters}
    </ul>
  </div>`;
}

// A step shows one chip in its title for how well its MAIN path is backed. The chip is computed from the checks named
// by the data-chip attribute of the section (data-evidence when there is none), so it can never say more than the
// evidence file does: one check that was not run (untested or pending) makes it 미검증, otherwise one that rests on
// documentation makes it 공식 문서. A check that backs only a side statement stays in the section's data-evidence and
// is shown by an inline chip next to that statement (an element with its own data-evidence, then {{chip}}).
const CHIPS = Object.freeze({
  ok: { css: "ok", label: "직접 확인" },
  tip: { css: "tip", label: "공식 문서" },
  bad: { css: "bad", label: "미검증" },
});
const checkById = new Map(evidence.checks.map((check) => [check.id, check]));

function chipLevel(ids) {
  const statuses = ids.map((id) => checkById.get(id).status);
  if (statuses.some((status) => status === "untested" || status === "pending")) return "bad";
  return statuses.some((status) => status === "doc") ? "tip" : "ok";
}

function chipFor(ids) {
  const chip = CHIPS[chipLevel(ids)];
  const tested = ids.filter((id) => checkById.get(id).status === "tested").length;
  return `<span class="pill ${chip.css} level" title="근거 ${ids.length}개 중 직접 확인 ${tested}개">${chip.label}</span>`;
}

function checkIdsOf(tag, name) {
  const value = tag.match(new RegExp(`\\sdata-${name}="([^"]*)"`))?.[1];
  if (value === undefined) return null;
  const ids = value.trim().split(/\s+/).filter(Boolean);
  if (!ids.length) throw new Error(`${TEMPLATE}: an empty data-${name}`);
  for (const id of ids) if (!checkById.has(id)) throw new Error(`${TEMPLATE}: data-${name} names ${id}, which is no check of ${EVIDENCE}`);
  return ids;
}

// {{chip}} takes the checks of the nearest data-chip (else data-evidence) before it inside the same section. Every
// check a section names in data-evidence must be shown by some chip of that section, in the title or inline.
function applyChips(source) {
  let ids = null;
  let named = [];
  let shown = new Set();
  let where = "";
  const closeSection = () => {
    const missing = named.filter((id) => !shown.has(id));
    if (missing.length) throw new Error(`${TEMPLATE}: section ${where} names ${missing.join(", ")} in data-evidence, but none of its chips shows it: give the statement it backs an inline chip`);
  };
  let output = "";
  let last = 0;
  for (const match of source.matchAll(/<section\b[^<>]*>|<[a-z][a-z0-9]*\b[^<>]*\sdata-(?:evidence|chip)="[^"]*"[^<>]*>|\{\{chip\}\}/g)) {
    output += source.slice(last, match.index);
    last = match.index + match[0].length;
    if (match[0] === "{{chip}}") {
      if (!ids) throw new Error(`${TEMPLATE}: {{chip}} sits in a section without data-evidence`);
      for (const id of ids) shown.add(id);
      output += chipFor(ids);
      continue;
    }
    const evidenceIds = checkIdsOf(match[0], "evidence");
    const chipIds = checkIdsOf(match[0], "chip");
    if (chipIds && !chipIds.every((id) => evidenceIds?.includes(id))) throw new Error(`${TEMPLATE}: ${match[0].slice(0, 60)}… has a data-chip that data-evidence does not contain`);
    if (match[0].startsWith("<section")) {
      closeSection();
      where = match[0].match(/\sid="([^"]+)"/)?.[1] ?? "?";
      named = evidenceIds ?? [];
      shown = new Set();
      ids = null;
    }
    if (evidenceIds) ids = chipIds ?? evidenceIds;
    output += match[0];
  }
  closeSection();
  return output + source.slice(last);
}

function modelRows() {
  return evidence.catalog.map((model) => {
    const efforts = model.efforts.map((effort) => `<span class="chip${effort === "xhigh" || effort === "max" ? " hot" : ""}">${effort}</span>`).join("");
    return `<tr><th scope="row"><code>${esc(model.id)}</code></th>`
      + `<td><code>${esc(model.alias)}</code></td>`
      + `<td style="min-width:9.5em">${efforts}</td>`
      + `<td class="num"><b>${number(model.inputLimit)}</b></td></tr>`;
  }).join("");
}

function counts() {
  return Object.fromEntries(Object.keys(STATUSES).map((status) => [status, evidence.checks.filter((check) => check.status === status).length]));
}

function checksSummary() {
  const total = counts();
  return `<div class="stat ok"><b>${total.tested}</b><span>직접 확인한 항목</span></div>`
    + `<div class="stat"><b>${total.doc}</b><span>공식 문서로 확인한 항목</span></div>`
    + `<div class="stat bad"><b>${total.untested}</b><span>확인하지 못한 항목</span></div>`
    + `<div class="stat"><b>${esc(evidence.verifiedOn)}</b><span>검증일</span></div>`;
}

// What was not tested, as plain lines. A finished page has no other list of checks: the rest is in evidence.json.
function untestedList() {
  const lines = evidence.checks.filter((check) => check.status === "untested").map((check) => `<li><b>${esc(check.area)}</b> — ${inline(check.text)}</li>`);
  return `<ul class="plain">${lines.join("")}</ul>`;
}

const environment = evidence.environment;

const replacements = {
  "verify-date": () => evidence.verifiedOn,
  "claude-version": () => environment.claudeCode,
  "litellm-version": () => environment.litellm,
  "sdk-package": () => environment.copilotSdkPackage,
  "sdk-version": () => environment.copilotSdk,
  "runtime-version": () => environment.copilotRuntime,
  "node-version": () => environment.node,
  "postgres-version": () => environment.postgres,
  workstation: () => environment.workstation,
  "linux-vm": () => environment.linuxVm,
  "linux-node-version": () => environment.linuxNode,
  "docker-version": () => environment.docker,
  "litellm-image-version": () => environment.litellmImage,
  "source-commit": () => environment.sourceCommit.slice(0, 7),
  "source-commit-full": () => environment.sourceCommit,
  "base-commit": () => environment.baseCommit.slice(0, 7),
  "src-url": () => `${REPO_WEB}/blob/${environment.sourceCommit}`,
  "repo-web": () => REPO_WEB,
  "repo-url": () => REPO_URL,
  "pages-url": () => PAGES_URL,
  "guide-url": () => GUIDE_URL,
  "landing-url": () => LANDING_URL,
  video: videoPanel,
  "models:rows": modelRows,
  "checks:summary": checksSummary,
  "checks:untested": untestedList,
  "count:tested": () => String(counts().tested),
  "count:doc": () => String(counts().doc),
  "count:untested": () => String(counts().untested),
  "count:pending": () => String(counts().pending),
  "draft:banner": () => draftBanner,
};

validateEvidence();
validateMedia();

let html = applyChips(template);

const markers = [...html.matchAll(TBD_MARKER)].map((match) => match[1]);
const checkIds = new Set(evidence.checks.map((check) => check.id));
for (const id of new Set(markers)) {
  if (!checkIds.has(id)) throw new Error(`${TEMPLATE}: ⟦TBD:${id}⟧ names no check of ${EVIDENCE}`);
}
if (markers.length) problem(`${markers.length} ⟦TBD:…⟧ marker(s) in the template: ${[...new Set(markers)].join(", ")}`);

html = html.replace(/\{\{img:([a-z0-9-]+)\}\}/g, (_, name) => {
  const file = path.join(ROOT, SHOTS, `${name}.webp`);
  if (!fs.existsSync(file)) throw new Error(`Missing screen capture: ${path.relative(ROOT, file)}`);
  return dataUri(file, "image/webp");
});
const unresolved = [...new Set([...html.matchAll(/\{\{([a-z0-9:-]+)\}\}/g)].map((match) => match[1]).filter((key) => !(key in replacements)))];
if (unresolved.length) problem(`unresolved placeholder(s) in ${TEMPLATE}: ${unresolved.map((key) => `{{${key}}}`).join(", ")}`);

const draftBanner = problems.length
  ? `<div class="draft"><b>초안입니다 — 아직 끝나지 않은 내용이 남아 있습니다.</b> 본문의 TBD 표시와 “확인 중” 항목이 모두 사라질 때까지 고객에게 배포하지 마세요.</div>`
  : "";
html = html.replace(/\{\{([a-z0-9:-]+)\}\}/g, (match, key) => (key in replacements ? replacements[key]() : match));
// A marker that arrived through the evidence file or the media file counts as well.
const leftover = [...html.matchAll(TBD_MARKER)].length - markers.length;
if (leftover > 0) problem(`${leftover} ⟦TBD:…⟧ marker(s) came in through ${EVIDENCE} or ${MEDIA}`);

if (problems.length && !allowTbd) {
  console.error(`The guide is a draft; nothing was written. Fix these, or build a draft with --allow-tbd:\n${problems.map((message) => `  - ${message}`).join("\n")}`);
  process.exit(1);
}

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, html);
console.log(`${path.relative(ROOT, outFile) || OUTPUT}  ${(Buffer.byteLength(html) / 1e6).toFixed(2)} MB`);
if (problems.length) console.warn(`DRAFT (--allow-tbd):\n${problems.map((message) => `  - ${message}`).join("\n")}`);

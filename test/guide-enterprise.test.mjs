import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { resolveCopilotModel, sdkContextOptionsFor } from "../src/model-map.mjs";

// The customer guide (docs/hands-on/enterprise/guide-enterprise.html) is built by scripts/build-enterprise-guide.mjs from
// guide/enterprise/template.html and evidence.json. While it is a draft (a `pending` check, a ⟦TBD:…⟧ marker, placeholder
// video chapters) it is built with --allow-tbd, and the two RELEASE GATE tests at the end fail on purpose until it is done.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), "utf8");
const GUIDE = "docs/hands-on/enterprise/guide-enterprise.html";
const LANDING = "docs/hands-on/enterprise/index.html";
const VIDEO = "docs/hands-on/enterprise/guide-enterprise.mp4";
const BUILDER = "scripts/build-enterprise-guide.mjs";
const SHOTS = "guide/enterprise/shots";
const PAGES = "https://junwoojeong100.github.io/cc-mscp-sdk-v2/";
const evidence = JSON.parse(read("guide/enterprise/evidence.json"));
const media = JSON.parse(read("guide/enterprise/media.json"));
const template = read("guide/enterprise/template.html");
const built = fs.existsSync(path.join(ROOT, GUIDE));
const skip = built ? false : `${GUIDE} is not built yet: run \`npm run guide:enterprise\``;
const [html, landing] = [built ? read(GUIDE) : "", read(LANDING)];
const isDraft = evidence.checks.some((check) => check.status === "pending") || /⟦TBD:/.test(template) || Boolean(media._todo);

const strip = (markup) => markup.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ");
const section = (id) => html.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))[0];
const codeBlocks = () => [...html.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)]
  .map((match) => match[1].replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
const build = (args) => spawnSync(process.execPath, [path.join(ROOT, BUILDER), ...args], { encoding: "utf8" });
const git = (args) => spawnSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const gitAvailable = git(["rev-parse", "--is-inside-work-tree"]).status === 0;
const COMMIT = evidence.environment.sourceCommit;
const skipPinned = gitAvailable && git(["cat-file", "-e", `${COMMIT}^{commit}`]).status === 0 ? false : `commit ${COMMIT} is not in this clone (shallow?)`;
const pinned = (file) => {
  const shown = git(["show", `${COMMIT}:${file}`]);
  return shown.status === 0 ? shown.stdout : null;
};

const ORDER = ["video", "summary", "start", "arch", "models", "s1", "existing", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9", "s10", "trouble", "ops", "verified", "refs"];
const STEPS = ORDER.filter((id) => /^s\d+$|^existing$/.test(id));
const COVERED = Object.freeze({
  "gemini-4-carbon": "ghcp-gemini-4-carbon", "gemini-4-hydrogen": "ghcp-gemini-4-hydrogen", "gemini-4-neon": "ghcp-gemini-4-neon",
  "claude-sonnet-5.5": "ghcp-claude-sonnet-5.5", "claude-haiku-5.5": "ghcp-claude-haiku-5.5",
  "gpt-6.2-sol": "ghcp-gpt-6.2-sol", "gpt-6.1-terra": "ghcp-gpt-6.1-terra", "gpt-6-luna": "ghcp-gpt-6-luna",
});

test("enterprise guide: the committed page is what the build makes, and a draft is only built with --allow-tbd", { skip }, () => {
  // Scratch space lives under node_modules/.cache (ignored by git), never in the system temp directory.
  fs.mkdirSync(path.join(ROOT, "node_modules", ".cache"), { recursive: true });
  const dir = fs.mkdtempSync(path.join(ROOT, "node_modules", ".cache", "guide-enterprise-"));
  try {
    const out = path.join(dir, "guide-enterprise.html");
    const result = build(["--out", out, ...(isDraft ? ["--allow-tbd"] : [])]);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(fs.readFileSync(out, "utf8") === html, `${GUIDE} is out of date: run npm run guide:enterprise${isDraft ? " -- --allow-tbd" : ""} and commit the result`);
    if (isDraft) {
      fs.rmSync(out);
      assert.match(build(["--out", out]).stderr, /draft/);
      assert.ok(!fs.existsSync(out), "nothing is written when the guide is a draft");
    }
    assert.notEqual(build(["--no-such-option"]).status, 0, "an unknown option is an error");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("enterprise guide: one Korean page, nothing left to fill in, nothing loaded from the network", { skip }, () => {
  assert.equal((html.match(/<html\b/g) ?? []).length, 1);
  assert.match(html, /<html lang="ko">/);
  assert.deepEqual(html.match(/\{\{[a-z0-9:-]+\}\}/g) ?? [], [], "an unresolved {{placeholder}} is left");
  assert.ok(!/\bundefined\b|\bNaN\b|\[object Object\]/.test(strip(html)), "a value that was never filled in reached the page");
  assert.ok(!/<script[^>]+\bsrc=|<link[^>]+rel=["']?stylesheet|<img[^>]+src=["']https?:|url\(["']?https?:|@import/i.test(html), "something is loaded from the network");
  for (const [, inner] of html.matchAll(/<span class="fill">([\s\S]*?)<\/span>/g)) assert.match(inner, /^&lt;[^<>]+&gt;$/, `a value to fill in must read <…>: ${inner}`);
});

test("enterprise guide: inline tags are balanced, because an unclosed <code> or <b> restyles everything after it", { skip }, () => {
  const inline = new Set(["a", "b", "code", "em", "i", "small", "strong", "span", "sup", "kbd", "u", "time", "label"]);
  const voids = new Set(["meta", "link", "br", "hr", "img", "input", "source", "path", "rect", "circle", "line", "use", "polyline", "polygon", "stop"]);
  const body = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, "");
  const stack = [];
  const problems = [];
  for (const [, closing, name, selfClosing] of body.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g)) {
    const tag = name.toLowerCase();
    if (voids.has(tag) || selfClosing) continue;
    if (!closing) { stack.push(tag); continue; }
    const at = stack.lastIndexOf(tag);
    if (at === -1) { problems.push(`stray </${tag}>`); continue; }
    for (const skipped of stack.splice(at).slice(1)) if (inline.has(skipped)) problems.push(`<${skipped}> is not closed before </${tag}>`);
  }
  assert.deepEqual([...problems, ...stack.filter((tag) => inline.has(tag)).map((tag) => `<${tag}> is open at the end`)], []);
});

test("enterprise guide: sections come in the order the customer follows them, ids are unique and every in-page link has a target", { skip }, () => {
  assert.deepEqual([...html.matchAll(/<section id="([^"]+)"/g)].map((match) => match[1]), ORDER);
  const toc = html.match(/<nav class="toc"[\s\S]*?<\/nav>/)[0];
  for (const id of ORDER) assert.ok(toc.includes(`href="#${id}"`), `the table of contents lacks #${id}`);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, `duplicate ids: ${ids.filter((id, index) => ids.indexOf(id) !== index)}`);
  for (const [, anchor] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(anchor), `#${anchor} has no target`);
});

test("enterprise guide: every step has the same skeleton and one status chip in its title", { skip }, () => {
  const skeleton = [[/<p class="meta">.*<b>담당<\/b>/, "who does it"], [/<p class="aim"><b>목표<\/b>/, "the goal"], [/<h3 class="sk"[^>]*>작업<\/h3>/, "the task list"],
    [/<h3 class="sk"[^>]*>명령 · 값<\/h3>/, "the commands"], [/class="callout ok"><b class="t">이렇게 보이면 성공/, "what success looks like"], [/class="callout warn"><b class="t">안 되면/, "what to do when it fails"]];
  for (const id of STEPS) {
    const step = section(id);
    for (const [pattern, what] of skeleton) assert.match(step, pattern, `${id}: ${what}`);
    assert.equal((step.match(/<h2>[\s\S]*?<\/h2>/)[0].match(/class="pill (ok|tip|bad) level"/g) ?? []).length, 1, `${id}: exactly one chip in the title`);
    assert.ok((step.match(/class="callout bad"/g) ?? []).length <= 1, `${id}: at most one red box`);
  }
});

test("enterprise guide: every chip is the weakest evidence it names, a TBD marker names a pending check, and no check backs nothing", { skip }, () => {
  const status = new Map(evidence.checks.map((check) => [check.id, check.status]));
  let ids = [];
  let current = { id: "", named: [], shown: new Set() };
  const closeSection = () => { for (const id of current.named) assert.ok(current.shown.has(id), `section ${current.id} names ${id} in data-evidence, but none of its chips shows it`); };
  const idsOf = (tag, name) => tag.match(new RegExp(`\\sdata-${name}="([^"]+)"`))?.[1].trim().split(/\s+/);
  for (const match of html.matchAll(/<section\b[^<>]*>|<[a-z][a-z0-9]*\b[^<>]*\sdata-(?:evidence|chip)="[^"]*"[^<>]*>|<span class="pill (ok|tip|bad) level" title="근거 (\d+)개 중 직접 확인 (\d+)개">([^<]+)<\/span>/g)) {
    if (match[1]) {
      ids.forEach((id) => current.shown.add(id));
      const levels = ids.map((id) => status.get(id));
      const weakest = levels.some((level) => level === "untested" || level === "pending") ? ["bad", "미검증"] : levels.includes("doc") ? ["tip", "공식 문서"] : ["ok", "직접 확인"];
      assert.deepEqual([match[1], match[4]], weakest, `a chip names ${ids}`);
      assert.deepEqual([Number(match[2]), Number(match[3])], [ids.length, levels.filter((level) => level === "tested").length], `the chip title counts ${ids}`);
      continue;
    }
    const [evidenceIds, chipIds] = [idsOf(match[0], "evidence"), idsOf(match[0], "chip")];
    for (const id of [...(evidenceIds ?? []), ...(chipIds ?? [])]) assert.ok(status.has(id), `${id} is no check of the evidence file`);
    for (const id of chipIds ?? []) assert.ok(evidenceIds?.includes(id), `data-chip names ${id}, which data-evidence does not`);
    if (match[0].startsWith("<section")) {
      closeSection();
      current = { id: match[0].match(/\sid="([^"]+)"/)[1], named: evidenceIds ?? [], shown: new Set() };
      ids = [];
    }
    if (evidenceIds) ids = chipIds ?? evidenceIds;
  }
  closeSection();
  assert.equal((html.match(/class="pill (ok|tip|bad) level"/g) ?? []).length, (template.match(/\{\{chip\}\}/g) ?? []).length, "every {{chip}} becomes one chip");
  const marked = new Set([...template.matchAll(/⟦TBD:([a-z0-9-]+)⟧/g)].map((match) => match[1]));
  for (const id of marked) assert.equal(status.get(id), "pending", `⟦TBD:${id}⟧ must name a pending check`);
  for (const check of evidence.checks.filter((entry) => entry.status === "pending")) assert.ok(marked.has(check.id), `${check.id} is pending but no sentence waits for it`);
  const referenced = new Set([...template.matchAll(/data-evidence="([^"]+)"/g)].flatMap((match) => match[1].trim().split(/\s+/)));
  for (const check of evidence.checks) assert.ok(referenced.has(check.id) || check.status === "untested", `${check.id} backs no sentence of the guide: delete it`);
});

test("enterprise guide: the page shows the verification date, the versions and the counts of the evidence file", { skip }, () => {
  const { environment: env, verifiedOn, checks } = evidence;
  for (const value of [verifiedOn, env.litellm, env.claudeCode, env.copilotSdk, env.linuxVm, env.docker, COMMIT.slice(0, 7), env.baseCommit.slice(0, 7)]) assert.ok(html.includes(value), `the page never says ${value}`);
  const count = (status) => checks.filter((check) => check.status === status).length;
  assert.ok(html.includes(`직접 확인 ${count("tested")}항목`) && html.includes(`<b>${count("untested")}</b><span>확인하지 못한 항목`), "the hero badge and the verification section show the counts");
});

test("enterprise guide: the video chapters point at sections, ascend from 0, and each has a button", { skip }, () => {
  assert.equal(media.file, "guide-enterprise.mp4");
  assert.match(html, /<video id="guideVideo" controls preload="metadata" playsinline/);
  media.chapters.forEach((chapter, index) => {
    assert.ok(index === 0 ? chapter.t === 0 : chapter.t > media.chapters[index - 1].t, `chapter ${index} starts at ${chapter.t}`);
    assert.ok(chapter.label.trim() && ORDER.includes(chapter.target), `chapter ${index} needs a label and a target section`);
    assert.ok(html.includes(`href="#${chapter.target}"`), `the page links the section of chapter ${index}`);
  });
  assert.equal((html.match(/<button type="button" data-t="/g) ?? []).length, media.chapters.length, "a button per chapter");
});

test("enterprise guide: the fourteen captures are embedded once each, numbered in order, and their red markers run ①, ②, …", { skip }, () => {
  const used = [...template.matchAll(/\{\{img:([a-z0-9-]+)\}\}/g)].map((match) => match[1]);
  const files = fs.readdirSync(path.join(ROOT, SHOTS)).filter((name) => name.endsWith(".webp")).map((name) => name.replace(/\.webp$/, ""));
  assert.equal(used.length, 14);
  assert.deepEqual([...used].sort(), files.sort(), `every capture in ${SHOTS}/ is used once, and every {{img:…}} has its file`);
  const figures = [...html.replace(/<dialog id="zoom">[\s\S]*?<\/dialog>/, "").matchAll(/<figure class="shot[^"]*">([\s\S]*?)<\/figure>/g)].map((match) => match[1]);
  assert.equal(figures.length, 14);
  const marks = (markup) => [...new Set([...markup.matchAll(/<span class="mk">(.)<\/span>/g)].map((match) => match[1]))];
  figures.forEach((figure, index) => {
    assert.match(figure, /<img src="data:image\/webp;base64,[A-Za-z0-9+/=]{200,}" alt="[^"]{10,}"/, `figure ${index + 1}: a WebP with alt text`);
    assert.ok(figure.includes(`<figcaption><b>그림 ${index + 1}</b>`), `figure ${index + 1} is captioned 그림 ${index + 1}`);
    assert.equal(marks(figure).join(""), "①②③④⑤⑥".slice(0, marks(figure).length), `figure ${index + 1}: markers start at ① and have no gap`);
  });
  const rows = [...section("s7").matchAll(/<td class="mk">(.)<\/td>/g)].map((match) => match[1]);
  assert.deepEqual(rows, marks(figures[5]), "the table rows under 그림 6 carry the same numbers as the figure");
});

test("enterprise guide: it covers exactly the eight models, in the table and in every list the customer copies", { skip }, () => {
  assert.deepEqual(Object.fromEntries(evidence.catalog.map((model) => [model.id, model.alias])), COVERED);
  const rows = [...section("models").matchAll(/<tr><th scope="row"><code>([^<]+)<\/code><\/th><td><code>([^<]+)<\/code><\/td><td[^>]*>([\s\S]*?)<\/td><td class="num"><b>([\d,]+)<\/b><\/td><\/tr>/g)];
  assert.equal(rows.length, evidence.catalog.length);
  rows.forEach((row, index) => {
    const model = evidence.catalog[index];
    const efforts = [...row[3].matchAll(/>([a-z]+)<\/span>/g)].map((match) => match[1]);
    assert.deepEqual([row[1], row[2], efforts, row[4]], [model.id, model.alias, model.efforts, model.inputLimit.toLocaleString("en-US")]);
  });
  const blocks = codeBlocks();
  const aliases = Object.values(COVERED);
  for (const [what, marker, names] of [["the STEP 5 loop", "for m in gemini-4-carbon", Object.keys(COVERED)], ["the key request", "/key/generate", aliases],
    ["the STEP 10 loop", "x-claude-code-session-id: e2e-", aliases], ["the Claude Code loop", "--output-format json 2>/dev/null", aliases]]) {
    const block = blocks.find((candidate) => candidate.includes(marker));
    assert.ok(block, `no code block for ${what}`);
    for (const name of names) assert.ok(block.includes(name), `${what} does not list ${name}`);
  }
  const settings = JSON.parse(blocks.find((block) => block.includes('"availableModels"')));
  assert.deepEqual([...settings.availableModels].sort(), [...aliases].sort());
  assert.deepEqual(settings.modelPicker.options.map((option) => option.model).sort(), [...aliases].sort());
  assert.deepEqual(Object.keys(settings.modelSettings).sort(), aliases.filter((alias) => alias.includes("gemini")).sort(), "only the Gemini aliases get a default effort");
  assert.equal(settings.env.ANTHROPIC_MODEL, COVERED["claude-sonnet-5.5"]);
  assert.equal(settings.env.CLAUDE_CODE_SUBAGENT_MODEL, COVERED["claude-haiku-5.5"]);
  assert.ok(Object.values(settings.env).every((value) => typeof value === "string"), "Claude Code env values are strings");
  assert.deepEqual(JSON.parse(blocks.find((block) => block.includes('"supports_adaptive_thinking"'))), { mode: "chat", supports_reasoning: true, supports_adaptive_thinking: true }, "both flags, or LiteLLM drops the effort");
  const registration = section("s7").match(/<thead><tr><th>Public Model Name \(별칭\)<\/th>[\s\S]*?<\/table>/)[0];
  for (const [id, alias] of Object.entries(COVERED)) {
    const row = registration.match(new RegExp(`<code>${alias}</code></th><td><code>${id}</code></td><td>([\\s\\S]*?)</td>`));
    assert.ok(row, `${alias} is registered with ${id}`);
    assert.equal(row[1].includes("Gemini JSON"), id.startsWith("gemini-"), `${id}: only Gemini carries the Model Info`);
  }
});

test("enterprise guide: the compaction window stays below the lowest limit, and the source agrees with the model rules the guide states", () => {
  const settings = JSON.parse(codeBlocks().find((block) => block.includes('"availableModels"')));
  const window = Number(settings.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW);
  const lowest = Math.min(...evidence.catalog.map((model) => model.inputLimit));
  assert.equal(window, 180_000);
  assert.equal(lowest, 872_000, "the lowest input limit of the eight models");
  assert.ok(window - 33_000 < 0.8 * lowest, "Claude Code compacts before the bridge refuses a continued session (80% of the lowest limit)");
  assert.ok(html.includes((0.8 * lowest).toLocaleString("en-US")), "STEP 9 states the refusal point of the lowest limit");
  const available = ["auto", "claude-sonnet-5.5", "claude-haiku-5.5", "claude-sonnet-5", "gpt-6.2-sol", "gemini-4-hydrogen"];
  const resolve = (requested) => resolveCopilotModel({ requested, availableIds: available, preferredModel: "claude-sonnet-5" });
  for (const unknown of ["claude-opus-4-5", "foo-bar", "gemini-9-nonexistent"]) assert.throws(() => resolve(unknown), /unavailable/, `${unknown} is refused, not answered by another model`);
  const tier = (id) => sdkContextOptionsFor({ id, capabilities: { limits: { max_context_window_tokens: 1_000_000, max_prompt_tokens: 872_000, max_output_tokens: 128_000 } } }).contextTier;
  assert.deepEqual(evidence.catalog.filter((model) => tier(model.id) === "long_context").map((model) => model.id),
    ["gemini-4-carbon", "gemini-4-neon", "claude-sonnet-5.5", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-6-luna"], "the six models that ask for the long-context tier; hydrogen and haiku-5.5 reach 983,040 and 872,000 on the default tier");
});

test("enterprise guide: the variables, log events and exit behaviour it names are the bridge's", () => {
  const sources = fs.readdirSync(path.join(ROOT, "src")).filter((name) => name.endsWith(".mjs")).map((name) => read("src", name)).join("\n");
  for (const name of ["BRIDGE_API_KEY", "HOST", "PORT", "COPILOT_HOME", "LOG_LEVEL", "ALLOW_NON_LOOPBACK", "BRIDGE_ALLOW_UNAUTHENTICATED", "GH_TOKEN", "GITHUB_TOKEN"]) {
    assert.match(template, new RegExp(`\\b${name}\\b`), `the guide no longer mentions ${name}`);
    assert.ok(sources.includes(name), `${name} is not read by the bridge`);
  }
  const logged = new Set([...sources.matchAll(/event: "(bridge\.[a-z_]+)"/g)].map((match) => match[1]));
  const named = [...template.matchAll(/\bbridge\.(?:[a-z]+(?:_[a-z]+)+|started)\b/g)].map((match) => match[0]);
  assert.ok(named.includes("bridge.started") && named.includes("bridge.turn_completed"));
  for (const event of named) assert.ok(logged.has(event), `the guide names ${event}, which the bridge never logs`);
  assert.match(sources, /process\.env\.GHCP_MODEL \|\| "claude-sonnet-5"/, "the preferredModel the health output shows");
  assert.match(read("src/server.mjs").match(/async function shutdown\(\) \{[\s\S]*?\n\}/)[0], /process\.exit\(0\)/, "SIGTERM ends the bridge with code 0, so the unit needs Restart=always");
});

test("enterprise guide: the pinned commit is in this history, so a customer's clone can check it out (a squash or rebase merge would drop it)", { skip: skipPinned }, () => {
  assert.equal(git(["merge-base", "--is-ancestor", COMMIT, "HEAD"]).status, 0, `${COMMIT} is not an ancestor of HEAD: pin the merged commit in guide/enterprise/evidence.json and rebuild`);
  assert.equal(git(["merge-base", "--is-ancestor", evidence.environment.baseCommit, COMMIT]).status, 0, "the tested base commit is an ancestor of the pinned commit");
  const changed = git(["diff", "--name-only", evidence.environment.baseCommit, COMMIT, "--", "src"]).stdout.trim();
  assert.equal(changed, "src/model-map.mjs", "the pinned commit differs from the base commit only in the model limits");
});

test("enterprise guide: every link into the source names the line the text is about, at the pinned commit", { skip: skipPinned }, () => {
  const expected = { "package.json#L8": "20.19.0", "src/model-map.mjs#L52": "MODEL_CONTEXT_WINDOW_TOKENS", "src/server.mjs#L96": "ALLOW_NON_LOOPBACK", "src/server.mjs#L461": "bridge.turn_completed", "src/server.mjs#L540": "async function shutdown" };
  const links = [...template.matchAll(/\{\{src-url\}\}\/([A-Za-z0-9_./-]+?)#L(\d+)"/g)];
  assert.deepEqual(links.map((match) => `${match[1]}#L${match[2]}`).sort(), Object.keys(expected).sort(), "say what each linked line must contain");
  for (const [, file, line] of links) {
    const lines = pinned(file)?.split("\n");
    assert.ok(lines, `${file} does not exist at ${COMMIT}`);
    assert.ok(lines.slice(Number(line) - 1, Number(line) + 4).join("\n").includes(expected[`${file}#L${line}`]), `${file}#L${line} no longer shows "${expected[`${file}#L${line}`]}"`);
  }
  for (const [file, heading] of [["docs/LITELLM.md", "Add the Bridge to an Existing LiteLLM"], ["docs/LITELLM_KO.md", "기존 LiteLLM에 브리지 추가"]]) {
    assert.match(pinned(file), new RegExp(`^#{1,6}\\s+${heading}\\s*$`, "m"), `${file} has no section "${heading}" at ${COMMIT}`);
    assert.ok(template.includes(`{{src-url}}/${file}#`), `the guide links ${file}`);
  }
});

test("enterprise guide: no command overwrites a production file, restarts LiteLLM, opens the bridge to the network or carries a credential", { skip }, () => {
  const blocks = codeBlocks();
  assert.ok(blocks.length > 25, `only ${blocks.length} code blocks`);
  const forbidden = [
    [/\brm\s+-[a-zA-Z]*[rR][a-zA-Z]*\s+(?!\/opt\/copilot-bridge\/app\/node_modules\/@microsoft\/copilot-sdk-linuxmusl-)/, "a recursive delete (only the unused musl runtime of the bridge's own node_modules may go)"],
    [/\bsystemctl\s+(restart|stop|reload|disable|kill)\s+(?!copilot-bridge\b)\S+/, "a service other than copilot-bridge is restarted or stopped"],
    [/\bdocker\s+(compose\s+)?(down|restart|rm|stop|kill)\b/, "a container is stopped or removed"],
    [/\bBRIDGE_ALLOW_UNAUTHENTICATED\b/, "the bridge is opened without a key"],
    [/>\s*\/(etc|opt|var)\//, "a file is overwritten by a redirect"],
    [/\bsed\s+-i\b(?![^\n]*\/etc\/copilot-bridge\/bridge\.env)/, "a file other than the bridge's own environment file is edited in place"],
    [/\bcurl\b[^\n]*\s(-k|--insecure)\b/, "TLS verification is switched off"],
    [/\bchmod\s+(-R\s+)?[0-7][0-7][2367]\b/, "a world-writable mode"],
    [/\|\s*(sudo\s+)?(ba|z)?sh\b/, "a download is piped into a shell"],
    [/\bsk-[A-Za-z0-9]{8,}|\bgh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}/, "something that looks like a real credential"],
    [/\bread\s+-[a-zA-Z]*[sp]\b/, "a bash-only read option (-s, -p): the variable stays empty in zsh"],
    [/\bexport\s+LITELLM_MASTER_KEY\b|-H\s+"[^"\n]*\$\{?LITELLM_MASTER_KEY/, "the master key is exported or is a command-line argument that ps shows"],
    [/^Restart=on-failure\s*$/m, "a unit that does not restart a bridge that exits cleanly on SIGTERM"],
    [/Requires=docker|0\.0\.0\.0|\bextra_headers\b/, "stopping Docker would stop the bridge / the bridge listens everywhere / the API-Key-less registration"],
  ];
  for (const block of blocks) {
    for (const [pattern, meaning] of forbidden) assert.ok(!pattern.test(block), `${meaning}: ${block.split("\n").find((line) => pattern.test(line))}`);
  }
  const joined = blocks.join("\n");
  assert.ok(/test ! -e \/etc\/copilot-bridge\/bridge\.env/.test(joined) && /test ! -e \/etc\/systemd\/system\/copilot-bridge\.service/.test(joined) && /cp -p -n /.test(joined), "files are only created when they do not exist, and backups never overwrite");
  const unit = blocks.find((block) => block.includes("[Service]"));
  for (const line of ["Restart=always", "User=copilot-bridge", "EnvironmentFile=/etc/copilot-bridge/bridge.env", "ExecStart=${NODE_BIN} src/server.mjs", "NoNewPrivileges=true"]) assert.ok(unit.includes(`\n${line}\n`), `the unit lacks ${line}`);
  assert.ok(/HOST=127\.0\.0\.1/.test(joined), "the bridge listens on the loopback address");
  for (const prompt of ["Copilot 서비스 계정 토큰", "시험용 가상 키", "LiteLLM 관리자 키", "발급받은 LiteLLM 가상 키", "LiteLLM 마스터 키"]) {
    assert.match(joined, new RegExp(`printf '${prompt}: '; stty -echo; IFS= read -r \\w+; stty echo; echo`), `${prompt} is typed at a hidden prompt`);
  }
  assert.ok(!/\bsk-[A-Za-z0-9]{20,}|\bgh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/.test([html, template, landing, JSON.stringify(evidence)].join("\n")), "a credential is in the page, the template or the evidence");
});

test("enterprise guide: the existing-LiteLLM section says the models are saved from the browser and what must be true; the terms box stays short", { skip }, () => {
  const existing = section("existing");
  for (const needed of ["브라우저", "Add Model", "PostgreSQL", "store_model_in_db", "/openapi.json", "/health/readiness", "/model/info", "db_model", "LITELLM_SALT_KEY", "num_retries", "default_key_generate_params", "/key/update"]) {
    assert.ok(strip(existing).includes(needed), `the section no longer says ${needed}`);
  }
  assert.ok(existing.includes('id="existing-salt"'), "the salt-key warning keeps its anchor");
  for (const row of ["LiteLLM 이 이미 운영 중이다", "모델을 설정 파일", "나는 개발자다", "LiteLLM 이 아직 없다"]) assert.ok(strip(section("start")).includes(row), `the start-here table lacks "${row}"`);
  assert.ok((html.match(/<q lang="en">/g) ?? []).length <= 3, "at most three quotations in the terms box");
  assert.ok(strip(html).includes("판단하지 않") && !/문제없습니다|보증합니다|허용되는 구성입니다|허용되는 방식입니다|문제가 없습니다/.test(strip(html)), "the guide judges nothing and promises nothing");
});

test("enterprise guide and landing page: every link resolves, and the pages link each other and the existing guides", { skip }, () => {
  assert.match(landing, /<html lang="ko">/);
  assert.ok(!/<script[^>]+\bsrc=|<link[^>]+rel=["']?stylesheet|url\(["']?https?:|@import/i.test(landing), "the landing page loads nothing from the network");
  assert.ok(landing.includes('localStorage.getItem("handson:theme")'), "the theme key of the existing guides");
  for (const word of ["LiteLLM", "브리지", "GitHub Copilot", "비공식", "약관"]) assert.ok(landing.includes(word), `the landing page says ${word}`);
  for (const href of ["guide-enterprise.html", "guide-enterprise.html#video", "guide-enterprise.html#verified", "../HANDS_ON_DIRECT_KO.html", "../HANDS_ON_LITELLM_KO.html", "../index.html"]) assert.ok(landing.includes(`href="${href}"`), `the landing page links ${href}`);
  for (const href of ["../HANDS_ON_LITELLM_KO.html", "../HANDS_ON_DIRECT_KO.html", "./"]) assert.ok(html.includes(`href="${href}"`), `the guide links ${href}`);
  for (const [page, file] of [[html, GUIDE], [landing, LANDING]]) {
    for (const [, href] of page.matchAll(/\shref="([^"]+)"/g)) {
      if (/^(https?:|mailto:|data:|#)/.test(href)) continue;
      const [target, fragment] = href.split("#");
      const resolved = path.resolve(path.dirname(path.join(ROOT, file)), decodeURIComponent(target));
      const page2 = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory() ? path.join(resolved, "index.html") : resolved;
      assert.ok(fs.existsSync(page2), `${file}: ${href} points at ${path.relative(ROOT, page2)}, which does not exist`);
      if (fragment && page2.endsWith(".html")) assert.ok(fs.readFileSync(page2, "utf8").includes(`id="${fragment}"`), `${file}: ${href} has no target`);
    }
  }
});

test("enterprise guide: the README pointers lead to pages that exist, and nothing refers to the repository it was ported from, a patch or an appendix", { skip }, () => {
  for (const name of ["README.md", "README_KO.md"]) {
    const readme = read(name);
    for (const url of [`${PAGES}enterprise/`, `${PAGES}enterprise/guide-enterprise.html`]) assert.ok(readme.includes(`(${url})`), `${name} links ${url}`);
    for (const [, url] of readme.matchAll(/\((https:\/\/junwoojeong100\.github\.io\/cc-mscp-sdk-v2\/[^)#]*)\)/g)) {
      const target = path.join(ROOT, "docs/hands-on", url.slice(PAGES.length));
      assert.ok(fs.existsSync(target.endsWith("/") ? path.join(target, "index.html") : target), `${name}: ${url} has no file under docs/hands-on`);
    }
  }
  const builder = read(BUILDER);
  assert.ok(builder.includes(PAGES) && builder.includes("https://github.com/junwoojeong100/cc-mscp-sdk-v2") && !/readFileSync\([^)]*package\.json/.test(builder), "the page's addresses are fixed in the builder");
  assert.equal(JSON.parse(read("package.json")).scripts["guide:enterprise"], "node scripts/build-enterprise-guide.mjs");
  // Assembled from parts, so that a grep for the sibling repository's name or pinned commit finds nothing in this repository.
  const leaks = new RegExp([["cc-mscp-sdk-v2", "-gemini"].join(""), ["dbca", "149"].join(""), "GHCP_FAMILY_FALLBACK", "claude-gemini", "examples/enterprise", "\\.patch\\b", "패치", "부록", "약 500", "500명", "about 500"].join("|"));
  for (const [file, content] of Object.entries({ [GUIDE]: html, [LANDING]: landing, template, evidence: JSON.stringify(evidence), media: JSON.stringify(media), [BUILDER]: builder })) {
    assert.ok(!leaks.test(content), `${file} mentions another repository, a patch, an appendix or a head count`);
  }
  for (const name of ["README.md", "README_KO.md"]) assert.ok(!/약 500|500명|about 500/.test(read(name)), `${name} states a head count`);
  assert.ok(!fs.existsSync(path.join(ROOT, "examples/enterprise")), "the guide ships no helper scripts or patches");
});

test("enterprise guide: the pages that already exist under docs/hands-on are untouched, and the new ones stay in their own folder", { skip: gitAvailable ? false : "git is not available" }, () => {
  const changed = git(["diff", "--name-only", "HEAD", "--", "docs/hands-on"]);
  assert.equal(changed.status, 0, changed.stderr);
  assert.deepEqual(changed.stdout.split("\n").filter((line) => line && !line.startsWith("docs/hands-on/enterprise/")), [], "an existing file under docs/hands-on changed");
  const added = git(["ls-files", "--others", "--exclude-standard", "--", "docs/hands-on"]);
  assert.deepEqual(added.stdout.split("\n").filter((line) => line && !line.startsWith("docs/hands-on/enterprise/")), [], "a new file under docs/hands-on outside enterprise/");
  assert.equal(git(["diff", "--quiet", "HEAD", "--", "docs/hands-on", ":(exclude)docs/hands-on/enterprise"]).status, 0, "git diff --quiet HEAD reports a change outside docs/hands-on/enterprise");
});

// RELEASE GATES. These two tests are expected to FAIL until the guide is finished; they are not skipped on purpose.
test("enterprise guide: RELEASE GATE — no `pending` check, no ⟦TBD⟧ marker, no placeholder chapter and no draft banner is left (fails until every measurement is in)", { skip }, () => {
  const pending = evidence.checks.filter((check) => check.status === "pending").map((check) => check.id);
  assert.deepEqual(pending, [], `${pending.length} check(s) are still pending`);
  assert.ok(!/⟦TBD/.test(html) && !/⟦TBD/.test(template), "a ⟦TBD:…⟧ marker is left");
  assert.ok(!media._todo, "guide/enterprise/media.json still has placeholder chapter times");
  assert.ok(!/class="draft"/.test(html), "the page still carries the draft banner");
});

test("enterprise guide: RELEASE GATE — the video the page plays is in the folder (fails until guide-enterprise.mp4 is added)", () => {
  assert.ok(fs.existsSync(path.join(ROOT, VIDEO)), `${VIDEO} is missing`);
  assert.ok(fs.statSync(path.join(ROOT, VIDEO)).size > 100_000, `${VIDEO} is too small to be a recording`);
});

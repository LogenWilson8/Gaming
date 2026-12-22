/**
 * SEND IT development protocol (rules: AGENT_GUIDE.md, settings: .github/protocol.json).
 *
 * Any agent, by hand:
 *   node scripts/protocol.mjs status                    current state, open pull requests, what you touched
 *   node scripts/protocol.mjs reconcile <PR> "<how>"    record that you settled an overlap with that PR
 * Git hooks (.githooks, any agent): pre-commit, pre-push
 * Claude Code hooks (.claude/settings.json, only where the folder is trusted): session, edit, bash, merge
 * GitHub Actions (.github/workflows/protocol.yml): pr
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { live: LIVE, subsystems: SUBSYSTEMS, state: STATE } = JSON.parse(readFileSync(join(ROOT, '.github/protocol.json'), 'utf8'));
const run = (cmd, args, timeout = 8000) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const attempt = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
const git = (...args) => attempt(() => run('git', args), '');
const lines = (s) => s.split('\n').filter(Boolean);

const isDoc = (file) => file.endsWith('.md');
const subsystemOf = (file) => SUBSYSTEMS.find((s) => s.paths.some((p) => file.startsWith(p)));
const subsystemsOf = (files) => [...new Set(files.filter((f) => !isDoc(f)).map((f) => subsystemOf(f).name))];
const branch = () => git('branch', '--show-current');

// ---------------------------------------------------------------- GitHub
function api(path) {
  const slug = process.env.GITHUB_REPOSITORY ?? git('remote', 'get-url', 'origin').match(/([^/:]+\/[^/]+?)(?:\.git)?$/)?.[1];
  const get = `repos/${slug}/${path}`;
  return JSON.parse(attempt(() => run('gh', ['api', get]), null) ?? run('curl', ['-sfL', '-m', '8', `https://api.github.com/${get}`]));
}
function prFiles(number) {
  const files = [];
  for (let page = 1, got = 100; got === 100; page++) {
    const batch = api(`pulls/${number}/files?per_page=100&page=${page}`);
    files.push(...batch.map((f) => f.filename));
    got = batch.length;
  }
  return files;
}
const openPrs = () => api('pulls?state=open&per_page=100').map((p) => ({ number: p.number, title: p.title, branch: p.head.ref, subsystems: subsystemsOf(prFiles(p.number)) }));

/** Notes kept inside .git: never committed, gone with the clone. */
const notePath = (name) => join(resolve(ROOT, git('rev-parse', '--git-common-dir') || '.git'), `send-it-${name}.json`);
const readNote = (name, fallback) => attempt(() => JSON.parse(readFileSync(notePath(name), 'utf8')), fallback);
/** Open pull requests, at most 5 minutes old. Null when GitHub can't be reached. */
function cachedPrs(fresh = false) {
  const note = readNote('open-prs', null);
  if (!fresh && note && Date.now() - note.at < 300_000) return note.prs;
  const prs = attempt(openPrs, null);
  attempt(() => writeFileSync(notePath('open-prs'), JSON.stringify({ at: Date.now(), prs })), null);
  return prs;
}

// ---------------------------------------------------------------- GAME_STATE.md
/** Problems with the text of GAME_STATE.md: exactly these bullets, in this order, all filled in. */
function stateProblems(text) {
  const bullets = text.split('\n').filter((l) => /^\s*[-*] /.test(l));
  const problems = [];
  if (bullets.length !== STATE.length) problems.push(`GAME_STATE.md needs exactly ${STATE.length} bullets, found ${bullets.length}.`);
  STATE.forEach((label, i) => {
    if (!bullets[i]?.startsWith(`- **${label}:** `) || bullets[i].length < label.length + 10) problems.push(`GAME_STATE.md bullet ${i + 1} must be "- **${label}:** ..." and filled in.`);
  });
  if (!/\b[0-9a-f]{7,40}\b/.test(bulletText(text, 'Commit'))) problems.push('The Commit bullet in GAME_STATE.md must name the commit you built on.');
  if (text.length > 4000) problems.push(`GAME_STATE.md is ${text.length} characters. Keep it under 4000 and put details in docs/GAME_DETAILS.md.`);
  return problems;
}
const bulletText = (text, label) => text.split('\n').find((l) => l.startsWith(`- **${label}:** `)) ?? '';

/** Files changed on this branch since it left the live branch, committed or not. */
function changedFiles() {
  const base = git('merge-base', 'HEAD', `origin/${LIVE}`) || 'HEAD';
  return [...new Set([...lines(git('diff', '--name-only', base)), ...lines(git('ls-files', '--others', '--exclude-standard'))])];
}

function report(fresh) {
  git('config', 'core.hooksPath', '.githooks');
  git('fetch', '-q', 'origin', LIVE);
  const behind = Number(git('rev-list', '--count', `HEAD..origin/${LIVE}`) || 0);
  const state = git('show', `origin/${LIVE}:GAME_STATE.md`) || readFileSync(join(ROOT, 'GAME_STATE.md'), 'utf8');
  const prs = cachedPrs(fresh);
  const mine = subsystemsOf(changedFiles());
  return [
    state.trim(),
    '',
    `Checked just now: the live branch is at ${git('log', '-1', '--format=%h %s', `origin/${LIVE}`) || 'unknown (offline)'}.`,
    `You are on ${branch() || 'a detached commit'}${behind ? `, ${behind} commit(s) behind live. Merge origin/${LIVE} before you edit.` : ', up to date with live.'}`,
    mine.length ? `Subsystems changed here: ${mine.join(', ')}.` : 'Nothing changed here yet.',
    prs === null ? 'Open pull requests: could not reach GitHub. Check for overlapping work by hand.' : `Open pull requests: ${prs.length ? '' : 'none.'}`,
    ...(prs ?? []).map((p) => `  #${p.number} ${p.title} [${p.branch}]: ${p.subsystems.join(', ') || 'docs only'}`),
  ].join('\n');
}

/** Why a change to this subsystem has to wait, or null. A merge in progress is the reconciling itself. */
function overlap(name) {
  if (git('rev-parse', '-q', '--verify', 'MERGE_HEAD')) return null;
  if (subsystemsOf(lines(git('diff', '--name-only', `HEAD...origin/${LIVE}`))).includes(name)) return `The live branch has newer work on "${name}" that this branch does not have. Merge origin/${LIVE} first.`;
  const here = branch();
  const settled = readNote('reconciled', {})[here] ?? {};
  const clash = (cachedPrs() ?? []).find((p) => p.branch !== here && p.subsystems.includes(name) && !settled[p.number]);
  return clash ? `Open pull request #${clash.number} (${clash.title}) is changing "${name}" too. Read that diff first and agree how the two fit. Then run: node scripts/protocol.mjs reconcile ${clash.number} "<how they fit together>"` : null;
}

// ---------------------------------------------------------------- git hooks
function refuse(problems) {
  if (!problems.length) return;
  console.error(`Stopped by the SEND IT protocol (AGENT_GUIDE.md):\n${problems.map((p) => `- ${p}`).join('\n')}`);
  process.exit(1);
}
function preCommit() {
  const base = git('merge-base', 'HEAD', `origin/${LIVE}`) || 'HEAD';
  const files = lines(git('diff', '--cached', '--name-only', base));
  const problems = subsystemsOf(lines(git('diff', '--cached', '--name-only'))).map(overlap).filter(Boolean);
  if (files.includes('GAME_STATE.md')) problems.push(...stateProblems(git('show', ':GAME_STATE.md')));
  else if (subsystemsOf(files).length) problems.push(`Update the ${STATE.length} bullets in GAME_STATE.md in this commit. Subsystems changed: ${subsystemsOf(files).join(', ')}.`);
  refuse(problems);
}
function prePush() {
  const targets = lines(readFileSync(0, 'utf8')).map((l) => l.split(' ')[2].replace('refs/heads/', ''));
  refuse(targets.filter((t) => t === LIVE || t === 'main').map((t) => `Pushing to ${t} deploys the game. Push your own branch and open a pull request.`));
}

// ---------------------------------------------------------------- Claude Code hooks
const hookInput = () => JSON.parse(readFileSync(0, 'utf8'));
function decide(permissionDecision, permissionDecisionReason) {
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } }));
  process.exit(0);
}
function editHook() {
  const file = relative(ROOT, resolve(hookInput().tool_input?.file_path ?? '')).split(sep).join('/');
  const why = !file || file.startsWith('..') || isDoc(file) ? null : overlap(subsystemOf(file).name);
  if (why) decide('deny', why);
}

/** The simple commands in a shell line, without heredoc text (commit messages, files). */
function commands(line) {
  const code = line.replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\n|$)/g, '$3');
  return code.split(/&&|\|\||[;|\n]|\$\(|`/).map((c) => c.trim().replace(/^[({\s]+/, '').replace(/^(?:\w+=(?:"[^"]*"|'[^']*'|\S*)\s+)+/, ''));
}
function bashHook() {
  for (const command of commands(hookInput().tool_input?.command ?? '')) {
    if (/^gh\s/.test(command) && /\bpr merge\b|\/merge\b|auto_merge|\bworkflow run\b|\/dispatches\b/.test(command)) mergeHook();
    if (/^gh\s/.test(command) && /rulesets|\/protection\b/.test(command) && /(-X|--method)[ =]?["']?(POST|PUT|PATCH|DELETE)/i.test(command)) decide('ask', 'This changes the rules that protect the live branch. Logen has to approve it.');
  }
}
const mergeHook = () => decide('ask', 'This merges or deploys the live game. Logen has to approve it.');

function reconcile([number, ...note]) {
  const how = note.join(' ').trim();
  if (!/^\d+$/.test(number ?? '') || how.length < 10) throw Error('Usage: node scripts/protocol.mjs reconcile <PR number> "<how the two changes fit together>"');
  const all = readNote('reconciled', {});
  (all[branch()] ??= {})[number] = how;
  writeFileSync(notePath('reconciled'), JSON.stringify(all));
  console.log(`Recorded. Add this line to your pull request:\nReconciled with #${number}: ${how}`);
}

// ---------------------------------------------------------------- pull request check
function prProblems({ number, body, branch: head, files, others, stateText }) {
  const problems = [];
  const field = (label) => (body ?? '').replace(/<!--[\s\S]*?-->/g, '').match(new RegExp(`^[-*\\s]*\\**${label}:?\\**:?[ \\t]*(.*)$`, 'mi'))?.[1].trim() ?? '';
  const need = (label, why) => { if (field(label).length < 2) problems.push(`Fill in "${label}:" in the pull request text. ${why}`); };
  problems.push(...stateProblems(stateText));
  need('Agent', 'Who made this: Claude, Astra or Logen.');
  const touched = subsystemsOf(files);
  if (touched.length) {
    if (!files.includes('GAME_STATE.md')) problems.push('Update GAME_STATE.md in this pull request.');
    else {
      if (!bulletText(stateText, 'Branch').includes(head)) problems.push(`The Branch bullet in GAME_STATE.md must name ${head}.`);
      const missing = touched.filter((s) => !bulletText(stateText, 'Subsystem').includes(s));
      if (missing.length) problems.push(`The Subsystem bullet in GAME_STATE.md must name: ${missing.join(', ')}.`);
    }
    need('Tests', 'Which suites ran, and their results.');
    need('Browser emulation', 'What you checked in a desktop browser, or "not tested".');
    need('Real device', 'The phone and who tested it, or "not tested". Emulation does not count.');
  }
  const visual = files.filter((f) => !isDoc(f) && subsystemOf(f).visual);
  const image = /https?:\/\//;
  if (visual.length && !/^none\b.{10,}/i.test(field('Visual change')) && !(image.test(field('Before')) && image.test(field('After')))) {
    problems.push(`${visual[0]} can change how the game looks. Add a screenshot or a link to one to "Before:" and to "After:", or write "Visual change: none, because ...".`);
  }
  for (const pr of others.filter((p) => p.number < number)) {
    const shared = pr.subsystems.filter((s) => touched.includes(s));
    if (shared.length && field(`Reconciled with #${pr.number}`).length < 10) problems.push(`#${pr.number} is open and also changes ${shared.join(', ')}. Add "Reconciled with #${pr.number}: <how they fit together>".`);
  }
  return problems;
}
function prCheck() {
  const { pull_request: { number } } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const pr = api(`pulls/${number}`); // the text as it is now, also when an old run is repeated
  const statePath = join(ROOT, 'GAME_STATE.md');
  const problems = prProblems({
    number, body: pr.body, branch: pr.head.ref, files: prFiles(number),
    others: openPrs().filter((p) => p.number !== number),
    stateText: existsSync(statePath) ? readFileSync(statePath, 'utf8') : '',
  });
  for (const p of problems) console.log(`::error title=Development protocol::${p}`);
  console.log(problems.length ? `${problems.length} problem(s). See AGENT_GUIDE.md.` : 'Development protocol: all checks passed.');
  process.exitCode = problems.length ? 1 : 0;
}

const [mode, ...rest] = process.argv.slice(2);
const modes = {
  status: () => console.log(report(true)),
  session: () => console.log(`${report(true)}\n\nThis is GAME_STATE.md from the live branch. Follow AGENT_GUIDE.md, and say which subsystem you will change before you edit.`),
  'pre-commit': preCommit, 'pre-push': prePush, edit: editHook, bash: bashHook, merge: mergeHook, reconcile: () => reconcile(rest), pr: prCheck,
};
if (!modes[mode]) throw Error(`Use one of: ${Object.keys(modes).join(', ')}`);
modes[mode]();

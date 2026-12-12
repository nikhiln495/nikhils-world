// Strip-the-weight (his Dec 11 rule: every response uses it). P_VOICE is the voice every Claude call in the app starts with, so the
// rule goes there once. This checks that (1) P_VOICE holds the rule word for word, (2) every pCallClaude call site builds its system
// text from P_VOICE, (3) the system text that really goes to the proxy contains the rule, for every call that can be made from outside
// a screen, and (4) the rest of P_VOICE reads as it did.
// Run: NODE_PATH=$(npm root -g) node scripts/voice-rule-test.js
// The AI proxy is a local fake; nothing live is touched.
const fs = require('fs');
const path = require('path');
const { openPage } = require('./p1-check');

let failures = 0, passes = 0;
const ok = (cond, label) => { if (cond) { passes++; console.log('  ✓', label); } else { failures++; console.log('  ✗', label); } };

const RULE = "Before steps, name the thing (the literal task) and the weight that fits it best (sometimes two): what it means (the verdict, 'I'll never change', the doing-it-wrong alarm, having to earn it, having to do it, someone else's pace as the standard, regret, discounting progress), what's coming (the forecast, what-if chains, lost time, limits running out, being late, doubting follow-through), how much (the pile, what else you could be doing, one thing first, too many steps, pre-conditions, unclear directions, finding more work once you look, two things at once, one trip, undoing earlier effort, decisions that reopen, fear of forgetting, managing the help), people (being watched or what they'll think, being singled out, explaining yourself, owing someone, needing to repair, someone else's mood or problem, authority, doing it alone, losing your turn), body and place (the brace, tired or full or cold, leaving comfort, the gross factor, clutter or space) and during or between tasks (the crowd of thoughts, no next idea, hard to stop, restart cost, what carries over from the last task). Take that weight off first with the one change that fits it, at the size the answer allows (in a short answer, one clause); don't list every weight. Then give the first physical step.";
// The rules P_VOICE had before (Dec 11), in order, so "no other wording changed" is checked.
const OLD = [
  'Voice rules:',
  '- Literal physical steps only. No metaphors.',
  '- Never use the word "vessel".',
  '- Never call Corky an "ex" or "ex-partner".',
  '- Direct, warm, a little defiant. No toxic positivity.',
  "- Don't default to food as the fix.",
  "- Never suggest a practice that depends on another person. The one exception is Dr. Shobha's team's nightly call.",
  '- Physio and grief tapping never while he is still waking up in bed.',
];
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const sysOf = (call) => (Array.isArray(call?.system) && call.system[0] ? call.system[0].text : '');

function staticChecks() {
  console.log('\n[Voice 1. Every pCallClaude call site builds its system text from P_VOICE]');
  const sites = [];
  const re = /pCallClaude\(\s*\{/g;
  let m;
  while ((m = re.exec(HTML))) {
    if (/async function pCallClaude/.test(HTML.slice(Math.max(0, m.index - 20), m.index + 30))) continue;
    // The call's own object: up to the first line break after 400 characters, enough to hold system: (or `system,`).
    const chunk = HTML.slice(m.index, m.index + 400);
    sites.push({ at: HTML.slice(0, m.index).split('\n').length, chunk });
  }
  ok(sites.length >= 8, `found the pCallClaude call sites (${sites.length})`);
  sites.forEach(s => {
    const inline = /system:\s*`\$\{P_VOICE\}/.test(s.chunk);
    // `system,` or `system:` naming a variable: the const defined just above must start with ${P_VOICE}.
    const before = HTML.slice(Math.max(0, HTML.indexOf(s.chunk) - 1800), HTML.indexOf(s.chunk));
    const named = /\bsystem\b\s*[,}]/.test(s.chunk.slice(0, 120)) && /const system = `\$\{P_VOICE\}/.test(before.split('\n').slice(-12).join('\n'));
    ok(inline || named, `line ${s.at}: system text starts with P_VOICE`);
  });
}

async function dynamicChecks() {
  console.log('\n[Voice 2. P_VOICE holds the rule, once, and nothing else in it changed]');
  const calls = [];
  const proxy = async (body) => {
    calls.push(body);
    return { json: { id: 'msg_test', model: 'test', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ title: 'T', text: 'x', search: 's', works: 'w', question: 'q', mine: { matches: 'm', problem: null }, options: [], answer: 'a', first_step: 'f' }) }], usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } };
  };
  const ctx = await openPage({ now: '2026-12-11T09:30:00', proxy });
  const { page } = ctx;
  await page.waitForTimeout(1500);
  const voice = await page.evaluate(() => P_VOICE);
  ok(voice.split(RULE).length === 2, 'P_VOICE contains the rule word for word, once');
  const lines = voice.split('\n');
  ok(OLD.every((l, i) => lines[i] === l), 'the eight lines it had before are unchanged and in the same order');
  ok(lines.length === OLD.length + 1, 'exactly one rule was added → ' + lines.length + ' lines');

  console.log('\n[Voice 3. The system text sent to the proxy has the rule, for every call that can be made directly]');
  const run = async (label, code) => {
    const before = calls.length;
    try { await page.evaluate(code); } catch (e) { /* the answer's shape does not matter, only what was sent */ }
    const sent = calls.slice(before);
    ok(sent.length >= 1 && sent.every(c => sysOf(c).includes(RULE)), `${label}: ${sent.length} call(s), system text has the rule`);
    ok(sent.every(c => sysOf(c).startsWith('Voice rules:')), `${label}: it still starts with the voice rules`);
  };
  await run('Coach me / Stuck picks (pChoosePractices)', `pChoosePractices({ playbook: { practices: [] }, text: 'TEST words', ask: { kind: 'coach-me', words: 'TEST' }, screen: 'waking' })`);
  await run('Outside the playbook (pLookOutside)', `pLookOutside('TEST words', { entries: [] })`);
  await run('Rejuvenate (pRejuvTeach)', `pRejuvTeach({ id: 'space', label: 'Space' })`);
  await run('Left to myself, ways (pCompareTry)', `pCompareTry({ words: 'TEST', myTry: 'TEST try', of: 'stuck', screen: 'stuck', mode: 'ways' })`);
  await run('Left to myself, ask first (pCompareTry)', `pCompareTry({ words: 'TEST', myTry: 'TEST try', of: 'stuck', screen: 'stuck', mode: 'ask' })`);
  await run('Left to myself, a joy (pCompareTry)', `pCompareTry({ words: 'TEST', myTry: 'TEST try', of: 'joy', screen: 'joy', joy: true, mode: 'ways' })`);
  await run('Went wrong conversation (pCompareTry reply)', `pCompareTry({ words: 'TEST', myTry: 'TEST try', of: 'wrong', screen: 'wrong', mode: 'reply', convo: { turns: [], who: [], kind: 'try', entry: 'w_1' } })`);
  await run('Anything else sent through pCallClaude with a system text built the same way', `pCallClaude({ system: P_VOICE + '\\n\\nTEST', text: 'TEST', ask: { kind: 'test', words: 'TEST' }, screen: 'test' })`);
  ok(ctx.errors.length === 0, `no console errors${ctx.errors.length ? ' → ' + ctx.errors.join(' | ').slice(0, 400) : ''}`);
  await ctx.browser.close();
}

(async () => {
  try { staticChecks(); await dynamicChecks(); } catch (e) { failures++; console.log('  ✗ threw:', e.message.split('\n')[0]); }
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();

const { normalizeHook } = require('./core.cjs');

async function main() {
  const [source, event, url, token] = process.argv.slice(2);
  let input = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    input += chunk;
    if (input.length > 2_000_000) return;
  }
  let data = {};
  try { data = JSON.parse(input || '{}'); } catch { return; }
  if (!data || typeof data !== 'object') return;
  if (event === 'Stop' && data.stop_hook_active) return;
  if (source === 'WorkBuddy' && event === 'AskUserQuestion' && !/^(AskUserQuestion|ask_user_question)$/i.test(data.tool_name || '')) return;
  const payload = normalizeHook(source, event, data);
  if (!payload) return;
  await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(750)
  });
}

main().catch(() => {});

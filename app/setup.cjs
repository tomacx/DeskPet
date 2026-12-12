const fs = require('node:fs');
const path = require('node:path');

function makeIntegration(source, userDir, url, token) {
  const quote = value => process.platform === 'win32'
    ? '"' + value + '"'
    : "'" + value.replaceAll("'", "'\\''") + "'";
  if (source === '自定义') {
    const payload = { source, kind: 'approval', detail: '等待确认', session: 'example' };
    if (process.platform === 'win32') {
      return "Invoke-RestMethod -Method Post -Uri '" + url + "' -Headers @{Authorization='Bearer " + token
        + "'} -ContentType 'application/json; charset=utf-8' -Body '" + JSON.stringify(payload) + "'";
    }
    return 'curl -fsS -X POST ' + quote(url) + ' -H ' + quote('Authorization: Bearer ' + token) +
      ' -H ' + quote('Content-Type: application/json') + ' --data ' + quote(JSON.stringify(payload));
  }
  const dir = path.join(userDir, 'integrations');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (source === 'DeepSeek') {
    const plugin = path.join(dir, 'deepseek-deskpet.mjs');
    const sourceCode = fs.readFileSync(path.join(__dirname, 'deepseek.mjs'), 'utf8');
    fs.writeFileSync(plugin, sourceCode.replace('/* CONFIG */', 'const settings = ' + JSON.stringify({ url, token }) + ';'), { mode: 0o600 });
    return '- insert:\n    - id: deskpet-events\n      name: ' + JSON.stringify(plugin.replaceAll('\\', '/')) + '\n';
  }
  const legacy = source === 'WorkBuddy Legacy';
  if (legacy) source = 'WorkBuddy';
  if (!['Codex', 'WorkBuddy'].includes(source)) throw new Error('未知的 Harness');
  for (const file of ['core.cjs', 'hook.cjs']) {
    fs.copyFileSync(path.join(__dirname, file), path.join(dir, file));
  }
  function handler(event) {
    return { type: 'command', timeout: 3,
      command: 'node ' + [path.join(dir, 'hook.cjs'), source, event, url, token].map(quote).join(' ') };
  }
  const hooks = { Stop: [{ hooks: [handler('Stop')] }] };
  if (!legacy) hooks.PermissionRequest = [{ hooks: [handler('PermissionRequest')] }];
  if (source === 'WorkBuddy') {
    hooks.PreToolUse = [{ matcher: '^(AskUserQuestion|ask_user_question)$', hooks: [handler('AskUserQuestion')] }];
  }
  return JSON.stringify({ hooks }, null, 2);
}

module.exports = { makeIntegration };

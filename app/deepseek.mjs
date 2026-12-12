/* CONFIG */
export const name = 'deskpet-events';

export function apply(ctx) {
  const events = {
    'turn/end': 'done',
    'approval/asked': 'approval',
    'approval/decided': 'resolved'
  };
  ctx.on('session/event', (session, event) => {
    const kind = events[event.type];
    if (!kind || (event.type === 'turn/end' && ['failed', 'cancelled', 'aborted', 'error'].includes(event.data?.reason))) return;
    const detail = event.data?.toolName ?? event.data?.name ?? '';
    void fetch(settings.url, {
      method: 'POST', signal: AbortSignal.timeout(750),
      headers: { Authorization: 'Bearer ' + settings.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'DeepSeek', kind, session: String(session.id ?? ''), detail })
    }).catch(() => {});
  }, { global: true });
}

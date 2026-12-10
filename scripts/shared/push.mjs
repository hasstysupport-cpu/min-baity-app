// Expo Push sender for the offline scripts and the admin server.
//
// - Batches of at most 100 messages (the Expo push API limit).
// - Reads the per-ticket receipts and deletes tokens that come back as
//   DeviceNotRegistered, so dead installs stop being retried.
// - Never throws: push is best effort and must not crash the bots.

const PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const RECEIPT_URL = 'https://exp.host/--/api/v2/push/getReceipts';
const CHUNK = 100;

export function chunk(array, size) {
  const out = [];
  for (let i = 0; i < array.length; i += size) out.push(array.slice(i, i + size));
  return out;
}

export function isExpoToken(token) {
  return typeof token === 'string' && /^Expo(nent)?PushToken\[[^\]]+\]$/.test(token);
}

// tokens: string[]. Returns the list of tokens Expo says are dead.
export async function sendPush(tokens, { title, body, data = {}, sound = 'default' } = {}) {
  const valid = [...new Set((tokens || []).filter(isExpoToken))];
  if (valid.length === 0) return { sent: 0, deadTokens: [] };

  const deadTokens = [];
  let sent = 0;

  for (const group of chunk(valid, CHUNK)) {
    const messages = group.map((to) => ({
      to,
      title,
      body,
      data,
      sound,
      channelId: 'default',
      priority: 'high',
    }));

    let tickets = [];
    try {
      const response = await fetch(PUSH_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messages),
        signal: AbortSignal.timeout(15000),
      });

      if (!response.ok) {
        console.warn(`[push] Expo answered HTTP ${response.status}, skipping this batch`);
        continue;
      }

      const payload = await response.json();
      tickets = Array.isArray(payload?.data) ? payload.data : [payload?.data].filter(Boolean);
    } catch (error) {
      console.warn('[push] send failed:', error.message);
      continue;
    }

    const receiptIds = [];
    tickets.forEach((ticket, i) => {
      if (ticket?.status === 'ok' && ticket.id) {
        receiptIds.push(ticket.id);
        sent += 1;
      } else if (ticket?.details?.error === 'DeviceNotRegistered') {
        deadTokens.push(group[i]);
      } else if (ticket?.status === 'error') {
        console.warn('[push] ticket error:', ticket.message || ticket.details?.error);
      }
    });

    if (receiptIds.length > 0) {
      const fromReceipts = await readReceipts(receiptIds, group);
      deadTokens.push(...fromReceipts);
    }
  }

  return { sent, deadTokens: [...new Set(deadTokens)] };
}

async function readReceipts(receiptIds, tokensForBatch) {
  const dead = [];
  try {
    const response = await fetch(RECEIPT_URL, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: receiptIds }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return dead;

    const payload = await response.json();
    const receipts = payload?.data || {};
    for (const [id, receipt] of Object.entries(receipts)) {
      if (receipt?.status === 'error' && receipt?.details?.error === 'DeviceNotRegistered') {
        const index = receiptIds.indexOf(id);
        if (index >= 0 && tokensForBatch[index]) dead.push(tokensForBatch[index]);
      }
    }
  } catch {
    // receipts are optional; Expo retries delivery itself
  }
  return dead;
}

// Convenience: push to a set of user ids and clean up dead tokens in Supabase.
export async function pushToUsers(supabase, userIds, message) {
  const ids = [...new Set((userIds || []).filter(Boolean))];
  if (ids.length === 0) return { sent: 0, deadTokens: [] };

  const { data: rows, error } = await supabase
    .from('push_tokens')
    .select('token')
    .in('user_id', ids);

  if (error) {
    console.warn('[push] could not load tokens:', error.message);
    return { sent: 0, deadTokens: [] };
  }

  const result = await sendPush(
    (rows || []).map((row) => row.token),
    message,
  );

  if (result.deadTokens.length > 0) {
    const { error: deleteError } = await supabase
      .from('push_tokens')
      .delete()
      .in('token', result.deadTokens);
    if (deleteError) console.warn('[push] could not prune dead tokens:', deleteError.message);
  }

  return result;
}

// Push to every registered device, or only to one role.
export async function pushBroadcast(supabase, message, role = 'all') {
  let query = supabase.from('push_tokens').select('token, user_id');

  if (role !== 'all') {
    const { data: profiles, error } = await supabase
      .from('profiles')
      .select('id')
      .eq('role', role);
    if (error) throw new Error('could not load profiles: ' + error.message);
    const ids = (profiles || []).map((row) => row.id);
    if (ids.length === 0) return { sent: 0, deadTokens: [] };
    query = query.in('user_id', ids);
  }

  const { data: rows, error } = await query;
  if (error) throw new Error('could not load tokens: ' + error.message);

  const result = await sendPush(
    (rows || []).map((row) => row.token),
    message,
  );

  if (result.deadTokens.length > 0) {
    await supabase.from('push_tokens').delete().in('token', result.deadTokens);
  }

  return result;
}

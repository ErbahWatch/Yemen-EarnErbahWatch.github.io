type TaskRow = {
  title?: string | null;
  name?: string | null;
  description?: string | null;
  reward?: string | number | null;
};

function json(body: object, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, {
    status,
    headers: { ...headers, 'Cache-Control': 'no-store' },
  });
}

export const config = { path: '/api/tasks' };

export default async function handler(request: Request) {
  if (request.method !== 'GET') {
    return json({ error: 'method_not_allowed' }, 405, { Allow: 'GET' });
  }

  const projectUrl = Netlify.env.get('SUPABASE_URL')?.trim();
  const anonKey = Netlify.env.get('SUPABASE_ANON_KEY')?.trim();
  if (!projectUrl || !anonKey || /\s/.test(anonKey)) {
    return json({ error: 'configuration' }, 503);
  }

  const baseUrl = URL.parse(projectUrl);
  if (baseUrl?.protocol !== 'https:' || baseUrl.username || baseUrl.password) {
    return json({ error: 'configuration' }, 503);
  }

  const tasksUrl = new URL('/rest/v1/tasks', baseUrl);
  tasksUrl.search = new URLSearchParams({ select: '*', limit: '30' }).toString();
  const headers = new Headers({ apikey: anonKey, 'Accept-Profile': 'public' });
  if (!anonKey.startsWith('sb_publishable_')) {
    headers.set('Authorization', `Bearer ${anonKey}`);
  }

  try {
    const response = await fetch(tasksUrl, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      if (response.status === 403) {
        return json({ error: 'read_denied' }, 502);
      }
      const body = await response.json().catch(() => null);
      if (body?.code === '42501') {
        return json({ error: 'read_denied' }, 502);
      }
      if (response.status === 401) {
        return json({ error: 'credentials' }, 502);
      }
      if (body?.code === 'PGRST205' || body?.code === '42P01') {
        return json({ error: 'table_unavailable' }, 502);
      }
      return json({ error: 'read_failed' }, 502);
    }

    const rows = await response.json();
    if (!Array.isArray(rows)) {
      return json({ error: 'read_failed' }, 502);
    }

    const tasks = rows.map((row: TaskRow) => ({
      title: row.title || row.name,
      description: row.description,
      reward: row.reward,
    }));
    return json({ tasks });
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      return json({ error: 'timeout' }, 504);
    }
    if (error instanceof SyntaxError) {
      return json({ error: 'read_failed' }, 502);
    }
    return json({ error: 'connection_failed' }, 502);
  }
}

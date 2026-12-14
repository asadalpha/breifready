import type {
  AnalysisResult,
  BriefListItem,
  BriefSnapshotResponse,
  ClientQuestion,
  DraftBrief,
  FindingItem,
  SampleRequest,
  SaveBriefResponse,
} from '../types/brief';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '') + '/api/v1';
const REQUEST_TIMEOUT_MS = 12000;

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out. Please try again.');
    }
    throw new Error('Cannot reach the API server. Verify the backend is running.');
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body?.detail === 'string') {
        detail = body.detail;
      }
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  try {
    return (await res.json()) as T;
  } catch {
    throw new Error('Received an invalid response from the server.');
  }
}

export function fetchSamples(): Promise<SampleRequest[]> {
  return requestJson<SampleRequest[]>('/samples');
}

export function analyzeClientMessage(text: string): Promise<AnalysisResult> {
  return requestJson<AnalysisResult>('/analyze', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export function saveBriefSnapshot(
  payload: {
    title: string;
    raw_text: string;
    findings: FindingItem[];
    draft_brief: DraftBrief;
    questions: ClientQuestion[];
  },
  jwt?: string | null,
): Promise<SaveBriefResponse> {
  return requestJson<SaveBriefResponse>('/briefs', {
    method: 'POST',
    headers: jwt ? { Authorization: `Bearer ${jwt}` } : undefined,
    body: JSON.stringify(payload),
  });
}

export function loadBriefSnapshot(
  slug: string,
  editToken?: string | null,
  jwt?: string | null,
): Promise<BriefSnapshotResponse> {
  const headers: Record<string, string> = {};
  if (editToken) headers['X-Edit-Token'] = editToken;
  if (jwt) headers.Authorization = `Bearer ${jwt}`;
  return requestJson<BriefSnapshotResponse>(`/briefs/${encodeURIComponent(slug)}`, {
    headers,
  });
}

export function listMyBriefs(jwt: string): Promise<BriefListItem[]> {
  return requestJson<BriefListItem[]>('/briefs/mine', {
    headers: { Authorization: `Bearer ${jwt}` },
  });
}

export function deleteBriefSnapshot(slug: string, jwt: string): Promise<void> {
  return requestJson<void>(`/briefs/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${jwt}` },
  });
}

export function updateBriefSnapshot(
  slug: string,
  payload: {
    title?: string;
    findings?: FindingItem[];
    draft_brief?: DraftBrief;
    questions?: ClientQuestion[];
    change_summary?: string;
  },
  editToken?: string | null,
  jwt?: string | null,
): Promise<BriefSnapshotResponse> {
  const headers: Record<string, string> = {};
  if (editToken) headers['X-Edit-Token'] = editToken;
  if (jwt) headers.Authorization = `Bearer ${jwt}`;
  return requestJson<BriefSnapshotResponse>(`/briefs/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });
}

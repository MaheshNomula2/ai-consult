import type { KnowledgeResult } from './types';

export async function queryKnowledge(question: string, signal?: AbortSignal): Promise<KnowledgeResult> {
  const response = await fetch('/api/knowledge/query', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ question, top_k: 5 }),
    signal: signal ?? AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Knowledge Brain unavailable (${response.status})`);
  const result = (await response.json()) as KnowledgeResult;
  if (!result || typeof result.answer !== 'string' || !Array.isArray(result.sources)) {
    throw new Error('Knowledge Brain returned an invalid response. No draft was created.');
  }
  return result;
}

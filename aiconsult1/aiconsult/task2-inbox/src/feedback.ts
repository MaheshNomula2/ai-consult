import type { InboxDraft, ReviewDecision, ReviewInput } from './types';
const COUNTER_KEY = 'aiconsult.inbox.approval-counters.v1';
const AUTONOMY_KEY = 'aiconsult.inbox.autonomy-enabled.v1';
const SAFE_TRIAL_CATEGORIES = new Set(['how_to']);

function normalize(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '').toLocaleLowerCase();
}

export function unchangedDraft(generated: string, finalText: string): boolean {
  return normalize(generated) === normalize(finalText);
}

export function autonomyEnabled(): boolean {
  return localStorage.getItem(AUTONOMY_KEY) === 'true';
}
export function setAutonomyEnabled(enabled: boolean): void {
  // Opt-in flag only: this demo never sends emails automatically.
  localStorage.setItem(AUTONOMY_KEY, String(enabled));
}

export function recordConsecutiveOutcome(draft: InboxDraft, decision: ReviewDecision, finalReply: string): { count: number; eligibleForTrial: boolean; autoSend: false } {
  const raw = localStorage.getItem(COUNTER_KEY);
  const counts = raw ? (JSON.parse(raw) as Record<string, number>) : {};
  const unchanged = decision === 'approved_simulated' && unchangedDraft(draft.suggestedReply, finalReply) && draft.risk === 'low' && draft.knowledgeStatus === 'answered';
  if (!unchanged) setAutonomyEnabled(false);
  counts[draft.category] = unchanged ? (counts[draft.category] ?? 0) + 1 : 0;
  localStorage.setItem(COUNTER_KEY, JSON.stringify(counts));
  return { count: counts[draft.category], eligibleForTrial: SAFE_TRIAL_CATEGORIES.has(draft.category) && counts[draft.category] >= 20, autoSend: false };
}

export async function saveReview(draft: InboxDraft, finalReply: string, decision: ReviewDecision): Promise<{ id: number; eligibility: ReturnType<typeof recordConsecutiveOutcome> }> {
  const unchanged = unchangedDraft(draft.suggestedReply, finalReply);
  const eligibility = recordConsecutiveOutcome(draft, decision, finalReply);
  const review: ReviewInput = {
    emailId: draft.emailId,
    category: draft.category,
    generatedDraft: draft.suggestedReply,
    finalReply,
    decision,
    risk: draft.risk,
    sources: draft.evidence,
    promptVersion: 'inbox-draft-v1',
    unchanged,
  };
  const response = await fetch('/api/audit/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'inbox_review', payload: { ...review, eligibility } }) });
  if (!response.ok) throw new Error('Could not save the review record. No email was sent.');
  const result = (await response.json()) as { id: number };
  return { id: result.id, eligibility };
}

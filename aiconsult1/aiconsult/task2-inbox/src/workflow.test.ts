import { beforeEach, describe, expect, it } from 'vitest';
import { assessRisk, buildDraft, classifyEmail } from './workflow';
import { recordConsecutiveOutcome, unchangedDraft } from './feedback';
import type { EmailInput, InboxDraft } from './types';

beforeEach(() => localStorage.clear());

describe('Inbox Agent safety and workflow', () => {
  it('classifies refund language as a high-risk financial request', () => {
    const email: EmailInput = { id: 'x', subject: 'Refund', from: 'Sam', body: 'Please refund and cancel my plan.' };
    expect(classifyEmail(email)).toBe('refund_cancellation');
    expect(assessRisk('refund_cancellation', email.body)).toBe('high');
  });
  it('does not invent a reply when evidence is missing', () => {
    const email: EmailInput = { id: 'x', subject: 'How do I set this up?', from: 'Sam', body: 'How do I configure my account?' };
    const draft = buildDraft(email, 'how_to', { answer: '', status: 'insufficient_evidence', sources: [], needs_human: true, mode: 'demo' });
    expect(draft.suggestedReply).toContain('rather than guess');
    expect(draft.approvalRequired).toBe(true);
  });
  it('requires an exact normalized match for unchanged approval', () => {
    expect(unchangedDraft('Hello.  Thank you!', ' hello. thank you! ')).toBe(true);
    expect(unchangedDraft('Hello.', 'Hello. I changed a date.')).toBe(false);
  });
  it('only marks the allowed low-risk category eligible after 20 consecutive unchanged approvals and never auto-sends', () => {
    const draft: InboxDraft = { emailId: 'e', category: 'how_to', summary: '', suggestedReply: 'Exact reply.', evidence: [{ title: 'Source', url: 'https://example.test', relevance: 1 }], risk: 'low', approvalRequired: true, nextAction: '', knowledgeStatus: 'answered', mode: 'demo' };
    let result = recordConsecutiveOutcome(draft, 'approved_simulated', 'Exact reply.');
    for (let i = 1; i < 20; i++) result = recordConsecutiveOutcome({ ...draft, emailId: String(i) }, 'approved_simulated', 'Exact reply.');
    expect(result.count).toBe(20);
    expect(result.eligibleForTrial).toBe(true);
    expect(result.autoSend).toBe(false);
  });
  it('resets the counter after an edit', () => {
    const draft: InboxDraft = { emailId: 'e', category: 'how_to', summary: '', suggestedReply: 'Exact reply.', evidence: [], risk: 'low', approvalRequired: true, nextAction: '', knowledgeStatus: 'answered', mode: 'demo' };
    recordConsecutiveOutcome(draft, 'approved_simulated', 'Exact reply.');
    expect(recordConsecutiveOutcome(draft, 'edited_simulated', 'Edited reply.').count).toBe(0);
  });
});

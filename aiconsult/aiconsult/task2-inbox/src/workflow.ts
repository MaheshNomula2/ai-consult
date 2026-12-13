import { queryKnowledge } from './knowledge-client';
import type { EmailCategory, EmailInput, InboxDraft, KnowledgeResult, Risk } from './types';

const pattern: Record<EmailCategory, RegExp> = {
  refund_cancellation: /refund|cancel|cancellation|chargeback|billing dispute/i,
  complaint: /complaint|broken|angry|unacceptable|damaged|lost/i,
  quote_request: /quote|how much|price|pricing|estimate|cost/i,
  project_request: /build|custom|feature|integration|development|project|add a/i,
  follow_up: /follow.?up|checking in|any update|did you receive|status of/i,
  troubleshooting: /error|not working|failed|stopped|issue|problem|can't|cannot/i,
  how_to: /how do|how can|where do|steps|configure|change|update|set up/i,
};

export function classifyEmail(email: EmailInput): EmailCategory {
  const text = `${email.subject}\n${email.body}`;
  for (const category of ['refund_cancellation', 'complaint', 'quote_request', 'project_request', 'follow_up', 'troubleshooting', 'how_to'] as const) {
    if (pattern[category].test(text)) return category;
  }
  return 'how_to';
}

export function assessRisk(category: EmailCategory, text: string): Risk {
  if (category === 'refund_cancellation' || /legal|security|password|fraud|lawsuit|chargeback/i.test(text)) return 'high';
  if (category === 'complaint' || category === 'quote_request' || category === 'project_request' || category === 'troubleshooting') return 'medium';
  return 'low';
}

export function buildDraft(email: EmailInput, category: EmailCategory, knowledge: KnowledgeResult): InboxDraft {
  const risk = assessRisk(category, `${email.subject}\n${email.body}`);
  const firstName = email.from.split(/[\s@<]/)[0].replace(/[^a-zA-Z'-]/g, '') || 'there';
  const missingEvidence = knowledge.status !== 'answered' || knowledge.needs_human || knowledge.sources.length === 0;
  const approvalRequired = true; // Sending is never autonomous in this capstone build.
  const opening = `Hi ${firstName},\n\nThanks for reaching out. `;
  let body: string;
  if (missingEvidence) {
    body = 'I do not have enough verified product information to answer accurately, so I have flagged this for a specialist rather than guess. We will follow up after the details are reviewed.';
  } else if (risk === 'high') {
    body = 'I have noted your request and am routing it to an authorized specialist. I cannot confirm a refund, account action, or policy outcome until it has been reviewed.';
  } else if (category === 'quote_request' || category === 'project_request') {
    body = 'I have captured the request. We will clarify the requirements and dependencies before confirming scope, effort, price, or delivery dates.';
  } else {
    body = `Here is what our indexed product material says: ${knowledge.answer.replace(/\s+/g, ' ').slice(0, 900)} Please review the linked documentation and let us know if your setup differs.`;
  }
  const citations = !missingEvidence && knowledge.sources.length
    ? `\n\nReferences:\n${knowledge.sources.slice(0, 3).map((s) => `- ${s.title}: ${s.url}`).join('\n')}`
    : '';
  return {
    emailId: email.id,
    category,
    summary: email.body.trim().replace(/\s+/g, ' ').slice(0, 180),
    suggestedReply: `${opening}${body}${citations}\n\nBest,\nSupport Team`,
    evidence: knowledge.sources,
    risk,
    approvalRequired,
    nextAction: missingEvidence || risk === 'high' ? 'Route to a human specialist' : 'Review the cited evidence, then edit or approve',
    knowledgeStatus: knowledge.status,
    mode: knowledge.mode,
  };
}

export async function processEmail(email: EmailInput): Promise<InboxDraft> {
  const category = email.category ?? classifyEmail(email);
  // Product information is requested via Task 1's API; commercial/financial requests remain gated.
  let knowledge: KnowledgeResult;
  try {
    knowledge = await queryKnowledge(`${email.subject}\n${email.body}`);
  } catch {
    return buildDraft(email, category, { answer: '', status: 'service_unavailable', sources: [], needs_human: true, mode: 'unavailable' });
  }
  return buildDraft(email, category, knowledge);
}

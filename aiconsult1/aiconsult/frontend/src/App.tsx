import { useEffect, useMemo, useState } from 'react';
import { Activity, ArrowUpRight, Bot, BookOpen, Check, ChevronRight, CircleAlert, Clock3, FileText, Inbox, Layers3, LoaderCircle, Search, ShieldCheck, Sparkles, X } from 'lucide-react';
import { processEmail } from '@inbox/workflow';
import { saveReview } from '@inbox/feedback';
import type { EmailInput, InboxDraft, ReviewDecision } from '@inbox/types';
import './styles.css';

type Area = 'Overview' | 'Knowledge Brain' | 'Inbox Agent' | 'Scope Builder';
type Dashboard = { articles: number; chunks: number; open_escalations: number; reviews: number; scope_runs: number; model_mode: string };
type Source = { title: string; url: string; section: string; relevance: number; image_context: string[] };
type KnowledgeAnswer = { answer: string; status: string; sources: Source[]; needs_human: boolean; mode: string };
type Transcript = { id: string; project_id: string; label: string; follow_up?: boolean; change_log?: { adds?: string[]; removes?: string[]; target_date_change?: { previous: string; new: string; reason: string }; potentially_out_of_scope?: string[] }; turns: { time: string; speaker: string; text: string }[] };
type ScopeResult = { run_id: number; revision: number; project_id: string; requirements: { id: string; description: string; status: string; priority: string; feasibility: string }[]; estimates: { task: string; low_hours: number; likely_hours: number; high_hours: number }[]; totals: Record<string, number>; change_report: { added: unknown[]; modified: unknown[]; removed: unknown[]; potentially_out_of_scope: unknown[] }; proposal: { summary: string; pricing: string; approval_required: boolean }; approval_required: boolean; baseline_used: boolean };

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} failed (${response.status})`);
  return response.json() as Promise<T>;
}

function App() {
  const [area, setArea] = useState<Area>('Overview');
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [emails, setEmails] = useState<EmailInput[]>([]);
  const [transcripts, setTranscripts] = useState<Transcript[]>([]);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(false);
  const [question, setQuestion] = useState('How should we handle a refund request when we do not know the customer’s account details?');
  const [answer, setAnswer] = useState<KnowledgeAnswer | null>(null);
  const [selectedEmailId, setSelectedEmailId] = useState('');
  const [draft, setDraft] = useState<InboxDraft | null>(null);
  const [reply, setReply] = useState('');
  const [selectedTranscriptId, setSelectedTranscriptId] = useState('');
  const [scope, setScope] = useState<ScopeResult | null>(null);
  const [followUp, setFollowUp] = useState(false);

  const selectedEmail = useMemo(() => emails.find((email) => email.id === selectedEmailId) ?? emails[0], [emails, selectedEmailId]);
  const selectedTranscript = useMemo(() => transcripts.find((t) => t.id === selectedTranscriptId) ?? transcripts[0], [transcripts, selectedTranscriptId]);

  useEffect(() => {
    Promise.all([getJson<Dashboard>('/api/dashboard'), getJson<EmailInput[]>('/api/demo/emails'), getJson<Transcript[]>('/api/demo/transcripts')])
      .then(([d, e, t]) => { setDashboard(d); setEmails(e); setTranscripts(t); setSelectedEmailId(e[0]?.id ?? ''); setSelectedTranscriptId(t[0]?.id ?? ''); })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not load project data.'));
  }, []);

  function flash(message: string) { setToast(message); window.setTimeout(() => setToast(''), 4200); }

  async function ask() {
    setLoading(true); setError(''); setAnswer(null);
    try {
      const response = await fetch('/api/knowledge/query', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question, top_k: 5 }) });
      if (!response.ok) throw new Error(`Knowledge API returned ${response.status}`);
      setAnswer(await response.json() as KnowledgeAnswer);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Knowledge query failed.'); }
    finally { setLoading(false); }
  }

  async function escalate() {
    if (!answer) return;
    const response = await fetch('/api/escalations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question, reason: 'Knowledge Brain indicated insufficient or uncertain evidence; request an expert-reviewed answer.', evidence: answer.sources }) });
    if (!response.ok) { flash('Could not create escalation.'); return; }
    flash('Expert task created and recorded.');
    setDashboard((old) => old ? { ...old, open_escalations: old.open_escalations + 1 } : old);
  }

  async function runIngestion() {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/ingestion/run?max_pages=10', { method: 'POST' });
      const result = await response.json() as { added: number; updated: number; unchanged: number; failed: number; complete: boolean };
      if (!response.ok) throw new Error('Crawler failed; check network and source policy.');
      flash(`Ingestion finished: ${result.added} added · ${result.updated} updated · ${result.unchanged} unchanged · ${result.failed} failed${result.complete ? '' : ' · capped batch'}`);
      const fresh = await getJson<Dashboard>('/api/dashboard'); setDashboard(fresh);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Ingestion failed.'); }
    finally { setLoading(false); }
  }

  async function makeDraft() {
    if (!selectedEmail) return;
    setLoading(true); setError(''); setDraft(null);
    try {
      const result = await processEmail(selectedEmail);
      setDraft(result); setReply(result.suggestedReply);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Email draft failed.'); }
    finally { setLoading(false); }
  }

  async function recordDecision(decision: ReviewDecision) {
    if (!draft) return;
    setLoading(true);
    try {
      const finalText = decision === 'approved_simulated' ? draft.suggestedReply : reply;
      const result = await saveReview(draft, finalText, decision);
      flash(`${decision.replaceAll('_', ' ')} recorded (review #${result.id}); no message was sent. Unchanged count: ${result.eligibility.count}/20.${result.eligibility.eligibleForTrial ? ' Eligible for a controlled low-risk trial, still disabled.' : ''}`);
      setDashboard((old) => old ? { ...old, reviews: old.reviews + 1 } : old);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save review.'); }
    finally { setLoading(false); }
  }

  async function processTranscript() {
    if (!selectedTranscript) return;
    setLoading(true); setError(''); setScope(null);
    const transcript = selectedTranscript.turns.map((turn) => `[${turn.time}] ${turn.speaker}: ${turn.text}`).join('\n');
    try {
      const response = await fetch('/api/scope/process', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_id: selectedTranscript.project_id, transcript_id: selectedTranscript.id, transcript, follow_up: followUp || selectedTranscript.follow_up === true, change_log: selectedTranscript.change_log }) });
      const result = await response.json() as ScopeResult;
      if (!response.ok) throw new Error('Scope processing failed.');
      setScope(result);
      setDashboard((old) => old ? { ...old, scope_runs: old.scope_runs + 1 } : old);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Scope processing failed.'); }
    finally { setLoading(false); }
  }

  async function approveScope() {
    if (!scope) return;
    const response = await fetch(`/api/scope/${scope.run_id}/approve`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reviewed_by: 'Demo reviewer' }) });
    if (!response.ok) { flash('Approval failed; proposal remains a draft.'); return; }
    flash('Scope revision approved and recorded. It was not sent to a client.');
  }

  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Layers3 size={20} /></div><div><strong>northstar</strong><span>AI TECH CONSULTANT</span></div></div>
      <div className="side-label">WORKSPACE</div>
      <nav>{(['Overview', 'Knowledge Brain', 'Inbox Agent', 'Scope Builder'] as Area[]).map((item) => <button key={item} className={`nav-item ${area === item ? 'active' : ''}`} onClick={() => { setArea(item); setError(''); }}><span className="nav-icon">{item === 'Overview' ? <Activity size={17} /> : item === 'Knowledge Brain' ? <BookOpen size={17} /> : item === 'Inbox Agent' ? <Inbox size={17} /> : <FileText size={17} />}</span>{item}<ChevronRight className="nav-chevron" size={15} /></button>)}</nav>
      <div className="sidebar-bottom"><div className="status-dot" /><div><span className="tiny-label">SYSTEM STATUS</span><strong>{dashboard?.model_mode ?? 'Connecting…'}</strong></div></div>
      <div className="sidebar-foot">CAPSTONE BUILD <span>v1.0</span></div>
    </aside>
    <main className="main">
      <header className="topbar"><div className="crumb">Workspace <span>/</span> <b>{area}</b></div><div className="top-actions"><span className="mode-pill"><span className="pulse" />{dashboard?.model_mode ?? 'Loading'}</span><button className="avatar" title="Demo reviewer">M</button></div></header>
      {error && <div className="error-banner"><CircleAlert size={17} />{error}<button onClick={() => setError('')}><X size={16} /></button></div>}
      {area === 'Overview' && <section className="page"><div className="eyebrow"><Sparkles size={14} /> CUSTOMER OPERATIONS / CAPSTONE</div><div className="hero-row"><div><h1>Make the work<br /><em>around the code</em> faster.</h1><p className="lead">One shared product brain. Two focused agents. Every answer and decision stays reviewable.</p></div><div className="hero-note"><span className="note-index">01 / 03</span><p>Start with a customer question, then carry the same knowledge into your inbox and project scopes.</p><button className="text-link" onClick={() => setArea('Knowledge Brain')}>Open Knowledge Brain <ArrowUpRight size={15} /></button></div></div>
        <div className="metric-row">{[{ label: 'ARTICLES INDEXED', value: dashboard?.articles ?? '—', note: `${dashboard?.chunks ?? '—'} searchable sections`, icon: <BookOpen size={16} /> }, { label: 'OPEN EXPERT TASKS', value: dashboard?.open_escalations ?? '—', note: 'Human review queue', icon: <ShieldCheck size={16} /> }, { label: 'INBOX REVIEWS', value: dashboard?.reviews ?? '—', note: 'Feedback records stored', icon: <Inbox size={16} /> }, { label: 'SCOPE RUNS', value: dashboard?.scope_runs ?? '—', note: 'Versioned project drafts', icon: <FileText size={16} /> }].map((metric) => <div className="metric" key={metric.label}><div className="metric-top"><span>{metric.label}</span>{metric.icon}</div><strong>{metric.value}</strong><small>{metric.note}</small></div>)}</div>
        <div className="section-heading"><div><span className="eyebrow">THREE CONNECTED WORKFLOWS</span><h2>One knowledge source. Three useful outcomes.</h2></div><div className="system-chip"><span className="status-dot" /> {dashboard?.model_mode ?? 'Checking'}</div></div>
        <div className="workflow-grid">{[{num:'01', title:'Knowledge Brain', text:'Find sourced answers, surface uncertainty, and route unanswered questions to an expert.', icon:<BookOpen size={18}/>, action:'Ask a question', target:'Knowledge Brain' as Area},{num:'02',title:'Inbox Agent',text:'Draft a grounded reply, inspect its evidence, then record a human decision.',icon:<Inbox size={18}/>,action:'Review an email',target:'Inbox Agent' as Area},{num:'03',title:'Meeting to Scope',text:'Turn meeting notes into linked requirements, estimates, and a change-aware draft.',icon:<FileText size={18}/>,action:'Build a scope',target:'Scope Builder' as Area}].map((card)=><button className="workflow-card" key={card.num} onClick={()=>setArea(card.target)}><div className="card-top"><span className="card-number">{card.num}</span><span className="card-icon">{card.icon}</span></div><h3>{card.title}</h3><p>{card.text}</p><span className="card-link">{card.action}<ArrowUpRight size={15}/></span></button>)}</div>
        <div className="notice-row"><div className="notice-icon"><ShieldCheck size={18}/></div><p><strong>Human approval stays in control.</strong> Emails are simulated, and proposals remain drafts until reviewed. Demo mode uses synthetic knowledge and does not claim official product policy.</p><span className="notice-tag">SAFE BY DEFAULT</span></div>
      </section>}
      {area === 'Knowledge Brain' && <section className="page"><div className="eyebrow"><BookOpen size={14}/> TASK 01 / SHARED KNOWLEDGE SERVICE</div><div className="page-title-row"><div><h1>Knowledge <em>Brain</em></h1><p className="lead">Ask in plain language. See exactly what the indexed material does—and doesn’t—support.</p></div><button className="button secondary" onClick={runIngestion} disabled={loading}><Activity size={15}/>{loading ? 'Working…' : 'Run 10-page crawl'}</button></div><div className="query-layout"><div className="panel query-panel"><label htmlFor="question">YOUR QUESTION</label><textarea id="question" value={question} onChange={(event)=>setQuestion(event.target.value)} rows={4} placeholder="Ask about a feature or setup…"/><button className="button primary" onClick={ask} disabled={loading || question.trim().length < 3}>{loading?<LoaderCircle className="spin" size={16}/>:<Search size={16}/>}Ask the knowledge base</button><div className="source-note"><span className="status-dot"/> Demo retrieval is from synthetic example articles until you run the polite source crawler.</div></div><div className="panel answer-panel"><div className="panel-head"><span className="eyebrow">ANSWER & EVIDENCE</span>{answer && <span className={`status-tag ${answer.needs_human?'warning':'success'}`}>{answer.needs_human?'NEEDS EXPERT':'GROUNDED'}</span>}</div>{!answer ? <div className="empty-state"><div className="empty-icon"><Bot size={22}/></div><h3>Your answer will appear here.</h3><p>Sources, section context, and image notes stay attached to the response.</p></div> : <><p className="answer-copy">{answer.answer}</p><div className="answer-meta"><span>{answer.mode.replaceAll('-', ' ')}</span><span>Confidence not calibrated</span></div><div className="source-list">{answer.sources.map((source,i)=><div className="source-card" key={`${source.url}-${i}`}><div className="source-number">0{i+1}</div><div className="source-info"><strong>{source.title}</strong><small>{source.section} · {source.url}</small>{source.image_context?.length>0&&<small className="image-context">Image notes: {source.image_context.join(' · ')}</small>}</div><span className="relevance">{Math.round(source.relevance*100)}%</span></div>)}</div>{answer.needs_human&&<button className="button secondary" onClick={escalate}><ShieldCheck size={15}/>Create expert task</button>}</>}</div></div><div className="inline-note"><CircleAlert size={16}/><span>Expert-provided answers are versioned and should be reviewed for client context before reuse. Real daily scheduling is not activated; run the ingestion endpoint via an approved scheduler.</span></div></section>}
      {area === 'Inbox Agent' && <section className="page"><div className="eyebrow"><Inbox size={14}/> TASK 02 / TYPESCRIPT INBOX AGENT</div><div className="page-title-row"><div><h1>Inbox <em>Review</em></h1><p className="lead">Draft faster without letting a generated answer skip human review.</p></div><span className="status-tag neutral">{emails.length} SYNTHETIC EMAILS</span></div><div className="inbox-layout"><div className="panel email-list"><div className="panel-head"><span className="eyebrow">SAMPLE INBOX</span><span className="count-pill">{emails.length}</span></div><div className="email-scroll">{emails.map((email)=><button key={email.id} className={`email-row ${selectedEmail?.id===email.id?'selected':''}`} onClick={()=>{setSelectedEmailId(email.id);setDraft(null);setReply('');}}><div className="email-row-top"><strong>{email.from}</strong><span className={`risk-dot ${email.expected_risk??'medium'}`} /></div><span className="email-subject">{email.subject}</span><small>{email.body.slice(0,85)}…</small><span className="email-category">{email.category?.replaceAll('_',' ')}</span></button>)}</div></div><div className="inbox-main"><div className="panel email-detail"><div className="panel-head"><span className="eyebrow">ORIGINAL MESSAGE</span><span className={`status-tag ${selectedEmail?.expected_risk==='high'?'warning':'neutral'}`}>{selectedEmail?.expected_risk??'medium'} RISK</span></div>{selectedEmail&&<><h3>{selectedEmail.subject}</h3><div className="from-line">{selectedEmail.from} <span>· synthetic example</span></div><p className="email-body">{selectedEmail.body}</p><button className="button primary" onClick={makeDraft} disabled={loading}>{loading?<LoaderCircle className="spin" size={15}/>:<Sparkles size={15}/>}Generate evidence-aware draft</button></>}</div>{draft&&<div className="panel draft-panel"><div className="panel-head"><span className="eyebrow">SUGGESTED REPLY · {draft.category.replaceAll('_',' ')}</span><span className={`status-tag ${draft.risk==='high'?'warning':'neutral'}`}>{draft.risk.toUpperCase()} / REVIEW REQUIRED</span></div><div className="draft-summary"><strong>Request summary</strong><p>{draft.summary}</p><span>{draft.nextAction}</span></div><textarea className="reply-editor" value={reply} onChange={(event)=>setReply(event.target.value)} rows={9}/>{draft.evidence.length>0&&<div className="mini-sources">{draft.evidence.map((item)=><a key={item.url} href={item.url} target="_blank" rel="noreferrer">{item.title}<ArrowUpRight size={12}/></a>)}</div>}<div className="review-actions"><button className="button primary" onClick={()=>recordDecision('approved_simulated')} disabled={loading}><Check size={15}/>Approve (simulated)</button><button className="button secondary" onClick={()=>recordDecision('edited_simulated')} disabled={loading}>Save edit</button><button className="button danger" onClick={()=>recordDecision('expert_help')} disabled={loading}>Expert help</button><button className="button quiet" onClick={()=>recordDecision('rejected')} disabled={loading}><X size={15}/>Reject</button></div><p className="small-disclaimer">This demo records the review only; no email is sent. Every category remains human-reviewed.</p></div>}</div></div><div className="inline-note"><ShieldCheck size={16}/><span>The 20-consecutive unchanged-draft counter is auditable and only marks low-risk how-to messages eligible for a controlled trial. Auto-send stays off.</span></div></section>}
      {area === 'Scope Builder' && <section className="page"><div className="eyebrow"><FileText size={14}/> TASK 03 / MEETING TO SCOPE</div><div className="page-title-row"><div><h1>Meeting to <em>Scope</em></h1><p className="lead">Turn the discussion into traceable requirements, effort ranges, and a human-reviewed proposal.</p></div><span className="status-tag neutral">APPROVAL REQUIRED</span></div><div className="scope-layout"><div className="panel transcript-panel"><div className="panel-head"><span className="eyebrow">ROLE-PLAYED TRANSCRIPT</span><span className="count-pill">{transcripts.length} MEETINGS</span></div><select value={selectedTranscript?.id??''} onChange={(event)=>{setSelectedTranscriptId(event.target.value);setScope(null);}}>{transcripts.map((item)=><option value={item.id} key={item.id}>{item.label}</option>)}</select><div className="transcript-box">{selectedTranscript?.turns.map((turn,i)=><p key={i}><time>{turn.time}</time><strong>{turn.speaker}</strong>{turn.text}</p>)}</div><label className="check-row"><input type="checkbox" checked={followUp||selectedTranscript?.follow_up===true} onChange={(event)=>setFollowUp(event.target.checked)}/>Compare against approved project baseline</label><button className="button primary" onClick={processTranscript} disabled={loading||!selectedTranscript}>{loading?<LoaderCircle className="spin" size={15}/>:<Sparkles size={15}/>}Extract requirements & draft scope</button></div><div className="scope-output">{!scope?<div className="panel empty-state"><div className="empty-icon"><FileText size={22}/></div><h3>Scope artifacts appear here.</h3><p>Each requirement links to source dialogue and carries a feasibility status.</p></div>:<><div className="panel"><div className="panel-head"><span className="eyebrow">REQUIREMENTS · REVISION {scope.revision}</span><span className="status-tag warning">DRAFT / NOT APPROVED</span></div><div className="requirement-list">{scope.requirements.map((req)=><div className="requirement" key={req.id}><span className="requirement-id">{req.id}</span><div><strong>{req.description}</strong><small>{req.status} · {req.priority} · {req.feasibility.replaceAll('_',' ')}</small></div></div>)}</div></div><div className="panel"><div className="panel-head"><span className="eyebrow">EFFORT RANGE</span><span className="status-tag neutral">NOT A QUOTE</span></div><div className="estimate-total"><strong>{scope.totals.likely_hours??0}h</strong><span>likely · {scope.totals.low_hours??0}–{scope.totals.high_hours??0}h range</span></div>{scope.estimates.slice(0,5).map((e,i)=><div className="estimate-row" key={`${e.task}-${i}`}><span>{e.task}</span><strong>{e.low_hours} / {e.likely_hours} / {e.high_hours}h</strong></div>)}</div>{followUp&&<div className="change-note"><strong>Baseline comparison</strong><p>{scope.baseline_used?`${scope.change_report.added.length} added · ${scope.change_report.modified.length} modified · ${scope.change_report.removed.length} removed`:'No approved baseline found. Approve the first draft, then compare the follow-up.'}</p>{scope.change_report.potentially_out_of_scope.length>0&&<small>Potentially out of scope: {scope.change_report.potentially_out_of_scope.length} item(s)</small>}</div>}<div className="panel proposal-card"><div className="panel-head"><span className="eyebrow">PROPOSAL PREVIEW</span><span className="status-tag warning">HUMAN GATE</span></div><p>{scope.proposal.summary}</p><small>{scope.proposal.pricing}</small><button className="button primary" onClick={approveScope}><Check size={15}/>Approve this revision</button><small className="small-disclaimer">Approval records a baseline for comparisons. Nothing is sent to a client.</small></div></>}</div></div><div className="inline-note"><Clock3 size={16}/><span>Estimates are illustrative, assumptions stay visible, and the approved baseline—not an earlier unapproved draft—is used for follow-up comparisons.</span></div></section>}
      <footer className="footer">AI TECH CONSULTANT <span>·</span> Evidence first. Human approved. <span className="footer-right">DATASET: FICTIONAL DEMO</span></footer>
    </main>
    {toast&&<div className="toast"><Check size={16}/>{toast}</div>}
  </div>;
}

export default App;

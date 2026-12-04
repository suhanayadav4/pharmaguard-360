import { useEffect, useRef, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import { ArrowUp, Bot, ChevronRight, Clock3, Lightbulb, RotateCw, Sparkles, UserRound } from 'lucide-react';
import api from '../api/client';
import { PageHeader } from '../components/ui';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt?: string;
}

interface HistoryItem {
  id: string;
  queryText: string;
  responseText: string;
  createdAt: string;
}

const suggestions = [
  'Which batches expire in the next 30 days?',
  'Summarize my current recall risk.',
  'What should I review first today?',
];

function messageFrom(error: unknown) {
  if (isAxiosError(error)) return error.response?.data?.message || error.message;
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

export default function CopilotPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [error, setError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    api.get('/copilot/history').then((response) => {
      if (!active) return;
      const history: HistoryItem[] = response.data?.data ?? [];
      setMessages(history.slice(0, 10).reverse().flatMap((item) => [
        { id: `${item.id}-question`, role: 'user' as const, text: item.queryText, createdAt: item.createdAt },
        { id: `${item.id}-answer`, role: 'assistant' as const, text: item.responseText, createdAt: item.createdAt },
      ]));
    }).catch((requestError: unknown) => {
      if (active) setError(messageFrom(requestError));
    }).finally(() => {
      if (active) setHistoryLoading(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading]);

  const ask = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    const prompt = question.trim();
    if (!prompt || loading) return;
    const userMessage: Message = { id: crypto.randomUUID(), role: 'user', text: prompt };
    setMessages((current) => [...current, userMessage]);
    setQuestion('');
    setLoading(true);
    setError('');
    try {
      const response = await api.post('/copilot/query', { question: prompt });
      const data = response.data?.data;
      setMessages((current) => [...current, {
        id: data?.queryId ?? crypto.randomUUID(),
        role: 'assistant',
        text: data?.answer ?? 'No response was returned.',
      }]);
    } catch (requestError) {
      setError(messageFrom(requestError));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <PageHeader eyebrow="Your operational assistant" title="PharmaGuard Copilot" description="Ask clear questions about stock, expiry exposure, and recall activity." />
      <section className="copilot-layout">
        <div className="copilot-main surface-card">
          <div className="copilot-chat-head">
            <div className="copilot-identity"><span className="copilot-avatar"><Sparkles size={17} /></span><div><strong>Pharmacy assistant</strong><small>Private, read-only operational summaries</small></div></div>
            <span className="copilot-live"><span className="status-dot" /> Ready</span>
          </div>

          <div className="chat-scroll" ref={scrollRef}>
            {historyLoading ? <div className="chart-empty">Loading conversation…</div> : messages.length === 0 ? (
              <div className="copilot-welcome">
                <span className="copilot-welcome-icon"><Bot size={24} /></span>
                <h2>What would you like to know?</h2>
                <p>Ask a question to get a concise summary from your pharmacy data.</p>
                <div className="suggestion-list">
                  {suggestions.map((suggestion) => <button key={suggestion} className="suggestion-chip" onClick={() => setQuestion(suggestion)}><Lightbulb size={13} />{suggestion}<ChevronRight size={13} /></button>)}
                </div>
              </div>
            ) : messages.map((message) => (
              <article className={`chat-message ${message.role}`} key={message.id}>
                <span className={`chat-message-avatar ${message.role}`}>{message.role === 'user' ? <UserRound size={15} /> : <Sparkles size={15} />}</span>
                <div className="chat-message-content">
                  <div className="chat-message-label">{message.role === 'user' ? 'You' : 'PharmaGuard Copilot'}</div>
                  <div className="chat-bubble">{message.text}</div>
                  {message.createdAt && <div className="chat-time"><Clock3 size={11} />{new Date(message.createdAt).toLocaleString()}</div>}
                </div>
              </article>
            ))}
            {loading && <article className="chat-message assistant"><span className="chat-message-avatar assistant"><Sparkles size={15} /></span><div className="chat-message-content"><div className="chat-message-label">PharmaGuard Copilot</div><div className="typing-indicator"><i /><i /><i /></div></div></article>}
          </div>

          {error && <div className="alert-message copilot-error" role="alert">{error}<button className="quiet-button" onClick={() => setError('')}><RotateCw size={13} /> Dismiss</button></div>}
          <form className="copilot-composer" onSubmit={(event) => void ask(event)}>
            <textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void ask();
                }
              }}
              placeholder="Ask about expiry, recalls, or inventory…"
              aria-label="Ask the pharmacy assistant"
              rows={2}
            />
            <button type="submit" className="copilot-send" disabled={loading || !question.trim()} aria-label="Send question"><ArrowUp size={17} /></button>
            <div className="composer-hint">Enter to send · Shift + Enter for a new line</div>
          </form>
        </div>

        <aside className="copilot-side">
          <article className="surface-card copilot-guide">
            <span className="copilot-guide-icon"><Shield /></span>
            <h2>Designed for your workflow</h2>
            <p>Copilot summarizes the records available to your signed-in pharmacy. It cannot change stock or submit transactions.</p>
            <div className="copilot-guide-divider" />
            <div className="copilot-guide-point"><span className="guide-check">✓</span> Pharmacy-scoped responses</div>
            <div className="copilot-guide-point"><span className="guide-check">✓</span> Read-only summaries</div>
            <div className="copilot-guide-point"><span className="guide-check">✓</span> Recent questions saved here</div>
          </article>
          <article className="copilot-suggestions">
            <div className="surface-header"><div><h2 className="surface-title">Try asking</h2><p className="surface-subtitle">A few useful prompts to get started</p></div></div>
            {suggestions.map((suggestion) => <button className="copilot-prompt" key={suggestion} onClick={() => setQuestion(suggestion)}>{suggestion}<ChevronRight size={13} /></button>)}
          </article>
        </aside>
      </section>
    </div>
  );
}

function Shield() {
  return <span className="shield-check">✓</span>;
}

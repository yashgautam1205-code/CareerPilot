import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Plus, Send, Sparkles, Trash2, X } from 'lucide-react';
import { apiClient, ApiError } from '../services/api.js';
import { Empty, ErrorState, Loading } from './states.js';

interface Message { id: string; role: string; content: string; createdAt: string }
interface Conversation { id: string; title: string; updatedAt: string }

export function MentorChat() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(false);
  const sendingRef = useRef(false);
  const sendControllerRef = useRef<AbortController | null>(null);
  const retryAction = useRef<() => void>(() => undefined);

  const loadConversations = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const res = await apiClient.get<{ conversations: Conversation[] }>('/mentor/conversations');
      setConversations(res.data?.conversations ?? []);
    } catch (err) {
      retryAction.current = () => { void loadConversations(); };
      setError(err instanceof Error ? err.message : 'Failed to load conversations.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadConversations(); }, [loadConversations]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sendControllerRef.current?.abort();
    };
  }, []);

  const openConversation = async (id: string) => {
    setActiveId(id); setError(null);
    try {
      const res = await apiClient.get<{ conversation: { messages: Message[] } }>(`/mentor/conversations/${id}`);
      setMessages(res.data?.conversation?.messages ?? []);
    } catch (err) {
      retryAction.current = () => { void openConversation(id); };
      setError(err instanceof Error ? err.message : 'Failed to load conversation.');
    }
  };

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [messages, sending]);

  const send = async (message = input) => {
    const text = message.trim();
    if (!text || sendingRef.current) return;
    sendingRef.current = true;
    const controller = new AbortController();
    sendControllerRef.current = controller;
    setInput(''); setSending(true); setError(null);
    const optimistic: Message = { id: `local-${Date.now()}`, role: 'USER', content: text, createdAt: new Date().toISOString() };
    setMessages((prev) => [...prev, optimistic]);
    try {
      const res = await apiClient.post<{ conversationId: string; reply: string }>('/mentor/chat', { message: text, conversationId: activeId ?? undefined }, { timeoutMs: 120_000, signal: controller.signal });
      if (!mountedRef.current) return;
      const convId = res.data!.conversationId;
      setActiveId(convId);
      setMessages((prev) => [...prev.filter((m) => m.id !== optimistic.id), { id: `local-user-${Date.now()}`, role: 'USER', content: text, createdAt: new Date().toISOString() }, { id: `local-ai-${Date.now()}`, role: 'ASSISTANT', content: res.data!.reply, createdAt: new Date().toISOString() }]);
      void loadConversations();
    } catch (err) {
      if (!mountedRef.current) return;
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      setInput(text);
      retryAction.current = () => { void send(text); };
      setError(err instanceof ApiError && err.code === 'REQUEST_CANCELLED'
        ? 'Response cancelled. Your message is ready to send again.'
        : err instanceof Error ? err.message : 'Message failed.');
    } finally {
      if (sendControllerRef.current === controller) {
        sendControllerRef.current = null;
        sendingRef.current = false;
        if (mountedRef.current) setSending(false);
      }
    }
  };

  const cancelSend = () => sendControllerRef.current?.abort();

  const remove = async (id: string) => {
    try {
      await apiClient.delete(`/mentor/conversations/${id}`);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeId === id) { setActiveId(null); setMessages([]); }
    } catch (err) {
      retryAction.current = () => { void remove(id); };
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const newChat = () => { setActiveId(null); setMessages([]); setError(null); };

  return (
    <div className="content mentor-content">
      <div className="eyebrow"><span className="live-dot" /> YOUR PERSONAL AI COMPANION</div>
      <div className="page-title-row">
        <div><h1>A thought partner for your next chapter.</h1><p className="subhead">Context-aware guidance grounded in your goals and progress.</p></div>
        <button className="outline-btn" onClick={newChat} disabled={sending}><Plus size={14} /> New chat</button>
      </div>

      {error && <ErrorState message={error} onRetry={() => retryAction.current()} />}
      {loading ? <Loading label="Loading conversations…" /> : (
        <div className="mentor-layout">
          <div className="mentor-intro">
            <div className="mentor-icon"><Sparkles size={23} /></div>
            <h2 style={{ margin: '0 0 8px' }}>Conversations</h2>
            {conversations.length === 0 ? <Empty title="No conversations yet" hint="Start a chat to get guidance." /> : (
              <div className="list-panel">
                {conversations.map((c) => (
                  <div className={`task-row ${activeId === c.id ? 'done' : ''}`} key={c.id}>
                    <button type="button" className="task-main" style={{ padding: 0, border: 0, background: 'transparent', textAlign: 'left', color: 'inherit', font: 'inherit' }} onClick={() => openConversation(c.id)} aria-pressed={activeId === c.id} disabled={sending}>
                      <b>{c.title || 'Untitled chat'}</b><small>{new Date(c.updatedAt).toLocaleString()}</small>
                    </button>
                    <button className="icon-btn" type="button" title="Delete" aria-label={`Delete ${c.title || 'conversation'}`} onClick={() => void remove(c.id)}><Trash2 size={15} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="chat-panel">
            <div className="chat-head">
              <div className="mentor-avatar"><Sparkles size={17} /></div>
              <div><b>CareerPilot mentor</b><small><span className="live-dot" /> Ready to help</small></div>
              <span className="powered">PERSONAL CAREER GUIDE</span>
            </div>
            <div className="chat-body" ref={bodyRef}>
              {messages.length === 0 && <div className="empty-state" style={{ border: 0 }}><b>Ask about your career, skills or next steps</b><p>Your mentor uses your profile and progress for context.</p></div>}
              {messages.map((m) => (
                <div className={`bubble ${m.role === 'USER' ? 'user' : 'assistant'}`} key={m.id}>{m.content}</div>
              ))}
              {sending && <div className="bubble assistant">Thinking…</div>}
            </div>
            <div className="chat-input">
              <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void send(); }} placeholder="Ask about your career, skills or next steps…" />
              {sending && <button className="outline-btn" type="button" onClick={cancelSend} aria-label="Cancel response"><X size={15} /> Cancel</button>}
              <button onClick={() => void send()} disabled={sending || !input.trim()}><Send size={16} /></button>
            </div>
            <div className="chat-disclaimer">Career guidance preview · AI feedback does not guarantee outcomes.</div>
          </div>
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14, color: '#8991a5', fontSize: 11 }}>
        <MessageCircle size={14} /> Conversations are private to your account.
      </div>
    </div>
  );
}

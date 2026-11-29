import { useCallback, useEffect, useRef, useState } from 'react';
import { BriefcaseBusiness, Sparkles } from 'lucide-react';
import { apiClient } from '../services/api.js';
import { Empty, ErrorState, Loading, PageHeader } from './states.js';

interface Question { id: string; prompt: string; category: string; difficulty: string }
interface Feedback { score: number; technicalAccuracy: number; clarity: number; problemSolving: number; communication: number; completeness: number; strengths: string[]; improvements: string[]; improvedAnswer: string }
interface Answer { id: string; questionId: string; answer: string; score: number | null; feedback: Feedback | null }
interface Session { id: string; category: string; difficulty: string; status: string; questions: Question[]; answers: Answer[] }
interface HistoryItem { id: string; category: string; difficulty: string; status: string; createdAt: string }

const DIFFICULTIES = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];

export function InterviewPrep() {
  const [categories, setCategories] = useState<string[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [category, setCategory] = useState('');
  const [targetCareer, setTargetCareer] = useState('');
  const [difficulty, setDifficulty] = useState('BEGINNER');
  const [count, setCount] = useState(5);
  const [session, setSession] = useState<Session | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retryAction = useRef<() => void>(() => undefined);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [cats, hist, profileResponse] = await Promise.all([
        apiClient.get<{ categories: string[] }>('/interviews/categories'),
        apiClient.get<{ sessions: HistoryItem[] }>('/interviews/history'),
        apiClient.get<{ profile: { targetCareer: string | null } }>('/profile').catch(() => null),
      ]);
      setCategories(cats.data?.categories ?? []);
      setHistory(hist.data?.sessions ?? []);
      const preferredRole = profileResponse?.data?.profile.targetCareer ?? '';
      setTargetCareer(preferredRole);
      const firstCategory = cats.data?.categories[0];
      if (preferredRole || firstCategory) setCategory((current) => current || preferredRole || firstCategory || '');
    } catch (err) {
      retryAction.current = () => { void load(); };
      setError(err instanceof Error ? err.message : 'Failed to load interviews.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const start = async () => {
    if (busy) return;
    setBusy(true); setError(null); setAnswers({});
    try {
      const res = await apiClient.post<{ session: Session }>('/interviews/start', { category, difficulty, questionCount: count }, { timeoutMs: 240_000 });
      setSession(res.data?.session ?? null);
    } catch (err) {
      retryAction.current = () => { void start(); };
      setError(err instanceof Error ? err.message : 'Failed to start interview.');
    } finally { setBusy(false); }
  };

  const submitAndEvaluate = async () => {
    if (!session || busy || !answeredAll) return;
    setBusy(true); setError(null);
    try {
      await Promise.all(session.questions.map((question) =>
        apiClient.post(`/interviews/${session.id}/answer`, {
          questionId: question.id,
          answer: answers[question.id].trim(),
        }),
      ));
      const res = await apiClient.post<{ session: Session }>(`/interviews/${session.id}/evaluate`, undefined, { timeoutMs: 240_000 });
      setSession(res.data?.session ?? null);
      const hist = await apiClient.get<{ sessions: HistoryItem[] }>('/interviews/history');
      setHistory(hist.data?.sessions ?? []);
    } catch (err) {
      retryAction.current = () => { void submitAndEvaluate(); };
      setError(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally { setBusy(false); }
  };

  const openHistory = async (sessionId: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await apiClient.get<{ session: Session }>(`/interviews/${sessionId}`);
      if (!response.data?.session) throw new Error('The server returned no interview session.');
      setSession(response.data.session);
      setAnswers(Object.fromEntries(response.data.session.answers.map((answer) => [answer.questionId, answer.answer])));
    } catch (err) {
      retryAction.current = () => { void openHistory(sessionId); };
      setError(err instanceof Error ? err.message : 'Could not load this interview.');
    } finally {
      setBusy(false);
    }
  };

  const answeredAll = session ? session.questions.every((q) => answers[q.id]?.trim()) : false;
  const completed = session?.status === 'COMPLETED';

  return (
    <div className="content">
      <PageHeader eyebrow="CAREERPILOT WORKSPACE" title="Walk into interviews prepared." subtitle="Practise role-specific questions with real AI feedback." action={<BriefcaseBusiness size={20} />} />

      {error && <ErrorState message={error} onRetry={() => retryAction.current()} />}
      {loading ? <Loading /> : (
        <>
          <div className="panel">
            <div className="panel-head"><div><h3>Start a mock interview</h3><p>Answer, then get per-dimension feedback.</p></div><Sparkles size={16} /></div>
            <div className="form-grid">
              <label className="field"><span>Category</span>
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  {targetCareer && !categories.includes(targetCareer) && <option value={targetCareer}>{targetCareer} · profile target role</option>}
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="field"><span>Difficulty</span>
                <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                  {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </label>
              <label className="field"><span>Questions</span>
                <input type="number" min={1} max={10} value={count} onChange={(e) => setCount(Number(e.target.value))} />
              </label>
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <button className="primary-btn full" onClick={start} disabled={busy || !category}>{busy ? 'Starting…' : 'Start interview'}</button>
              </div>
            </div>
          </div>

          {session && (
            <div className="panel mt">
              <div className="panel-head"><div><h3>{session.category}</h3><p>{session.difficulty} · {session.questions.length} questions</p></div>{completed && <span className="badge green">COMPLETED</span>}</div>
              {completed && (() => {
                const evaluated = session.answers.filter((answer) => answer.score !== null);
                const overallScore = evaluated.length
                  ? Math.round(evaluated.reduce((total, answer) => total + (answer.score ?? 0), 0) / evaluated.length)
                  : null;
                return <div className="dimension-grid"><div className="dimension"><small>Overall interview score</small><b>{overallScore === null ? '—' : `${overallScore}%`}</b></div><div className="dimension"><small>Answers evaluated</small><b>{evaluated.length}/{session.questions.length}</b></div></div>;
              })()}
              <div className="list-panel">
                {session.questions.map((q, i) => {
                  const saved = session.answers.find((a) => a.questionId === q.id);
                  return (
                    <div className="row-card" key={q.id}>
                      <h3>{i + 1}. {q.prompt}</h3>
                      {!completed && (
                        <textarea className="field" style={{ marginTop: 8 }} value={answers[q.id] ?? ''} onChange={(e) => setAnswers((p) => ({ ...p, [q.id]: e.target.value }))} placeholder="Type your answer…" />
                      )}
                      {completed && saved?.feedback && (
                        <div className="mt">
                          <div className="dimension-grid">
                            <div className="dimension"><small>Overall</small><b>{saved.feedback.score}%</b></div>
                            <div className="dimension"><small>Accuracy</small><b>{saved.feedback.technicalAccuracy}%</b></div>
                            <div className="dimension"><small>Clarity</small><b>{saved.feedback.clarity}%</b></div>
                            <div className="dimension"><small>Problem solving</small><b>{saved.feedback.problemSolving}%</b></div>
                            <div className="dimension"><small>Communication</small><b>{saved.feedback.communication}%</b></div>
                            <div className="dimension"><small>Completeness</small><b>{saved.feedback.completeness}%</b></div>
                          </div>
                          <p><b>Your answer:</b> {saved.answer}</p>
                          <p><b>Strengths:</b> {saved.feedback.strengths.join(', ') || '—'}</p>
                          <p><b>Improve:</b> {saved.feedback.improvements.join(', ') || '—'}</p>
                          <p><b>Improved answer:</b> {saved.feedback.improvedAnswer}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {!completed && <button className="primary-btn full mt" onClick={submitAndEvaluate} disabled={busy || !answeredAll}>{busy ? 'Evaluating…' : answeredAll ? 'Submit & evaluate' : 'Answer all questions to evaluate'}</button>}
              {completed && <button className="outline-btn mt" onClick={() => { setSession(null); setAnswers({}); }}>New interview</button>}
            </div>
          )}

          <div className="section-heading mt"><div><h2>Past interviews</h2><p>Your mock interview history.</p></div></div>
          {history.length === 0 ? <Empty title="No interviews yet" hint="Complete a mock interview to see feedback here." /> : (
            <div className="list-panel">
              {history.map((h) => (
                <button className="task-row history-row" key={h.id} onClick={() => void openHistory(h.id)} disabled={busy}>
                  <div className="task-main"><b>{h.category}</b><small>{h.difficulty} · {new Date(h.createdAt).toLocaleString()}</small></div>
                  <span className={`badge ${h.status === 'COMPLETED' ? 'green' : 'amber'}`}>{h.status}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { BrainCircuit, Sparkles } from 'lucide-react';
import { apiClient } from '../services/api.js';
import { Empty, ErrorState, Loading, PageHeader } from './states.js';

interface Option { key: string; text: string }
interface Question { id: string; prompt: string; options: Option[]; topic: string; difficulty: string }
interface Assessment { id: string; category: string; difficulty: string; status: string; questions: Question[] }
interface Result {
  id: string;
  score: number;
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  strengths: string[];
  improvements: string[];
  topicPerformance: { key: string; correct: number; total: number; percentage: number }[];
  difficultyPerformance: { key: string; correct: number; total: number; percentage: number }[];
}
interface HistoryItem { id: string; score: number; totalQuestions: number; createdAt: string }

const DIFFICULTIES = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'];

export function SkillAssessment() {
  const [categories, setCategories] = useState<string[]>([]);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [category, setCategory] = useState('');
  const [difficulty, setDifficulty] = useState('BEGINNER');
  const [count, setCount] = useState(5);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retryAction = useRef<() => void>(() => undefined);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cats, hist] = await Promise.all([
        apiClient.get<{ categories: string[] }>('/assessments/categories'),
        apiClient.get<{ results: HistoryItem[] }>('/assessments/history'),
      ]);
      setCategories(cats.data?.categories ?? []);
      setHistory(hist.data?.results ?? []);
      const firstCategory = cats.data?.categories[0];
      if (firstCategory) setCategory((current) => current || firstCategory);
    } catch (err) {
      retryAction.current = () => { void load(); };
      setError(err instanceof Error ? err.message : 'Failed to load assessments.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const generate = async () => {
    if (busy || !category || !Number.isInteger(count) || count < 3 || count > 10) return;
    setBusy(true); setError(null); setResult(null); setAnswers({});
    try {
      const res = await apiClient.post<{ assessment: Assessment }>('/assessments/generate', { category, difficulty, questionCount: count }, { timeoutMs: 255_000 });
      setAssessment(res.data?.assessment ?? null);
    } catch (err) {
      retryAction.current = () => { void generate(); };
      setError(err instanceof Error ? err.message : 'Generation failed.');
    } finally { setBusy(false); }
  };

  const submit = async () => {
    if (!assessment || busy || !answeredAll) return;
    setBusy(true); setError(null);
    try {
      const payload = { answers: assessment.questions.map((q) => ({ questionId: q.id, option: answers[q.id] ?? '' })) };
      const res = await apiClient.post<{ result: Result }>(`/assessments/${assessment.id}/submit`, payload);
      setResult(res.data?.result ?? null);
      const hist = await apiClient.get<{ results: HistoryItem[] }>('/assessments/history');
      setHistory(hist.data?.results ?? []);
    } catch (err) {
      retryAction.current = () => { void submit(); };
      setError(err instanceof Error ? err.message : 'Submission failed.');
    } finally { setBusy(false); }
  };

  const openHistoryResult = async (resultId: string) => {
    if (historyBusy) return;
    setHistoryBusy(true);
    setError(null);
    try {
      const response = await apiClient.get<{ result: Result }>(`/assessments/results/${resultId}`);
      if (!response.data?.result) throw new Error('The server returned no assessment result.');
      setAssessment(null);
      setResult(response.data.result);
    } catch (err) {
      retryAction.current = () => { void openHistoryResult(resultId); };
      setError(err instanceof Error ? err.message : 'Could not load this assessment result.');
    } finally {
      setHistoryBusy(false);
    }
  };

  const answeredAll = assessment ? assessment.questions.every((q) => answers[q.id]) : false;

  return (
    <div className="content">
      <PageHeader eyebrow="CAREERPILOT WORKSPACE" title="Discover what you know." subtitle="Take a server-scored assessment to measure your real strengths." action={<BrainCircuit size={20} />} />

      {error && <ErrorState message={error} onRetry={() => retryAction.current()} />}
      {loading ? <Loading /> : (
        <>
          <div className="panel">
            <div className="panel-head"><div><h3>Create an assessment</h3><p>Questions are generated and scored on the server.</p></div><Sparkles size={16} /></div>
            <div className="form-grid">
              <label className="field"><span>Category</span>
                <select value={category} onChange={(e) => setCategory(e.target.value)}>
                  {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="field"><span>Difficulty</span>
                <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                  {DIFFICULTIES.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </label>
              <label className="field"><span>Questions</span>
                <input type="number" min={3} max={10} value={count} onChange={(e) => setCount(Number(e.target.value))} />
              </label>
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <button className="primary-btn full" onClick={generate} disabled={busy || !category || !Number.isInteger(count) || count < 3 || count > 10}>{busy ? 'Working…' : 'Generate assessment'}</button>
              </div>
            </div>
          </div>

          {assessment && !result && (
            <div className="panel mt">
              <div className="panel-head"><div><h3>{assessment.category}</h3><p>{assessment.questions.length} questions · {assessment.difficulty}</p></div></div>
              <div className="list-panel">
                {assessment.questions.map((q, i) => (
                  <div className="row-card" key={q.id}>
                    <h3>{i + 1}. {q.prompt}</h3>
                    <div className="list-panel" style={{ marginTop: 8 }}>
                      {q.options.map((o) => (
                        <label className="task-row" key={o.key} style={{ cursor: 'pointer' }}>
                          <input type="radio" name={q.id} checked={answers[q.id] === o.key} onChange={() => setAnswers((p) => ({ ...p, [q.id]: o.key }))} />
                          <span style={{ fontSize: 12 }}><b>{o.key}.</b> {o.text}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <button className="primary-btn full mt" onClick={submit} disabled={busy || !answeredAll}>{busy ? 'Scoring…' : answeredAll ? 'Submit answers' : 'Answer all questions to submit'}</button>
            </div>
          )}

          {result && (
            <div className="panel mt">
              <div className="panel-head"><div><h3>Your result</h3><p>Scored and saved on the server.</p></div><div className="score-ring" style={{ ['--pct' as string]: `${result.score}%` }}><div>{result.score}%</div></div></div>
              <div className="dimension-grid">
                <div className="dimension"><small>Correct</small><b>{result.correctCount}</b></div>
                <div className="dimension"><small>Incorrect</small><b>{result.incorrectCount}</b></div>
                <div className="dimension"><small>Total</small><b>{result.totalQuestions}</b></div>
              </div>
              <p><b>Strengths:</b> {result.strengths.length ? result.strengths.join(', ') : '—'}</p>
              <p><b>Improve:</b> {result.improvements.length ? result.improvements.join(', ') : '—'}</p>
              <p><b>Topic performance</b></p>
              <div className="chip-row">{result.topicPerformance.map((t) => <span className="chip" key={t.key}>{t.key}: {t.percentage}% ({t.correct}/{t.total})</span>)}</div>
              <p className="mt"><b>Difficulty performance</b></p>
              <div className="chip-row">{(result.difficultyPerformance ?? []).map((item) => <span className="chip" key={item.key}>{item.key}: {item.percentage}% ({item.correct}/{item.total})</span>)}</div>
              <button className="outline-btn mt" onClick={() => { setAssessment(null); setResult(null); }}>Take another</button>
            </div>
          )}

          <div className="section-heading mt"><div><h2>Assessment history</h2><p>Your past scores.</p></div></div>
          {history.length === 0 ? <Empty title="No assessments yet" hint="Your completed assessments will appear here." /> : (
            <div className="list-panel">
              {history.map((h) => (
                <button className="task-row history-row" key={h.id} onClick={() => void openHistoryResult(h.id)} disabled={historyBusy}>
                  <div className="task-main"><b>Score {h.score}%</b><small>{h.totalQuestions} questions · {new Date(h.createdAt).toLocaleDateString()}</small></div>
                  <span className="badge green">{h.score}%</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

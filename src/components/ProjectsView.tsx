import { useCallback, useEffect, useRef, useState } from 'react';
import { Code2, PlayCircle, Sparkles } from 'lucide-react';
import { apiClient } from '../services/api.js';
import { Empty, ErrorState, Loading, PageHeader } from './states.js';

interface Recommendation {
  id: string; title: string; category: string; difficulty: string; description: string;
  problemStatement: string; skillsRequired: string[]; technologies: string[];
  learningObjectives: string[]; milestones: string[]; duration: string; outcome: string; evaluationCriteria: string[];
}
interface StudentProject { id: string; title: string; status: string; progress: number; repoUrl: string | null }

export function ProjectsView() {
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [projects, setProjects] = useState<StudentProject[]>([]);
  const [career, setCareer] = useState('');
  const [difficulty, setDifficulty] = useState('BEGINNER');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const retryAction = useRef<() => void>(() => undefined);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [recs, mine] = await Promise.all([
        apiClient.get<{ projects: Recommendation[] }>('/projects/recommendations'),
        apiClient.get<{ projects: StudentProject[] }>('/projects'),
      ]);
      setRecommendations(recs.data?.projects ?? []);
      setProjects(mine.data?.projects ?? []);
    } catch (err) {
      retryAction.current = () => { void load(); };
      setError(err instanceof Error ? err.message : 'Failed to load projects.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const recommend = async () => {
    if (!career.trim() || busy) return;
    setBusy(true); setError(null);
    try {
      const res = await apiClient.post<{ projects: Recommendation[] }>('/projects/recommend', { careerTitle: career.trim(), difficulty, count: 3 }, { timeoutMs: 180_000 });
      setRecommendations(res.data?.projects ?? []);
    } catch (err) {
      retryAction.current = () => { void recommend(); };
      setError(err instanceof Error ? err.message : 'Recommendation failed.');
    } finally { setBusy(false); }
  };

  const start = async (rec: Recommendation) => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const response = await apiClient.post<{ project: StudentProject }>(`/projects/${rec.id}/start`);
      if (!response.data?.project) throw new Error('The server did not return the started project.');
      setProjects((current) => [response.data!.project, ...current.filter((project) => project.id !== response.data!.project.id)]);
    } catch (err) {
      retryAction.current = () => { void start(rec); };
      setError(err instanceof Error ? err.message : 'Could not start project.');
    } finally { setBusy(false); }
  };

  const update = async (project: StudentProject, progress: number) => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await apiClient.patch(`/projects/${project.id}/progress`, { progress });
      setProjects((prev) => prev.map((p) => p.id === project.id ? { ...p, progress } : p));
    } catch (err) {
      retryAction.current = () => { void update(project, progress); };
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally { setBusy(false); }
  };

  const complete = async (project: StudentProject) => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      await apiClient.post(`/projects/${project.id}/complete`);
      setProjects((prev) => prev.map((p) => p.id === project.id ? { ...p, status: 'COMPLETED', progress: 100 } : p));
    } catch (err) {
      retryAction.current = () => { void complete(project); };
      setError(err instanceof Error ? err.message : 'Completion failed.');
    } finally { setBusy(false); }
  };

  const query = search.trim().toLowerCase();
  const filteredRecommendations = recommendations.filter((project) => {
    const searchable = [
      project.title,
      project.category,
      project.description,
      project.problemStatement,
      ...project.skillsRequired,
      ...project.technologies,
      ...project.learningObjectives,
    ].join(' ').toLowerCase();
    return searchable.includes(query);
  });
  const filteredProjects = projects.filter((project) => `${project.title} ${project.status}`.toLowerCase().includes(query));

  return (
    <div className="content">
      <PageHeader eyebrow="CAREERPILOT WORKSPACE" title="Turn knowledge into proof." subtitle="Build real projects that demonstrate your skills." action={<Code2 size={20} />} />

      {error && <ErrorState message={error} onRetry={() => retryAction.current()} />}
      {loading ? <Loading /> : (
        <>
          <div className="panel">
            <div className="panel-head"><div><h3>Recommend projects</h3><p>Matched to your career and skill gaps.</p></div><Sparkles size={16} /></div>
            <div className="form-grid">
              <label className="field"><span>Target career</span><input value={career} onChange={(e) => setCareer(e.target.value)} placeholder="e.g. Full Stack Developer" /></label>
              <label className="field"><span>Difficulty</span>
                <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
                  {['BEGINNER', 'INTERMEDIATE', 'ADVANCED'].map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </label>
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <button className="primary-btn full" onClick={recommend} disabled={busy || !career.trim()}>{busy ? 'Finding…' : 'Recommend projects'}</button>
              </div>
            </div>
          </div>

          <div className="section-heading mt"><div><h2>Recommended for you</h2><p>AI-suggested, matched to your profile.</p></div></div>
          {(recommendations.length > 0 || projects.length > 0) && (
            <form className="form-grid" onSubmit={(event) => { event.preventDefault(); setSearch((current) => current.trim()); }}>
              <label className="field"><span>Search projects</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title, skill or technology" /></label>
              <button className="outline-btn" type="submit">Search</button>
            </form>
          )}
          {recommendations.length === 0 ? <Empty title="No recommendations yet" hint="Generate project ideas above." /> : filteredRecommendations.length === 0 ? <Empty title="No matching recommendations" hint="Try another search or project difficulty." /> : (
            <div className="list-panel">
              {filteredRecommendations.map((p) => (
                <div className="row-card" key={p.id}>
                  <div className="row-head">
                    <div><h3>{p.title}</h3><p>{p.description}</p></div>
                    <span className="badge">{p.difficulty}</span>
                  </div>
                  <div className="chip-row">{p.technologies.map((t) => <span className="chip" key={t}>{t}</span>)}</div>
                  <div className="row-head" style={{ marginTop: 8 }}>
                    <button className="text-btn" onClick={() => setExpanded(expanded === p.id ? null : p.id)}>{expanded === p.id ? 'Hide plan' : 'View plan'}</button>
                    <button className="primary-btn" onClick={() => start(p)} disabled={busy}><PlayCircle size={14} /> Start</button>
                  </div>
                  {expanded === p.id && (
                    <div className="mt">
                      <p><b>Problem:</b> {p.problemStatement}</p>
                      <p><b>Skills:</b></p><div className="chip-row">{p.skillsRequired.map((s) => <span className="chip" key={s}>{s}</span>)}</div>
                      <p><b>Milestones:</b></p>
                      <ul style={{ fontSize: 11, color: '#9198aa', paddingLeft: 18 }}>{p.milestones.map((m) => <li key={m}>{m}</li>)}</ul>
                      <p><b>Outcome:</b> {p.outcome} · <b>Duration:</b> {p.duration}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="section-heading mt"><div><h2>My projects</h2><p>Track what you are building.</p></div></div>
          {projects.length === 0 ? <Empty title="No projects started" hint="Start a recommended project to track it here." /> : filteredProjects.length === 0 ? <Empty title="No matching projects" hint="Try another project name or status." /> : (
            <div className="list-panel">
              {filteredProjects.map((p) => (
                <div className="row-card" key={p.id}>
                  <div className="row-head"><h3>{p.title}</h3><span className={`badge ${p.status === 'COMPLETED' ? 'green' : p.status === 'IN_PROGRESS' ? 'amber' : ''}`}>{p.status}</span></div>
                  <div className="progress-track"><i style={{ width: `${p.progress}%` }} /></div>
                  <div className="row-head" style={{ marginTop: 10 }}>
                    <span style={{ fontSize: 11, color: '#9198aa' }}>{p.progress}% complete</span>
                    {p.status !== 'COMPLETED' && (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button className="outline-btn" onClick={() => update(p, Math.min(100, p.progress + 25))} disabled={busy}>+25%</button>
                        <button className="primary-btn" onClick={() => complete(p)} disabled={busy}>Complete</button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

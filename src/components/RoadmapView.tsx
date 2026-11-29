import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpen, Pause, Play, Plus, Save, Sparkles } from 'lucide-react';
import { apiClient } from '../services/api.js';
import { Empty, ErrorState, Loading, PageHeader } from './states.js';

interface Task { id: string; week: number; title: string; description: string | null; type: string; skill: string | null; status: string; isMilestone: boolean }
interface Roadmap { id: string; careerTitle: string; durationWeeks: number; status: string; tasks: Task[] }
interface CareerPath { id: string; name: string }
interface Skill { id: string; name: string }
interface Profile { targetCareer: string | null; learningHoursPerWeek: number | null; skills: { skillId: string; proficiency: number; skill: Skill }[] }

export function RoadmapView() {
  const [roadmaps, setRoadmaps] = useState<Roadmap[]>([]);
  const [active, setActive] = useState<Roadmap | null>(null);
  const [career, setCareer] = useState('');
  const [weeks, setWeeks] = useState(8);
  const [studyHoursPerWeek, setStudyHoursPerWeek] = useState<number | ''>('');
  const [skillTags, setSkillTags] = useState<string[]>([]);
  const [skillInput, setSkillInput] = useState('');
  const [catalogCareers, setCatalogCareers] = useState<CareerPath[]>([]);
  const [catalogSkills, setCatalogSkills] = useState<Skill[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const prefilled = useRef(false);
  const [roadmapSearch, setRoadmapSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generationInFlight = useRef(false);
  const retryAction = useRef<() => void>(() => undefined);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [res, profileRes, careerRes, skillRes] = await Promise.all([
        apiClient.get<{ roadmaps: Roadmap[] }>('/roadmaps'),
        apiClient.get<{ profile: Profile }>('/profile').catch(() => null),
        apiClient.get<{ careerPaths: CareerPath[] }>('/career-paths').catch(() => null),
        apiClient.get<{ skills: Skill[] }>('/skills').catch(() => null),
      ]);
      const list = res.data?.roadmaps ?? [];
      const profile = profileRes?.data?.profile;
      setRoadmaps(list);
      setActive((prev) => prev ?? list[0] ?? null);
      setCareer((current) => current || profile?.targetCareer || list[0]?.careerTitle || '');
      setStudyHoursPerWeek((current) => current || profile?.learningHoursPerWeek || '');
      setCatalogCareers(careerRes?.data?.careerPaths ?? []);
      setCatalogSkills(skillRes?.data?.skills ?? []);
      if (profile && !prefilled.current) {
        prefilled.current = true;
        setSkillTags(profile.skills.map((entry) => entry.skill.name));
      }
    } catch (err) {
      retryAction.current = () => { void load(); };
      setError(err instanceof Error ? err.message : 'Failed to load roadmaps.');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const addSkill = () => {
    const value = skillInput.trim();
    if (!value) return;
    setSkillTags((prev) => prev.some((s) => s.toLowerCase() === value.toLowerCase()) ? prev : [...prev, value]);
    setSkillInput('');
    setProfileSaved(false);
  };

  const generate = async () => {
    if (!career.trim() || generationInFlight.current) return;
    generationInFlight.current = true;
    const startedAt = performance.now();
    const requestInitiatedAt = new Date().toISOString();
    setBusy(true); setError(null); setProfileSaved(false);
    try {
      const res = await apiClient.post<{ roadmap: Roadmap }>('/roadmaps/generate', {
        careerTitle: career.trim(),
        durationWeeks: weeks,
        ...(studyHoursPerWeek !== '' ? { studyHoursPerWeek } : {}),
        ...(skillTags.length ? { skills: skillTags } : {}),
      }, { timeoutMs: 270_000 });
      const roadmap = res.data?.roadmap;
      if (!roadmap) throw new Error('The server completed the request without returning a roadmap.');
      setActive(roadmap);
      setRoadmaps((prev) => [roadmap, ...prev]);
      console.info('[roadmap-generation] frontend request timing', {
        requestInitiatedAt,
        requestMs: Math.round(performance.now() - startedAt),
        succeeded: true,
      });
    } catch (err) {
      retryAction.current = () => { void generate(); };
      setError(err instanceof Error ? err.message : 'Generation failed.');
      console.info('[roadmap-generation] frontend request timing', {
        requestInitiatedAt,
        requestMs: Math.round(performance.now() - startedAt),
        succeeded: false,
      });
    } finally {
      generationInFlight.current = false;
      setBusy(false);
    }
  };

  const saveToProfile = async () => {
    if (savingProfile || !catalogSkills.length) return;
    const payload: Record<string, unknown> = {};
    if (career.trim()) payload.targetCareer = career.trim();
    if (studyHoursPerWeek !== '' && Number.isInteger(studyHoursPerWeek)) payload.learningHoursPerWeek = studyHoursPerWeek;
    const byName = new Map(catalogSkills.map((skill) => [skill.name.toLowerCase(), skill.id]));
    const skills = skillTags.flatMap((name) => {
      const id = byName.get(name.toLowerCase());
      return id ? [{ skillId: id, proficiency: 3 }] : [];
    });
    if (skills.length) payload.skills = skills;
    if (Object.keys(payload).length === 0) { setError('Nothing to save yet. Enter a detail first.'); return; }
    setSavingProfile(true); setError(null);
    try {
      await apiClient.patch('/profile', payload);
      setProfileSaved(true);
    } catch (err) {
      retryAction.current = () => { void saveToProfile(); };
      setError(err instanceof Error ? err.message : 'Could not save to your profile.');
    } finally { setSavingProfile(false); }
  };

  const toggleTask = async (task: Task) => {
    if (!active) return;
    const next = task.status === 'DONE' ? 'PENDING' : 'DONE';
    setBusy(true); setError(null);
    try {
      const res = await apiClient.patch<{ task: Task }>(`/roadmaps/tasks/${task.id}`, { status: next });
      const updated = res.data?.task;
      setActive((prev) => prev ? { ...prev, tasks: prev.tasks.map((t) => t.id === task.id && updated ? updated : t) } : prev);
      setRoadmaps((prev) => prev.map((r) => r.id === active.id ? { ...r, tasks: r.tasks.map((t) => t.id === task.id && updated ? updated : t) } : r));
    } catch (err) {
      retryAction.current = () => { void toggleTask(task); };
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally { setBusy(false); }
  };

  const setStatus = async (status: 'PAUSED' | 'ACTIVE') => {
    if (!active) return;
    setBusy(true); setError(null);
    try {
      await apiClient.post(`/roadmaps/${active.id}/${status === 'PAUSED' ? 'pause' : 'resume'}`);
      setActive((prev) => prev ? { ...prev, status } : prev);
      setRoadmaps((prev) => prev.map((r) => r.id === active.id ? { ...r, status } : r));
    } catch (err) {
      retryAction.current = () => { void setStatus(status); };
      setError(err instanceof Error ? err.message : 'Status update failed.');
    } finally { setBusy(false); }
  };

  const weeks_ = active ? [...new Set(active.tasks.map((t) => t.week))].sort((a, b) => a - b) : [];
  const done = active ? active.tasks.filter((t) => t.status === 'DONE').length : 0;
  const filteredRoadmaps = roadmaps.filter((roadmap) => {
    const matchesText = roadmap.careerTitle.toLowerCase().includes(roadmapSearch.trim().toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || roadmap.status === statusFilter;
    return matchesText && matchesStatus;
  });

  return (
    <div className="content">
      <PageHeader eyebrow="YOUR PERSONAL LEARNING PATH" title="My learning roadmap" subtitle="A focused path from where you are to where you want to be." action={<BookOpen size={20} />} />

      {error && <ErrorState message={error} onRetry={() => retryAction.current()} />}
      {loading ? <Loading /> : (
        <>
          <div className="panel">
            <div className="panel-head"><div><h3>Generate a roadmap</h3><p>Personalised to your skills, target role and available time. Saved profile details are prefilled when available.</p></div><Sparkles size={16} /></div>
            <div className="form-grid">
              <label className="field"><span>Target career role</span>
                <input value={career} list="roadmap-careers" maxLength={160} placeholder="e.g. AI / ML Engineer" onChange={(e) => { setCareer(e.target.value); setProfileSaved(false); }} />
                <datalist id="roadmap-careers">{catalogCareers.map((c) => <option key={c.id} value={c.name} />)}</datalist>
              </label>
              <label className="field"><span>Available study hours per week</span><input type="number" min={1} max={60} value={studyHoursPerWeek} onChange={(e) => { setStudyHoursPerWeek(e.target.value ? Number(e.target.value) : ''); setProfileSaved(false); }} placeholder="e.g. 10" /></label>
              <label className="field"><span>Roadmap duration</span>
                <select value={[4, 8, 12].includes(weeks) ? String(weeks) : 'custom'} onChange={(e) => {
                  if (e.target.value === 'custom') setWeeks((current) => [4, 8, 12].includes(current) ? 6 : current);
                  else setWeeks(Number(e.target.value));
                }}>
                  {[4, 8, 12].map((w) => <option key={w} value={w}>{w} weeks</option>)}
                  <option value="custom">Custom duration</option>
                </select>
              </label>
              {![4, 8, 12].includes(weeks) && (
                <label className="field"><span>Custom duration (1–52 weeks)</span>
                  <input type="number" min={1} max={52} value={weeks} onChange={(e) => setWeeks(Number(e.target.value))} />
                </label>
              )}
            </div>

            <div className="field mt"><span>Current technical skills</span>
              <div className="chip-row" style={{ marginBottom: 8 }}>
                {skillTags.map((tag) => (
                  <span className="chip" key={tag}>{tag}
                    <button className="icon-btn" type="button" title={`Remove ${tag}`} aria-label={`Remove ${tag}`} onClick={() => { setSkillTags((prev) => prev.filter((s) => s !== tag)); setProfileSaved(false); }} style={{ marginLeft: 6 }}>×</button>
                  </span>
                ))}
              </div>
              <div className="chip-row">
                <input value={skillInput} maxLength={80} placeholder="Add a skill, e.g. Python" onChange={(e) => setSkillInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }} />
                <button className="outline-btn" type="button" onClick={addSkill} disabled={!skillInput.trim()}><Plus size={14} /> Add</button>
              </div>
            </div>

            {busy && <p role="status" aria-live="polite">AI is creating and validating your personalised roadmap. This may take a little while; you can safely wait here.</p>}

            <div className="row-head mt">
              {profileSaved && <span role="status" className="badge green">Saved to profile</span>}
              <div className="chip-row" style={{ marginLeft: 'auto' }}>
                <button className="outline-btn" type="button" onClick={() => void saveToProfile()} disabled={savingProfile || busy}>{savingProfile ? 'Saving…' : 'Save to My Profile'}</button>
                <button className="primary-btn" type="button" onClick={() => void generate()} disabled={busy || !career.trim() || !Number.isInteger(weeks) || weeks < 1 || weeks > 52 || (studyHoursPerWeek !== '' && (!Number.isInteger(studyHoursPerWeek) || studyHoursPerWeek < 1 || studyHoursPerWeek > 60))}>{busy ? 'Building…' : 'Generate My Roadmap'}</button>
              </div>
            </div>
          </div>

          {active && (
            <div className="panel mt">
              <div className="panel-head">
                <div><h3>{active.careerTitle}</h3><p>{active.durationWeeks}-week plan · {done}/{active.tasks.length} tasks done</p></div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {active.status === 'PAUSED'
                    ? <button className="outline-btn" onClick={() => setStatus('ACTIVE')} disabled={busy}><Play size={14} /> Resume</button>
                    : <button className="outline-btn" onClick={() => setStatus('PAUSED')} disabled={busy}><Pause size={14} /> Pause</button>}
                  <span className={`badge ${active.status === 'ACTIVE' ? 'green' : 'amber'}`}>{active.status}</span>
                </div>
              </div>
              <div className="progress-track"><i style={{ width: `${active.tasks.length ? Math.round((done / active.tasks.length) * 100) : 0}%` }} /></div>
              <div className="list-panel">
                {weeks_.map((w) => (
                  <div key={w}>
                    <div className="section-heading" style={{ margin: '8px 0' }}><div><h3>Week {w}{active.tasks.find((t) => t.week === w)?.isMilestone ? ' · milestone' : ''}</h3></div></div>
                    {active.tasks.filter((t) => t.week === w).map((t) => (
                      <div className={`task-row ${t.status === 'DONE' ? 'done' : ''}`} key={t.id} style={{ marginBottom: 8 }}>
                        <div className="task-main">
                          <b>{t.title} {t.isMilestone ? '★' : ''}</b>
                          <small>{t.type}{t.skill ? ` · ${t.skill}` : ''}{t.description ? ` — ${t.description}` : ''}</small>
                        </div>
                        <button className={`task-check-btn ${t.status === 'DONE' ? '' : 'pending'}`} onClick={() => toggleTask(t)} disabled={busy}>{t.status === 'DONE' ? 'Done' : 'Mark done'}</button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="section-heading mt"><div><h2>All roadmaps</h2><p>Switch between your plans.</p></div></div>
          {roadmaps.length > 0 && (
            <form className="form-grid" onSubmit={(event) => { event.preventDefault(); setRoadmapSearch((current) => current.trim()); }}>
              <label className="field"><span>Search roadmaps</span><input type="search" value={roadmapSearch} onChange={(event) => setRoadmapSearch(event.target.value)} placeholder="Search by target career" /></label>
              <label className="field"><span>Status</span>
                <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                  <option value="ALL">All statuses</option>
                  <option value="ACTIVE">Active</option>
                  <option value="PAUSED">Paused</option>
                  <option value="COMPLETED">Completed</option>
                </select>
              </label>
              <button className="outline-btn" type="submit">Search</button>
            </form>
          )}
          {roadmaps.length === 0 ? <Empty title="No roadmaps yet" hint="Generate your first roadmap above." /> : filteredRoadmaps.length === 0 ? <Empty title="No matching roadmaps" hint="Try another career name or status." /> : (
            <div className="list-panel">
              {filteredRoadmaps.map((r) => (
                <button className="task-row" type="button" key={r.id} style={{ width: '100%', color: 'inherit', textAlign: 'left' }} onClick={() => setActive(r)} aria-pressed={active?.id === r.id}>
                  <div className="task-main"><b>{r.careerTitle}</b><small>{r.durationWeeks} weeks · {r.tasks.filter((t) => t.status === 'DONE').length}/{r.tasks.length} done</small></div>
                  <span className={`badge ${r.status === 'ACTIVE' ? 'green' : 'amber'}`}>{r.status}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
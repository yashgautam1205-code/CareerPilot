import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw, Save, Sparkles, Target } from 'lucide-react';
import { apiClient } from '../services/api.js';
import { Empty, ErrorState, Loading, PageHeader } from './states.js';

interface Gap {
  skillName: string;
  currentProficiency: number;
  requiredProficiency: number;
  gapLevel: string;
  priority: string;
  reason: string;
  resources: string[];
}
interface Report { id: string; careerTitle: string; overallReadiness: number; summary: string; gaps: Gap[]; createdAt: string }
interface CareerPath { id: string; name: string }
interface Skill { id: string; name: string }
interface Profile {
  targetCareer: string | null;
  experienceLevel: string | null;
  technicalInterests: string[];
  skills: { skillId: string; proficiency: number; skill: Skill }[];
}

type Experience = '' | 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';

export function SkillGapAnalysis() {
  const [reports, setReports] = useState<Report[]>([]);
  const [active, setActive] = useState<Report | null>(null);
  const [career, setCareer] = useState('');
  const [skillTags, setSkillTags] = useState<string[]>([]);
  const [skillInput, setSkillInput] = useState('');
  const [experience, setExperience] = useState<Experience>('');
  const [knowledge, setKnowledge] = useState('');
  const [catalogCareers, setCatalogCareers] = useState<CareerPath[]>([]);
  const [catalogSkills, setCatalogSkills] = useState<Skill[]>([]);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const prefilled = useRef(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retryAction = useRef<() => void>(() => undefined);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [res, profileRes, careerRes, skillRes] = await Promise.all([
        apiClient.get<{ reports: Report[] }>('/skill-gaps'),
        apiClient.get<{ profile: Profile }>('/profile').catch(() => null),
        apiClient.get<{ careerPaths: CareerPath[] }>('/career-paths').catch(() => null),
        apiClient.get<{ skills: Skill[] }>('/skills').catch(() => null),
      ]);
      const list = res.data?.reports ?? [];
      setReports(list);
      setActive((prev) => prev ?? list[0] ?? null);
      setCareer((current) => current || list[0]?.careerTitle || '');
      setCatalogCareers(careerRes?.data?.careerPaths ?? []);
      setCatalogSkills(skillRes?.data?.skills ?? []);
      const profile = profileRes?.data?.profile;
      if (profile && !prefilled.current) {
        prefilled.current = true;
        setCareer((current) => current || profile.targetCareer || '');
        setExperience((profile.experienceLevel as Experience | null) ?? '');
        setSkillTags(profile.skills.map((entry) => entry.skill.name));
      }
    } catch (err) {
      retryAction.current = () => { void load(); };
      setError(err instanceof Error ? err.message : 'Failed to load reports.');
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

  const analyze = async () => {
    if (!career.trim() || busy) return;
    const skills = skillInput.trim()
      ? [...skillTags, skillInput.trim()]
      : skillTags;
    setBusy(true); setError(null); setProfileSaved(false);
    try {
      const res = await apiClient.post<{ report: Report }>('/skill-gaps/analyze', {
        careerTitle: career.trim(),
        ...(skills.length ? { skills } : {}),
        ...(experience ? { experienceLevel: experience } : {}),
        ...(knowledge.trim() ? { additionalKnowledge: knowledge.trim() } : {}),
      }, { timeoutMs: 210_000 });
      const report = res.data?.report ?? null;
      setActive(report);
      if (report) setReports((prev) => [report, ...prev]);
    } catch (err) {
      retryAction.current = () => { void analyze(); };
      setError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally { setBusy(false); }
  };

  const refresh = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const res = await apiClient.post<{ report: Report }>('/skill-gaps/refresh', active ? { skillGapId: active.id } : {}, { timeoutMs: 210_000 });
      const report = res.data?.report ?? null;
      setActive(report);
      if (report) setReports((prev) => [report, ...prev.filter((r) => r.id !== report.id)]);
    } catch (err) {
      retryAction.current = () => { void refresh(); };
      setError(err instanceof Error ? err.message : 'Refresh failed.');
    } finally { setBusy(false); }
  };

  const saveToProfile = async () => {
    if (savingProfile || !catalogSkills.length) return;
    const payload: Record<string, unknown> = {};
    if (career.trim()) payload.targetCareer = career.trim();
    if (experience) payload.experienceLevel = experience;
    const proficiency = experience === 'ADVANCED' ? 4 : experience === 'INTERMEDIATE' ? 3 : 2;
    const byName = new Map(catalogSkills.map((skill) => [skill.name.toLowerCase(), skill.id]));
    const skills = skillTags.flatMap((name) => {
      const id = byName.get(name.toLowerCase());
      return id ? [{ skillId: id, proficiency }] : [];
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

  const priorityClass = (p: string) => p === 'HIGH' ? 'red' : p === 'MEDIUM' ? 'amber' : 'green';

  return (
    <div className="content">
      <PageHeader eyebrow="CAREERPILOT WORKSPACE" title="See the gaps. Close them." subtitle="Evidence-based skill gaps for your target career." action={<Target size={20} />} />

      {error && <ErrorState message={error} onRetry={() => retryAction.current()} />}
      {loading ? <Loading /> : (
        <>
          <div className="panel">
            <div className="panel-head"><div><h3>Analyse skill gaps</h3><p>Enter your target role and current skills directly. Saved profile details are prefilled when available.</p></div><Sparkles size={16} /></div>
            <div className="form-grid">
              <label className="field"><span>Target career role</span>
                <input value={career} list="skill-gap-careers" maxLength={160} placeholder="e.g. Full Stack Developer" onChange={(e) => { setCareer(e.target.value); setProfileSaved(false); }} />
                <datalist id="skill-gap-careers">{catalogCareers.map((c) => <option key={c.id} value={c.name} />)}</datalist>
              </label>
              <label className="field"><span>Experience level</span>
                <select value={experience} onChange={(e) => { setExperience(e.target.value as Experience); setProfileSaved(false); }}>
                  <option value="">Not specified</option>
                  <option value="BEGINNER">Beginner</option>
                  <option value="INTERMEDIATE">Intermediate</option>
                  <option value="ADVANCED">Advanced</option>
                </select>
              </label>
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
                <input value={skillInput} maxLength={80} placeholder="Add a skill, e.g. HTML" onChange={(e) => setSkillInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkill(); } }} />
                <button className="outline-btn" type="button" onClick={addSkill} disabled={!skillInput.trim()}><Plus size={14} /> Add</button>
              </div>
            </div>

            <label className="field mt"><span>Additional knowledge (optional)</span>
              <textarea value={knowledge} maxLength={2000} rows={3} placeholder="Describe your practical experience or current knowledge…" onChange={(e) => { setKnowledge(e.target.value); setProfileSaved(false); }} />
            </label>

            <div className="row-head mt">
              {profileSaved && <span role="status" className="badge green">Saved to profile</span>}
              <div className="chip-row" style={{ marginLeft: 'auto' }}>
                <button className="outline-btn" type="button" onClick={() => void saveToProfile()} disabled={savingProfile || busy}>{savingProfile ? 'Saving…' : 'Save to My Profile'}</button>
                <button className="primary-btn" type="button" onClick={() => void analyze()} disabled={busy || !career.trim()}>{busy ? 'Analysing…' : 'Analyze My Skill Gaps'}</button>
              </div>
            </div>
          </div>

          {active && (
            <div className="panel mt">
              <div className="panel-head">
                <div><h3>{active.careerTitle}</h3><p>Overall readiness</p></div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div className="score-ring" style={{ ['--pct' as string]: `${active.overallReadiness}%` }}><div>{active.overallReadiness}%</div></div>
                  <button className="outline-btn" onClick={refresh} disabled={busy}><RefreshCw size={14} /> Refresh</button>
                </div>
              </div>
              <p>{active.summary}</p>
              <div className="list-panel">
                {active.gaps.map((g) => (
                  <div className="row-card" key={g.skillName}>
                    <div className="row-head">
                      <h3>{g.skillName}</h3>
                      <span className={`badge ${priorityClass(g.priority)}`}>{g.priority}</span>
                    </div>
                    <p>{g.reason}</p>
                    <div className="chip-row">
                      <span className="chip">Current {g.currentProficiency}/5</span>
                      <span className="chip">Required {g.requiredProficiency}/5</span>
                      <span className="chip">{g.gapLevel}</span>
                    </div>
                    {g.resources.length > 0 && <div className="chip-row">{g.resources.map((r) => <span className="chip" key={r}>{r}</span>)}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="section-heading mt"><div><h2>Past reports</h2><p>Re-analyse anytime to refresh.</p></div></div>
          {reports.length === 0 ? <Empty title="No reports yet" hint="Run an analysis to see your gaps." /> : (
            <div className="list-panel">
              {reports.map((r) => (
                <button className="task-row" type="button" key={r.id} style={{ width: '100%', color: 'inherit', textAlign: 'left' }} onClick={() => setActive(r)} aria-pressed={active?.id === r.id}>
                  <div className="task-main"><b>{r.careerTitle}</b><small>{new Date(r.createdAt).toLocaleString()}</small></div>
                  <span className="badge green">{r.overallReadiness}%</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
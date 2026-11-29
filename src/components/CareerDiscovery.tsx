import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Compass, Save, Sparkles } from 'lucide-react';
import { apiClient } from '../services/api.js';
import { Empty, ErrorState, Loading, PageHeader } from './states.js';

interface Recommendation {
  id: string;
  careerTitle: string;
  careerSlug: string;
  description: string;
  whySuits: string;
  compatibilityScore: number;
  requiredTechnicalSkills: string[];
  requiredSoftSkills: string[];
  industryOpportunities: string[];
  learningDirection: string;
  nextSteps: string[];
}
interface SavedCareer { id: string; careerTitle: string; careerSlug: string }
interface Skill { id: string; name: string; category: string }
interface Profile {
  degreeProgram: string | null;
  branch: string | null;
  semester: number | null;
  educationLevel: string | null;
  targetCareer: string | null;
  technicalInterests: string[];
  skills: { skillId: string; proficiency: number; skill: Skill }[];
}
interface DirectForm {
  degreeProgram: string;
  branch: string;
  academicYear: string;
  interests: string;
  skills: string;
  goal: string;
}

const emptyForm: DirectForm = { degreeProgram: '', branch: '', academicYear: '', interests: '', skills: '', goal: '' };

function splitList(value: string): string[] {
  return [...new Map(value.split(',').map((item) => item.trim()).filter(Boolean)
    .map((item) => [item.toLowerCase(), item])).values()];
}

export function CareerDiscovery() {
  const [items, setItems] = useState<Recommendation[]>([]);
  const [interests, setInterests] = useState<SavedCareer[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [comparison, setComparison] = useState<Recommendation[] | null>(null);
  const [search, setSearch] = useState('');
  const [minimumMatch, setMinimumMatch] = useState(0);
  const retryAction = useRef<() => void>(() => undefined);

  const [form, setForm] = useState<DirectForm>(emptyForm);
  const [catalogSkills, setCatalogSkills] = useState<Skill[]>([]);
  const [directBusy, setDirectBusy] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const prefilled = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [recs, saved, profileRes, skillRes] = await Promise.all([
        apiClient.get<{ recommendations: Recommendation[] }>('/careers/recommendations'),
        apiClient.get<{ interests: SavedCareer[] }>('/careers/interests'),
        apiClient.get<{ profile: Profile }>('/profile').catch(() => null),
        apiClient.get<{ skills: Skill[] }>('/skills').catch(() => null),
      ]);
      setItems(recs.data?.recommendations ?? []);
      setInterests(saved.data?.interests ?? []);
      setCatalogSkills(skillRes?.data?.skills ?? []);
      const profile = profileRes?.data?.profile;
      if (profile && !prefilled.current) {
        prefilled.current = true;
        setForm({
          degreeProgram: profile.degreeProgram ?? '',
          branch: profile.branch ?? '',
          academicYear: profile.semester ? `Semester ${profile.semester}` : '',
          interests: profile.technicalInterests.join(', '),
          skills: profile.skills.map((entry) => entry.skill.name).join(', '),
          goal: profile.targetCareer ?? '',
        });
      }
    } catch (err) {
      retryAction.current = () => { void load(); };
      setError(err instanceof Error ? err.message : 'Failed to load recommendations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const generate = async () => {
    if (generating) return;
    setGenerating(true);
    setError(null);
    setProfileSaved(false);
    try {
      const res = await apiClient.post<{ recommendations: Recommendation[] }>('/careers/recommendations', {}, { timeoutMs: 180_000 });
      setItems(res.data?.recommendations ?? []);
      setSelected([]);
      setComparison(null);
    } catch (err) {
      retryAction.current = () => { void generate(); };
      setError(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const generateFromForm = async () => {
    if (directBusy) return;
    const body: Record<string, unknown> = {};
    const parsedInterests = splitList(form.interests);
    const parsedSkills = splitList(form.skills);
    if (form.degreeProgram.trim()) body.degreeProgram = form.degreeProgram.trim();
    if (form.branch.trim()) body.branch = form.branch.trim();
    if (form.academicYear.trim()) body.academicYear = form.academicYear.trim();
    if (parsedInterests.length) body.interests = parsedInterests;
    if (parsedSkills.length) body.skills = parsedSkills;
    if (form.goal.trim()) body.goal = form.goal.trim();
    if (Object.keys(body).length === 0) {
      setError('Enter at least one career detail to find matches.');
      return;
    }
    setDirectBusy(true);
    setError(null);
    setProfileSaved(false);
    try {
      const res = await apiClient.post<{ recommendations: Recommendation[] }>('/careers/recommendations', body, { timeoutMs: 180_000 });
      setItems(res.data?.recommendations ?? []);
      setSelected([]);
      setComparison(null);
    } catch (err) {
      retryAction.current = () => { void generateFromForm(); };
      setError(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setDirectBusy(false);
    }
  };

  const saveToProfile = async () => {
    if (savingProfile || !catalogSkills.length) return;
    const payload: Record<string, unknown> = {};
    if (form.degreeProgram.trim()) payload.degreeProgram = form.degreeProgram.trim();
    if (form.branch.trim()) payload.branch = form.branch.trim();
    const year = form.academicYear.trim();
    const semester = Number(year.replace(/[^0-9]/g, ''));
    if (Number.isInteger(semester) && semester >= 1 && semester <= 16) payload.semester = semester;
    const parsedInterests = splitList(form.interests);
    if (parsedInterests.length) payload.technicalInterests = parsedInterests;
    const goal = form.goal.trim();
    if (goal && !/^(not sure|undecided|exploring)$/i.test(goal)) payload.targetCareer = goal;
    const parsedSkills = splitList(form.skills);
    if (parsedSkills.length) {
      const byName = new Map(catalogSkills.map((skill) => [skill.name.toLowerCase(), skill.id]));
      const skills = parsedSkills.flatMap((name) => {
        const id = byName.get(name.toLowerCase());
        return id ? [{ skillId: id, proficiency: 3 }] : [];
      });
      if (skills.length) payload.skills = skills;
    }
    if (Object.keys(payload).length === 0) {
      setError('Nothing to save yet. Enter a detail first.');
      return;
    }
    setSavingProfile(true);
    setError(null);
    try {
      await apiClient.patch('/profile', payload);
      setProfileSaved(true);
    } catch (err) {
      retryAction.current = () => { void saveToProfile(); };
      setError(err instanceof Error ? err.message : 'Could not save to your profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const toggleCompare = (id: string) => {
    setSelected((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(-4));
  };

  const compare = async () => {
    setError(null);
    try {
      const slugs = items.filter((i) => selected.includes(i.id)).map((i) => i.careerSlug);
      const res = await apiClient.post<{ recommendations: Recommendation[] }>('/careers/compare', { careerSlugs: slugs });
      setComparison(res.data?.recommendations ?? []);
    } catch (err) {
      retryAction.current = () => { void compare(); };
      setError(err instanceof Error ? err.message : 'Comparison failed.');
    }
  };

  const save = async (item: Recommendation) => {
    setError(null);
    try {
      await apiClient.post('/careers/interests', { careerTitle: item.careerTitle, careerSlug: item.careerSlug });
      const saved = await apiClient.get<{ interests: SavedCareer[] }>('/careers/interests');
      setInterests(saved.data?.interests ?? []);
    } catch (err) {
      retryAction.current = () => { void save(item); };
      setError(err instanceof Error ? err.message : 'Could not save interest.');
    }
  };

  const remove = async (slug: string) => {
    try {
      await apiClient.delete(`/careers/interests/${slug}`);
      setInterests((prev) => prev.filter((i) => i.careerSlug !== slug));
    } catch (err) {
      retryAction.current = () => { void remove(slug); };
      setError(err instanceof Error ? err.message : 'Could not remove interest.');
    }
  };

  const query = search.trim().toLowerCase();
  const queryTokens = query
    .split(/[\s,]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 2);
  const filteredItems = items.filter((item) => {
    const searchable = [
      item.careerTitle,
      item.description,
      item.whySuits,
      ...item.requiredTechnicalSkills,
      ...item.requiredSoftSkills,
      ...item.industryOpportunities,
    ].join(' ').toLowerCase();
    const matchesSearch = queryTokens.length === 0 || queryTokens.some((token) => searchable.includes(token));
    return item.compatibilityScore >= minimumMatch && matchesSearch;
  });
  const savedSlugs = new Set(interests.map((interest) => interest.careerSlug));

  return (
    <div className="content">
      <PageHeader
        eyebrow="CAREERPILOT WORKSPACE"
        title="Find the work that feels like you."
        subtitle="Explore AI-matched careers based on your profile, skills and goals."
        action={<button className="primary-btn" onClick={generate} disabled={generating || directBusy}><Sparkles size={15} /> {generating ? 'Matching…' : 'Find my matches'}</button>}
      />

      {error && <ErrorState message={error} onRetry={() => retryAction.current()} />}

      <section className="panel">
        <div className="panel-head"><div><h3>Your career details</h3><p>Enter details directly to get matches without leaving this page. Saved profile details are prefilled.</p></div><Sparkles size={16} /></div>
        <div className="form-grid">
          <label className="field"><span>Education / Degree</span><input value={form.degreeProgram} maxLength={160} placeholder="e.g. B.Tech Computer Science" onChange={(e) => { setForm((f) => ({ ...f, degreeProgram: e.target.value })); setProfileSaved(false); }} /></label>
          <label className="field"><span>Branch / Specialization</span><input value={form.branch} maxLength={160} placeholder="e.g. Computer Science" onChange={(e) => { setForm((f) => ({ ...f, branch: e.target.value })); setProfileSaved(false); }} /></label>
          <label className="field"><span>Academic Year</span><input value={form.academicYear} maxLength={40} placeholder="e.g. 2nd Year" onChange={(e) => { setForm((f) => ({ ...f, academicYear: e.target.value })); setProfileSaved(false); }} /></label>
          <label className="field"><span>Career Goal</span><input value={form.goal} maxLength={160} placeholder="Not sure yet" onChange={(e) => { setForm((f) => ({ ...f, goal: e.target.value })); setProfileSaved(false); }} /></label>
          <label className="field"><span>Interests (comma separated)</span><input value={form.interests} maxLength={1600} placeholder="e.g. Artificial Intelligence, Problem Solving" onChange={(e) => { setForm((f) => ({ ...f, interests: e.target.value })); setProfileSaved(false); }} /></label>
          <label className="field"><span>Current Technical Skills (comma separated)</span><input value={form.skills} maxLength={1600} placeholder="e.g. Python, Basic Mathematics" onChange={(e) => { setForm((f) => ({ ...f, skills: e.target.value })); setProfileSaved(false); }} /></label>
        </div>
        <div className="row-head mt">
          {profileSaved && <span role="status" className="badge green">Saved to profile</span>}
          <div className="chip-row" style={{ marginLeft: 'auto' }}>
            <button className="outline-btn" type="button" onClick={() => void saveToProfile()} disabled={savingProfile || directBusy}>{savingProfile ? 'Saving…' : 'Save to My Profile'}</button>
            <button className="primary-btn" type="button" onClick={() => void generateFromForm()} disabled={directBusy || generating}>{directBusy ? 'Matching…' : 'Find My Career Matches'} <ArrowRight size={15} /></button>
          </div>
        </div>
      </section>

      {loading ? <Loading label="Loading your matches…" /> : items.length === 0 ? (
        <Empty title="No matches yet" hint="Generate AI career recommendations to get started." />
      ) : (
        <>
        <form className="form-grid" onSubmit={(event) => { event.preventDefault(); setSearch((current) => current.trim()); }}>
          <label className="field"><span>Search careers and skills</span><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="e.g. data, Python, healthcare" /></label>
          <label className="field"><span>Minimum compatibility</span>
            <select value={minimumMatch} onChange={(event) => setMinimumMatch(Number(event.target.value))}>
              <option value={0}>Any match score</option>
              <option value={70}>70% and above</option>
              <option value={85}>85% and above</option>
            </select>
          </label>
          <button className="outline-btn" type="submit">Search</button>
        </form>
        {filteredItems.length === 0 ? <Empty title="No matching careers" hint="Try a different search or lower the compatibility filter." /> : <div className="list-panel">
          {filteredItems.map((item) => (
            <div className="row-card" key={item.id}>
              <div className="row-head">
                <div>
                  <h3>{item.careerTitle}</h3>
                  <p>{item.description}</p>
                </div>
                <span className="badge green">{item.compatibilityScore}% match</span>
              </div>
              <div className="chip-row">
                {item.requiredTechnicalSkills.map((s) => <span className="chip" key={s}>{s}</span>)}
              </div>
              <div className="row-head" style={{ marginTop: 10 }}>
                <div className="chip-row" style={{ margin: 0 }}>
                  <button className="text-btn" onClick={() => setExpanded(expanded === item.id ? null : item.id)}>{expanded === item.id ? 'Hide details' : 'View details'} <ArrowRight size={14} /></button>
                  <button className="text-btn" onClick={() => toggleCompare(item.id)}>{selected.includes(item.id) ? 'Selected' : 'Compare'}</button>
                  <button className="text-btn" onClick={() => void save(item)} disabled={savedSlugs.has(item.careerSlug)}>{savedSlugs.has(item.careerSlug) ? 'Saved' : 'Save interest'}</button>
                </div>
              </div>
              {expanded === item.id && (
                <div className="mt">
                  <p><b>Why it suits you:</b> {item.whySuits}</p>
                  <p><b>Learning direction:</b> {item.learningDirection}</p>
                  <div className="chip-row">{item.industryOpportunities.map((o) => <span className="chip" key={o}>{o}</span>)}</div>
                  <p><b>Next steps:</b></p>
                  <ul className="chip-row" style={{ flexDirection: 'column' }}>{item.nextSteps.map((s) => <li key={s} style={{ fontSize: 11, color: '#9198aa' }}>{s}</li>)}</ul>
                </div>
              )}
            </div>
          ))}
        </div>}
        </>
      )}

      {selected.length >= 2 && (
        <div className="panel mt">
          <div className="panel-head"><div><h3>Compare selected careers</h3><p>{selected.length} selected</p></div><button className="primary-btn" onClick={compare}>Compare now</button></div>
          {comparison && (
            <div className="grid-2 mt">
              {comparison.map((c) => (
                <div className="row-card" key={c.id}>
                  <div className="row-head"><h3>{c.careerTitle}</h3><span className="badge green">{c.compatibilityScore}%</span></div>
                  <p>{c.whySuits}</p>
                  <div className="chip-row">{c.requiredTechnicalSkills.map((s) => <span className="chip" key={s}>{s}</span>)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="section-heading mt"><div><h2>Saved interests</h2><p>Careers you want to keep an eye on.</p></div><Compass size={18} /></div>
      {interests.length === 0 ? <Empty title="No saved interests" hint="Save a career to track it here." /> : (
        <div className="list-panel">
          {interests.map((i) => (
            <div className="task-row" key={i.id}>
              <div className="task-main"><b>{i.careerTitle}</b></div>
              <button className="task-check-btn pending" onClick={() => remove(i.careerSlug)}>Remove</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
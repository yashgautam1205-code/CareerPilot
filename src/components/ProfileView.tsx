import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Save, Trash2, UserRound } from 'lucide-react';
import { apiClient } from '../services/api.js';
import { Empty, ErrorState, Loading, PageHeader } from './states.js';

interface Skill { id: string; name: string; category: string }
interface CareerPath { id: string; name: string; description: string }
type GoalStatus = 'ACTIVE' | 'COMPLETED' | 'PAUSED';
interface LearningGoal { id: string; title: string; description: string | null; targetDate: string | null; status: GoalStatus }
interface GoalDraft { title: string; description: string; targetDate: string; status: GoalStatus }
interface Profile {
  firstName: string;
  lastName: string;
  institution: string | null;
  degreeProgram: string | null;
  branch: string | null;
  educationLevel: string | null;
  semester: number | null;
  graduationYear: number | null;
  experienceLevel: string | null;
  targetCareer: string | null;
  learningHoursPerWeek: number | null;
  technicalInterests: string[];
  skills: { skillId: string; proficiency: number; skill: Skill }[];
  careerInterests: { careerPathId: string; careerPath: CareerPath }[];
  learningGoals: LearningGoal[];
}

export function ProfileView() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [careerPaths, setCareerPaths] = useState<CareerPath[]>([]);
  const [proficiency, setProficiency] = useState<Record<string, number>>({});
  const [careerIds, setCareerIds] = useState<string[]>([]);
  const [interests, setInterests] = useState('');
  const [newGoal, setNewGoal] = useState({ title: '', description: '', targetDate: '' });
  const [goalDrafts, setGoalDrafts] = useState<Record<string, GoalDraft>>({});
  const [goalBusyId, setGoalBusyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const retryAction = useRef<() => void>(() => undefined);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [profileResponse, skillResponse, careerResponse] = await Promise.all([
        apiClient.get<{ profile: Profile }>('/profile'),
        apiClient.get<{ skills: Skill[] }>('/skills'),
        apiClient.get<{ careerPaths: CareerPath[] }>('/career-paths'),
      ]);
      const nextProfile = profileResponse.data?.profile;
      if (!nextProfile) throw new Error('The server returned no student profile.');
      setProfile(nextProfile);
      setSkills(skillResponse.data?.skills ?? []);
      setCareerPaths(careerResponse.data?.careerPaths ?? []);
      setProficiency(Object.fromEntries(nextProfile.skills.map((entry) => [entry.skillId, entry.proficiency])));
      setCareerIds(nextProfile.careerInterests.map((entry) => entry.careerPathId));
      setInterests(nextProfile.technicalInterests.join(', '));
      setGoalDrafts(Object.fromEntries(nextProfile.learningGoals.map((goal) => [goal.id, {
        title: goal.title,
        description: goal.description ?? '',
        targetDate: goal.targetDate ? new Date(goal.targetDate).toISOString().slice(0, 10) : '',
        status: goal.status,
      }])));
    } catch (err) {
      retryAction.current = () => { void load(); };
      setError(err instanceof Error ? err.message : 'Failed to load your profile.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    if (!profile || saving) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const normalizedInterests = [...new Map(interests.split(',').map((interest) => interest.trim()).filter(Boolean)
        .map((interest) => [interest.toLowerCase(), interest])).values()];
      const normalizedTargetCareer = profile.targetCareer?.trim() ?? '';
      const response = await apiClient.patch<{ profile: Profile }>('/profile', {
        firstName: profile.firstName,
        lastName: profile.lastName,
        institution: profile.institution || null,
        degreeProgram: profile.degreeProgram || null,
        branch: profile.branch || null,
        educationLevel: profile.educationLevel,
        semester: profile.semester,
        graduationYear: profile.graduationYear,
        experienceLevel: profile.experienceLevel,
        targetCareer: normalizedTargetCareer && !/^(not sure|undecided|exploring)$/i.test(normalizedTargetCareer) ? normalizedTargetCareer : null,
        learningHoursPerWeek: profile.learningHoursPerWeek,
        technicalInterests: normalizedInterests,
        skills: Object.entries(proficiency).map(([skillId, level]) => ({ skillId, proficiency: level })),
        careerInterestIds: careerIds,
      });
      if (!response.data?.profile) throw new Error('The server did not confirm the profile update.');
      setProfile(response.data.profile);
      setInterests(response.data.profile.technicalInterests.join(', '));
      setProficiency(Object.fromEntries(response.data.profile.skills.map((entry) => [entry.skillId, entry.proficiency])));
      setCareerIds(response.data.profile.careerInterests.map((entry) => entry.careerPathId));
      setSaved(true);
    } catch (err) {
      retryAction.current = () => { void save(); };
      setError(err instanceof Error ? err.message : 'Could not save your profile.');
    } finally {
      setSaving(false);
    }
  };

  const updateText = (key: 'firstName' | 'lastName' | 'institution' | 'degreeProgram' | 'branch' | 'targetCareer', value: string) => {
    setProfile((current) => current ? { ...current, [key]: value } : current);
    setSaved(false);
  };

  const toggleCareer = (id: string) => {
    setCareerIds((current) => current.includes(id) ? current.filter((careerId) => careerId !== id) : [...current, id]);
    setSaved(false);
  };

  const createGoal = async () => {
    if (!newGoal.title.trim() || goalBusyId) return;
    setGoalBusyId('new');
    setError(null);
    try {
      const response = await apiClient.post<{ goal: LearningGoal }>('/profile/learning-goals', {
        title: newGoal.title.trim(),
        description: newGoal.description.trim() || null,
        targetDate: newGoal.targetDate || null,
      });
      const goal = response.data?.goal;
      if (!goal) throw new Error('The server did not return the saved goal.');
      setProfile((current) => current ? { ...current, learningGoals: [goal, ...current.learningGoals] } : current);
      setGoalDrafts((current) => ({ ...current, [goal.id]: {
        title: goal.title,
        description: goal.description ?? '',
        targetDate: goal.targetDate ? new Date(goal.targetDate).toISOString().slice(0, 10) : '',
        status: goal.status,
      } }));
      setNewGoal({ title: '', description: '', targetDate: '' });
    } catch (err) {
      retryAction.current = () => { void createGoal(); };
      setError(err instanceof Error ? err.message : 'Could not create the goal.');
    } finally {
      setGoalBusyId(null);
    }
  };

  const updateGoal = async (goal: LearningGoal) => {
    const draft = goalDrafts[goal.id];
    if (!draft || !draft.title.trim() || goalBusyId) return;
    setGoalBusyId(goal.id);
    setError(null);
    try {
      const response = await apiClient.patch<{ goal: LearningGoal }>(`/profile/learning-goals/${goal.id}`, {
        title: draft.title.trim(),
        description: draft.description.trim() || null,
        targetDate: draft.targetDate || null,
        status: draft.status,
      });
      const updated = response.data?.goal;
      if (!updated) throw new Error('The server did not return the updated goal.');
      setProfile((current) => current ? { ...current, learningGoals: current.learningGoals.map((item) => item.id === goal.id ? updated : item) } : current);
      setGoalDrafts((current) => ({ ...current, [goal.id]: {
        title: updated.title,
        description: updated.description ?? '',
        targetDate: updated.targetDate ? new Date(updated.targetDate).toISOString().slice(0, 10) : '',
        status: updated.status,
      } }));
    } catch (err) {
      retryAction.current = () => { void updateGoal(goal); };
      setError(err instanceof Error ? err.message : 'Could not update the goal.');
    } finally {
      setGoalBusyId(null);
    }
  };

  const deleteGoal = async (goalId: string) => {
    if (goalBusyId) return;
    setGoalBusyId(goalId);
    setError(null);
    try {
      await apiClient.delete(`/profile/learning-goals/${goalId}`);
      setProfile((current) => current ? { ...current, learningGoals: current.learningGoals.filter((goal) => goal.id !== goalId) } : current);
      setGoalDrafts((current) => {
        const next = { ...current };
        delete next[goalId];
        return next;
      });
    } catch (err) {
      retryAction.current = () => { void deleteGoal(goalId); };
      setError(err instanceof Error ? err.message : 'Could not delete the goal.');
    } finally {
      setGoalBusyId(null);
    }
  };

  return (
    <div className="content">
      <PageHeader eyebrow="YOUR STUDENT PROFILE" title="Your profile, your direction." subtitle="Keep your education, skills and career interests current so recommendations stay relevant." action={<UserRound size={20} />} />
      {error && <ErrorState message={error} onRetry={() => retryAction.current()} />}
      {loading ? <Loading label="Loading your profile…" /> : !profile ? <Empty title="Profile unavailable" hint="Try loading your profile again." /> : (
        <div className="panel">
          <div className="panel-head"><div><h3>Education and personal details</h3><p>Your information is private to your account.</p></div></div>
          <div className="form-grid">
            <label className="field"><span>First name</span><input value={profile.firstName} maxLength={100} onChange={(event) => updateText('firstName', event.target.value)} /></label>
            <label className="field"><span>Last name</span><input value={profile.lastName} maxLength={100} onChange={(event) => updateText('lastName', event.target.value)} /></label>
            <label className="field"><span>Institution</span><input value={profile.institution ?? ''} maxLength={200} onChange={(event) => updateText('institution', event.target.value)} /></label>
            <label className="field"><span>Degree program</span><input value={profile.degreeProgram ?? ''} maxLength={160} onChange={(event) => updateText('degreeProgram', event.target.value)} /></label>
            <label className="field"><span>Branch</span><input value={profile.branch ?? ''} maxLength={160} onChange={(event) => updateText('branch', event.target.value)} /></label>
            <label className="field"><span>Educational level</span><select value={profile.educationLevel ?? ''} onChange={(event) => { setProfile((current) => current ? { ...current, educationLevel: event.target.value || null } : current); setSaved(false); }}><option value="">Not provided</option><option value="HIGH_SCHOOL">High school</option><option value="DIPLOMA">Diploma</option><option value="UNDERGRADUATE">Undergraduate</option><option value="POSTGRADUATE">Postgraduate</option><option value="DOCTORATE">Doctorate</option><option value="OTHER">Other</option></select></label>
            <label className="field"><span>Semester</span><input type="number" min={1} max={16} value={profile.semester ?? ''} onChange={(event) => { setProfile((current) => current ? { ...current, semester: event.target.value ? Number(event.target.value) : null } : current); setSaved(false); }} /></label>
            <label className="field"><span>Graduation year</span><input type="number" min={2000} max={2200} value={profile.graduationYear ?? ''} onChange={(event) => { setProfile((current) => current ? { ...current, graduationYear: event.target.value ? Number(event.target.value) : null } : current); setSaved(false); }} /></label>
            <label className="field"><span>Experience level</span><select value={profile.experienceLevel ?? ''} onChange={(event) => { setProfile((current) => current ? { ...current, experienceLevel: event.target.value || null } : current); setSaved(false); }}><option value="">Not provided</option><option value="BEGINNER">Beginner</option><option value="INTERMEDIATE">Intermediate</option><option value="ADVANCED">Advanced</option></select></label>
            <label className="field"><span>Target role</span><input value={profile.targetCareer ?? ''} maxLength={160} onChange={(event) => updateText('targetCareer', event.target.value)} placeholder="Not sure yet" /></label>
            <label className="field"><span>Learning hours per week</span><input type="number" min={1} max={60} value={profile.learningHoursPerWeek ?? ''} onChange={(event) => { setProfile((current) => current ? { ...current, learningHoursPerWeek: event.target.value ? Number(event.target.value) : null } : current); setSaved(false); }} /></label>
            <label className="field"><span>Technical interests (comma separated)</span><input value={interests} maxLength={1600} onChange={(event) => { setInterests(event.target.value); setSaved(false); }} placeholder="e.g. machine learning, data science" /></label>
          </div>

          <div className="section-heading mt"><div><h2>Skills and proficiency</h2><p>Self-assess your current level from 0 to 5. Assessments provide another measure of progress.</p></div></div>
          {skills.length === 0 ? <Empty title="No skills available" hint="The skill catalogue has no entries yet." /> : (
            <div className="form-grid">
              {skills.map((skill) => (
                <label className="field" key={skill.id}><span>{skill.name} · {skill.category}</span>
                  <select value={proficiency[skill.id] ?? 0} onChange={(event) => { setProficiency((current) => ({ ...current, [skill.id]: Number(event.target.value) })); setSaved(false); }}>
                    {[0, 1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>{level}{level === 0 ? ' · Not assessed' : ''}</option>)}
                  </select>
                </label>
              ))}
            </div>
          )}

          <div className="section-heading mt"><div><h2>Career aspirations</h2><p>Select the career paths you want to explore.</p></div></div>
          {careerPaths.length === 0 ? <Empty title="No career paths available" hint="Career paths are not configured yet." /> : (
            <div className="list-panel">
              {careerPaths.map((career) => (
                <label className="task-row" key={career.id}>
                  <input type="checkbox" checked={careerIds.includes(career.id)} onChange={() => toggleCareer(career.id)} />
                  <span className="task-main"><b>{career.name}</b><small>{career.description}</small></span>
                </label>
              ))}
            </div>
          )}

          <div className="section-heading mt"><div><h2>Career goals</h2><p>Track concrete learning outcomes and target dates.</p></div></div>
          <form className="form-grid" onSubmit={(event) => { event.preventDefault(); void createGoal(); }}>
            <label className="field"><span>Goal</span><input value={newGoal.title} maxLength={160} onChange={(event) => setNewGoal((current) => ({ ...current, title: event.target.value }))} placeholder="e.g. Build and publish a data science project" /></label>
            <label className="field"><span>Target date (optional)</span><input type="date" value={newGoal.targetDate} onChange={(event) => setNewGoal((current) => ({ ...current, targetDate: event.target.value }))} /></label>
            <label className="field"><span>Details (optional)</span><input value={newGoal.description} maxLength={1000} onChange={(event) => setNewGoal((current) => ({ ...current, description: event.target.value }))} placeholder="What will completing this goal involve?" /></label>
            <div className="field" style={{ justifyContent: 'flex-end' }}><button className="outline-btn" type="submit" disabled={!newGoal.title.trim() || goalBusyId !== null}><Plus size={14} /> Add goal</button></div>
          </form>
          {profile.learningGoals.length === 0 ? <Empty title="No career goals yet" hint="Add a goal to keep your next steps visible." /> : (
            <div className="list-panel">
              {profile.learningGoals.map((goal) => {
                const draft = goalDrafts[goal.id] ?? { title: goal.title, description: goal.description ?? '', targetDate: '', status: goal.status };
                return (
                  <div className="row-card" key={goal.id}>
                    <div className="form-grid" style={{ marginTop: 0 }}>
                      <label className="field"><span>Goal</span><input value={draft.title} maxLength={160} onChange={(event) => setGoalDrafts((current) => ({ ...current, [goal.id]: { ...draft, title: event.target.value } }))} /></label>
                      <label className="field"><span>Target date</span><input type="date" value={draft.targetDate} onChange={(event) => setGoalDrafts((current) => ({ ...current, [goal.id]: { ...draft, targetDate: event.target.value } }))} /></label>
                      <label className="field"><span>Details</span><input value={draft.description} maxLength={1000} onChange={(event) => setGoalDrafts((current) => ({ ...current, [goal.id]: { ...draft, description: event.target.value } }))} /></label>
                      <label className="field"><span>Status</span><select value={draft.status} onChange={(event) => setGoalDrafts((current) => ({ ...current, [goal.id]: { ...draft, status: event.target.value as GoalStatus } }))}><option value="ACTIVE">Active</option><option value="PAUSED">Paused</option><option value="COMPLETED">Completed</option></select></label>
                    </div>
                    <div className="row-head"><span className={`badge ${draft.status === 'COMPLETED' ? 'green' : draft.status === 'PAUSED' ? 'amber' : ''}`}>{draft.status}</span><div className="chip-row" style={{ margin: 0 }}><button className="outline-btn" type="button" onClick={() => void updateGoal(goal)} disabled={goalBusyId !== null || !draft.title.trim()}>{goalBusyId === goal.id ? 'Saving…' : 'Save goal'}</button><button className="icon-btn" type="button" title="Delete goal" aria-label={`Delete ${goal.title}`} onClick={() => void deleteGoal(goal.id)} disabled={goalBusyId !== null}><Trash2 size={15} /></button></div></div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="row-head mt">
            {saved && <span role="status" className="badge green">Profile saved</span>}
            <button className="primary-btn" onClick={() => void save()} disabled={saving || !profile.firstName.trim() || !profile.lastName.trim()}><Save size={14} />{saving ? 'Saving…' : 'Save profile'}</button>
          </div>
        </div>
      )}
    </div>
  );
}

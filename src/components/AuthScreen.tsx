import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext.js';
import { apiClient } from '../services/api.js';

type Mode = 'login' | 'register';
interface Skill { id: string; name: string; category: string }
interface CareerPath { id: string; name: string; description: string | null }

const educationLevels = [
  ['HIGH_SCHOOL', 'High school'],
  ['DIPLOMA', 'Diploma'],
  ['UNDERGRADUATE', 'Undergraduate'],
  ['POSTGRADUATE', 'Postgraduate'],
  ['DOCTORATE', 'Doctorate'],
  ['OTHER', 'Other'],
] as const;

export function AuthScreen() {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [institution, setInstitution] = useState('');
  const [degreeProgram, setDegreeProgram] = useState('');
  const [branch, setBranch] = useState('');
  const [educationLevel, setEducationLevel] = useState('');
  const [semester, setSemester] = useState('');
  const [graduationYear, setGraduationYear] = useState('');
  const [experienceLevel, setExperienceLevel] = useState('');
  const [targetCareer, setTargetCareer] = useState('');
  const [learningHoursPerWeek, setLearningHoursPerWeek] = useState('');
  const [technicalInterests, setTechnicalInterests] = useState('');
  const [skills, setSkills] = useState<Skill[]>([]);
  const [careerPaths, setCareerPaths] = useState<CareerPath[]>([]);
  const [selectedSkills, setSelectedSkills] = useState<Record<string, number>>({});
  const [careerInterestIds, setCareerInterestIds] = useState<string[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (mode !== 'register') return;
    let active = true;
    setCatalogLoading(true);
    setCatalogError(null);
    Promise.all([
      apiClient.get<{ skills: Skill[] }>('/skills'),
      apiClient.get<{ careerPaths: CareerPath[] }>('/career-paths'),
    ]).then(([skillResponse, careerResponse]) => {
      if (!active) return;
      setSkills(skillResponse.data?.skills ?? []);
      setCareerPaths(careerResponse.data?.careerPaths ?? []);
    }).catch((err) => {
      if (active) setCatalogError(err instanceof Error ? err.message : 'Profile options could not be loaded. You can add these details later in your profile.');
    }).finally(() => {
      if (active) setCatalogLoading(false);
    });
    return () => { active = false; };
  }, [mode]);

  const switchMode = (next: Mode) => {
    setMode(next);
    setError(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email.trim(), password);
      } else {
        const interests = [...new Map(technicalInterests.split(',').map((interest) => interest.trim()).filter(Boolean)
          .map((interest) => [interest.toLowerCase(), interest])).values()];
        const target = targetCareer.trim();
        await register({
          email: email.trim(),
          password,
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          institution: institution.trim() || null,
          degreeProgram: degreeProgram.trim() || null,
          branch: branch.trim() || null,
          educationLevel: educationLevel || null,
          semester: semester ? Number(semester) : null,
          graduationYear: graduationYear ? Number(graduationYear) : null,
          experienceLevel: experienceLevel || null,
          targetCareer: target && !/^(not sure|undecided|exploring)$/i.test(target) ? target : null,
          learningHoursPerWeek: learningHoursPerWeek ? Number(learningHoursPerWeek) : null,
          technicalInterests: interests,
          skills: Object.entries(selectedSkills).map(([skillId, proficiency]) => ({ skillId, proficiency })),
          careerInterestIds,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleSkill = (skillId: string) => {
    setSelectedSkills((current) => {
      if (skillId in current) {
        const next = { ...current };
        delete next[skillId];
        return next;
      }
      return { ...current, [skillId]: 1 };
    });
  };

  const toggleCareer = (careerId: string) => {
    setCareerInterestIds((current) => current.includes(careerId)
      ? current.filter((id) => id !== careerId)
      : [...current, careerId]);
  };

  return (
    <div className="auth-shell">
      <div className={`auth-card ${mode === 'register' ? 'registration' : ''}`}>
        <div className="brand auth-brand">
          <div className="brand-mark"><Sparkles size={19} /></div>
          <div><b>careerpilot<span>.ai</span></b><small>YOUR CAREER, IN MOTION</small></div>
        </div>

        <div className="auth-head">
          <h1>{mode === 'login' ? 'Welcome back' : 'Create your workspace'}</h1>
          <p className="subhead">
            {mode === 'login'
              ? 'Sign in to continue your career journey.'
              : 'Share your starting point to personalise your career plan.'}
          </p>
        </div>

        <div className="auth-tabs">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => switchMode('login')}>Sign in</button>
          <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => switchMode('register')}>Register</button>
        </div>

        <form className="auth-form" onSubmit={submit}>
          {mode === 'register' && (
            <>
              <div className="auth-row">
                <label className="auth-field">
                  <span>First name</span>
                  <input value={firstName} onChange={(e) => setFirstName(e.target.value)} required maxLength={100} autoComplete="given-name" />
                </label>
                <label className="auth-field">
                  <span>Last name</span>
                  <input value={lastName} onChange={(e) => setLastName(e.target.value)} required maxLength={100} autoComplete="family-name" />
                </label>
              </div>

              <div className="auth-onboarding" aria-label="Student profile onboarding">
                <div className="auth-section-label">Education</div>
                <div className="form-grid">
                  <label className="field"><span>Educational level</span><select value={educationLevel} onChange={(e) => setEducationLevel(e.target.value)}><option value="">Choose level</option>{educationLevels.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                  <label className="field"><span>Degree / program</span><input value={degreeProgram} onChange={(e) => setDegreeProgram(e.target.value)} maxLength={160} placeholder="e.g. B.Tech Computer Science" /></label>
                  <label className="field"><span>Branch / specialization</span><input value={branch} onChange={(e) => setBranch(e.target.value)} maxLength={160} placeholder="e.g. Computer Science" /></label>
                  <label className="field"><span>College / institution</span><input value={institution} onChange={(e) => setInstitution(e.target.value)} maxLength={200} autoComplete="organization" /></label>
                  <label className="field"><span>Current semester (optional)</span><input type="number" min={1} max={16} value={semester} onChange={(e) => setSemester(e.target.value)} /></label>
                  <label className="field"><span>Expected graduation year</span><input type="number" min={2000} max={2200} value={graduationYear} onChange={(e) => setGraduationYear(e.target.value)} /></label>
                </div>

                <div className="auth-section-label">Career direction</div>
                <div className="form-grid">
                  <label className="field"><span>Target role (optional)</span><input value={targetCareer} onChange={(e) => setTargetCareer(e.target.value)} maxLength={160} placeholder="Not sure yet" /></label>
                  <label className="field"><span>Experience level</span><select value={experienceLevel} onChange={(e) => setExperienceLevel(e.target.value)}><option value="">Choose level</option><option value="BEGINNER">Beginner</option><option value="INTERMEDIATE">Intermediate</option><option value="ADVANCED">Advanced</option></select></label>
                  <label className="field"><span>Learning hours per week</span><input type="number" min={1} max={60} value={learningHoursPerWeek} onChange={(e) => setLearningHoursPerWeek(e.target.value)} placeholder="e.g. 10" /></label>
                  <label className="field"><span>Interests (comma separated)</span><input value={technicalInterests} onChange={(e) => setTechnicalInterests(e.target.value)} maxLength={1600} placeholder="AI, problem solving" /></label>
                </div>

                {catalogLoading && <p className="auth-catalog-note" role="status">Loading skills and career options…</p>}
                {catalogError && <p className="auth-catalog-note" role="status">{catalogError}</p>}
                {skills.length > 0 && <>
                  <div className="auth-section-label">Current skills and programming languages <small>Self-assess only skills you have practised.</small></div>
                  <div className="auth-choice-list">
                    {skills.map((skill) => (
                      <div className="auth-choice-row" key={skill.id}>
                        <label><input type="checkbox" checked={skill.id in selectedSkills} onChange={() => toggleSkill(skill.id)} /><span>{skill.name}<small>{skill.category}</small></span></label>
                        {skill.id in selectedSkills && <select aria-label={`${skill.name} self-assessed level`} value={selectedSkills[skill.id]} onChange={(e) => setSelectedSkills((current) => ({ ...current, [skill.id]: Number(e.target.value) }))}>{[1, 2, 3, 4, 5].map((level) => <option key={level} value={level}>{level}/5</option>)}</select>}
                      </div>
                    ))}
                  </div>
                </>}

                {careerPaths.length > 0 && <>
                  <div className="auth-section-label">Career aspirations <small>Select any paths you want to explore.</small></div>
                  <div className="auth-choice-list">
                    {careerPaths.map((career) => <label className="auth-career-choice" key={career.id}><input type="checkbox" checked={careerInterestIds.includes(career.id)} onChange={() => toggleCareer(career.id)} /><span><b>{career.name}</b>{career.description && <small>{career.description}</small>}</span></label>)}
                  </div>
                </>}
              </div>
            </>
          )}

          <label className="auth-field">
            <span>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={320} autoComplete="email" />
          </label>

          <label className="auth-field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={mode === 'register' ? 12 : 1}
              maxLength={72}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
            />
            {mode === 'register' && <small>At least 12 characters.</small>}
          </label>

          {error && <div className="auth-error" role="alert">{error}</div>}

          <button type="submit" className="primary-btn full" disabled={submitting}>
            {submitting ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
            {!submitting && <ArrowRight size={16} />}
          </button>
        </form>
      </div>
    </div>
  );
}

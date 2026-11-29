import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Activity, ArrowRight, Bell, BookOpen, BrainCircuit, BriefcaseBusiness, CalendarDays, Check, CheckCircle2, ChevronRight, Clock3, Code2, Compass, LayoutDashboard, LogOut, Menu, MessageCircle, Search, Settings, Sparkles, Target, TrendingUp, Trophy, X, Zap } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.js';
import { AuthScreen } from './components/AuthScreen.js';
import { Empty, Loading } from './components/states.js';
import { apiClient } from './services/api.js';

const CareerDiscovery = lazy(() => import('./components/CareerDiscovery.js').then((module) => ({ default: module.CareerDiscovery })));
const SkillAssessment = lazy(() => import('./components/SkillAssessment.js').then((module) => ({ default: module.SkillAssessment })));
const SkillGapAnalysis = lazy(() => import('./components/SkillGapAnalysis.js').then((module) => ({ default: module.SkillGapAnalysis })));
const RoadmapView = lazy(() => import('./components/RoadmapView.js').then((module) => ({ default: module.RoadmapView })));
const ProjectsView = lazy(() => import('./components/ProjectsView.js').then((module) => ({ default: module.ProjectsView })));
const MentorChat = lazy(() => import('./components/MentorChat.js').then((module) => ({ default: module.MentorChat })));
const InterviewPrep = lazy(() => import('./components/InterviewPrep.js').then((module) => ({ default: module.InterviewPrep })));
const ProfileView = lazy(() => import('./components/ProfileView.js').then((module) => ({ default: module.ProfileView })));
const ProgressTrendChart = lazy(() => import('./components/ProgressTrendChart.js').then((module) => ({ default: module.ProgressTrendChart })));

type Page = 'Overview'|'Career paths'|'My roadmap'|'Skill assessment'|'Skill gap analysis'|'Projects'|'AI mentor'|'Interview prep'|'Student profile';
interface ProgressOverview { skillsAcquired:number; assessmentsCompleted:number; averageAssessmentScore:number|null; roadmapCompletion:number; tasksCompleted:number; totalTasks:number; projectsCompleted:number; projectsInProgress:number; projectProgressAverage:number|null; learningActivities:number; careerReadiness:number|null; }
interface SkillProgress { proficiency:number; skill:{ id:string; name:string; category:string } }
interface ProgressActivity { id:string; type:string; description:string; createdAt:string }
interface ProgressTrends { assessments:{date:string;score:number;category:string}[]; readiness:{date:string;readiness:number;career:string}[] }
interface Achievement { id:string; title:string; description:string; unlockedAt:string }
interface RoadmapSummary { id:string; careerTitle:string; durationWeeks:number; status:string; tasks:{id:string;title:string;week:number;status:string;isMilestone:boolean}[] }
const nav: {label:Page; icon:any; group:string}[] = [
 {label:'Overview',icon:LayoutDashboard,group:'WORKSPACE'},{label:'Career paths',icon:Compass,group:'WORKSPACE'},{label:'My roadmap',icon:BookOpen,group:'WORKSPACE'},{label:'Skill assessment',icon:BrainCircuit,group:'WORKSPACE'},{label:'Skill gap analysis',icon:Target,group:'WORKSPACE'},{label:'Projects',icon:Code2,group:'GROWTH'},{label:'AI mentor',icon:MessageCircle,group:'GROWTH'},{label:'Interview prep',icon:BriefcaseBusiness,group:'GROWTH'},{label:'Student profile',icon:Settings,group:'GROWTH'}
];
const navSearchTerms: Record<Page, string> = {
  Overview: 'dashboard progress activity achievements',
  'Career paths': 'careers recommendations matches saved compare',
  'My roadmap': 'learning plan tasks milestones study',
  'Skill assessment': 'quiz questions scores history',
  'Skill gap analysis': 'readiness skills analysis gaps',
  Projects: 'portfolio build recommendations tracking',
  'AI mentor': 'chat conversations guidance',
  'Interview prep': 'mock questions answers feedback practice',
  'Student profile': 'education interests skills account settings',
};
function DashboardApp(){
 const { user, logout } = useAuth();
 const [page,setPage]=useState<Page>('Overview'); const [mobile,setMobile]=useState(false); const [search,setSearch]=useState(''); const searchRef=useRef<HTMLInputElement>(null); const [dashboardRefresh,setDashboardRefresh]=useState(0);
 const [overview,setOverview]=useState<ProgressOverview|null>(null); const [skills,setSkills]=useState<SkillProgress[]>([]); const [activities,setActivities]=useState<ProgressActivity[]>([]); const [trends,setTrends]=useState<ProgressTrends>({assessments:[],readiness:[]}); const [achievements,setAchievements]=useState<Achievement[]>([]); const [roadmaps,setRoadmaps]=useState<RoadmapSummary[]>([]); const [dataLoading,setDataLoading]=useState(true); const [dashboardError,setDashboardError]=useState<string|null>(null);
 const searchQuery=search.trim().toLowerCase();
 const searchMatches=nav.filter((item)=>`${item.label} ${navSearchTerms[item.label]}`.toLowerCase().includes(searchQuery));
 const go=(p:Page)=>{if(p==='Overview'&&page!=='Overview')setDashboardRefresh((value)=>value+1);setPage(p);setMobile(false);setSearch('');};
 useEffect(()=>{
  const onShortcut=(event:KeyboardEvent)=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){event.preventDefault();searchRef.current?.focus();}};
  window.addEventListener('keydown',onShortcut);
  return ()=>window.removeEventListener('keydown',onShortcut);
 },[]);
 useEffect(()=>{
  let active=true;
  setDataLoading(true);
  setDashboardError(null);
  Promise.all([
    apiClient.get<{ overview: ProgressOverview }>('/progress/overview'),
    apiClient.get<{ skills: SkillProgress[] }>('/progress/skills'),
    apiClient.get<{ activity: ProgressActivity[] }>('/progress/activity'),
    apiClient.get<{ trends: ProgressTrends }>('/progress/trends'),
    apiClient.get<{ achievements: Achievement[] }>('/progress/achievements'),
    apiClient.get<{ roadmaps: RoadmapSummary[] }>('/roadmaps'),
  ]).then(([o,s,a,t,aw,r])=>{ if(!active)return; setOverview(o.data?.overview??null); setSkills(s.data?.skills??[]); setActivities(a.data?.activity??[]); setTrends(t.data?.trends??{assessments:[],readiness:[]}); setAchievements(aw.data?.achievements??[]); setRoadmaps(r.data?.roadmaps??[]); })
    .catch((err)=>{ if(active){ setOverview(null); setSkills([]); setActivities([]); setTrends({assessments:[],readiness:[]}); setAchievements([]); setRoadmaps([]); setDashboardError(err instanceof Error?err.message:'Could not load your progress.'); } })
    .finally(()=>{ if(active) setDataLoading(false); });
  return ()=>{ active=false; };
 },[user?.id,dashboardRefresh]);
 return <div className="app-shell">
  <aside className={`sidebar ${mobile?'open':''}`}>
   <div className="brand"><div className="brand-mark"><Sparkles size={19}/></div><div><b>careerpilot<span>.ai</span></b><small>YOUR CAREER, IN MOTION</small></div><button className="mobile-close icon-btn" onClick={()=>setMobile(false)}><X size={18}/></button></div>
   <div className="workspace-switch"><div className="avatar">{(user?.profile?.firstName?.[0]??'S')+(user?.profile?.lastName?.[0]??'')}</div><div className="workspace-text"><b>{user?.profile?`${user.profile.firstName}'s workspace`:'Your workspace'}</b><small>Student account</small></div></div>
   {['WORKSPACE','GROWTH'].map(group=><div className="nav-group" key={group}><div className="nav-label">{group}</div>{nav.filter(n=>n.group===group).map(n=><button key={n.label} className={`nav-item ${page===n.label?'active':''}`} onClick={()=>go(n.label)}><n.icon size={17}/><span>{n.label}</span>{n.label==='AI mentor'&&<i className="nav-dot"/>}</button>)}</div>)}
   <div className="sidebar-bottom"><div className="upgrade-card"><div className="upgrade-icon"><Zap size={16}/></div><b>Your next chapter starts here.</b><p>Small, consistent steps create remarkable progress.</p><button onClick={()=>go('My roadmap')}>View my roadmap <ArrowRight size={14}/></button></div><button className="nav-item" onClick={()=>go('Student profile')}><Settings size={17}/><span>Settings</span></button><div className="profile-row"><div className="avatar">{(user?.profile?.firstName?.[0]??'S')+(user?.profile?.lastName?.[0]??'')}</div><div><b>{user?.profile?`${user.profile.firstName} ${user.profile.lastName}`:user?.email??'Student'}</b><small>Student account</small></div><button className="icon-btn" title="Sign out" onClick={()=>void logout()}><LogOut size={17}/></button></div></div>
  </aside>
  {mobile&&<div className="scrim" onClick={()=>setMobile(false)}/>}
  <main className="main">
   <header className="topbar"><button className="icon-btn mobile-menu" onClick={()=>setMobile(true)}><Menu/></button><div className="breadcrumb">Workspace <ChevronRight size={14}/> <b>{page}</b></div><div className="top-actions"><div className="searchbox"><Search size={15}/><input ref={searchRef} aria-label="Search pages" placeholder="Search pages…" value={search} onChange={(event)=>setSearch(event.target.value)} onKeyDown={(event)=>{if(event.key==='Enter'&&searchMatches.length===1)go(searchMatches[0].label);}}/><kbd>Ctrl K</kbd>{search.trim()&&<div className="search-results">{searchMatches.length?searchMatches.map((item)=><button key={item.label} onClick={()=>go(item.label)}>{item.label}</button>):<span>No matching pages</span>}</div>}</div><span className="icon-btn notification" aria-hidden="true"><Bell size={18}/><i/></span><div className="top-avatar">{(user?.profile?.firstName?.[0]??'S')+(user?.profile?.lastName?.[0]??'')}</div></div></header>
    {page==='Overview'?<DashboardOverview go={go} onRefresh={()=>setDashboardRefresh((value)=>value+1)} user={user} overview={overview} skills={skills} activities={activities} trends={trends} achievements={achievements} roadmaps={roadmaps} loading={dataLoading} error={dashboardError}/>:<Suspense fallback={<Loading label={`Loading ${page.toLowerCase()}…`} />}>{page==='Career paths'?<CareerDiscovery/>:page==='Skill assessment'?<SkillAssessment/>:page==='Skill gap analysis'?<SkillGapAnalysis/>:page==='My roadmap'?<RoadmapView/>:page==='Projects'?<ProjectsView/>:page==='AI mentor'?<MentorChat/>:page==='Interview prep'?<InterviewPrep/>:<ProfileView/>}</Suspense>}
  </main>
 </div>
}
function DashboardOverview({go,onRefresh,user,overview,skills,activities,trends,achievements,roadmaps,loading,error}:{go:(page:Page)=>void;onRefresh:()=>void;user:{email:string;profile:{firstName:string;lastName:string}|null}|null;overview:ProgressOverview|null;skills:SkillProgress[];activities:ProgressActivity[];trends:ProgressTrends;achievements:Achievement[];roadmaps:RoadmapSummary[];loading:boolean;error:string|null}){
 const activeRoadmap=roadmaps.find((item)=>item.status==='ACTIVE')??roadmaps[0]??null;
 const pendingTasks=activeRoadmap?.tasks.filter((task)=>task.status!=='DONE').slice(0,3)??[];
 const chartPoints=new Map<string,{day:string;assessmentScore:number|null;readiness:number|null}>();
 for(const item of trends.assessments){const day=new Date(item.date).toLocaleDateString(undefined,{month:'short',day:'numeric'});const point=chartPoints.get(day)??{day,assessmentScore:null,readiness:null};point.assessmentScore=item.score;chartPoints.set(day,point);}
 for(const item of trends.readiness){const day=new Date(item.date).toLocaleDateString(undefined,{month:'short',day:'numeric'});const point=chartPoints.get(day)??{day,assessmentScore:null,readiness:null};point.readiness=item.readiness;chartPoints.set(day,point);}
 const chartData=[...chartPoints.values()];
 const greeting=new Date().getHours()<12?'Good morning':new Date().getHours()<18?'Good afternoon':'Good evening';
 const firstName=user?.profile?.firstName??'there';
 const readiness=overview?.careerReadiness;
 return <div className="content">
  {error&&<div className="error-state" role="alert"><span>{error}</span><button className="outline-btn" onClick={onRefresh}>Retry</button></div>}
  <div className="welcome-row"><div><div className="eyebrow"><span className="live-dot"/> YOUR PERSONAL CAREER SPACE</div><h1>{greeting}, {firstName} <span className="wave">✳</span></h1><p className="subhead">A little progress today moves you closer to the career you want.</p></div><div className="date-pill"><CalendarDays size={15}/>{new Date().toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long'})}</div></div>
  <section className="hero-card"><div className="hero-glow"/><div className="hero-copy"><div className="hero-tag"><Sparkles size={13}/> YOUR CAREER SNAPSHOT</div><h2>{activeRoadmap?'You’re building towards':'Choose your next direction'}<br/><em>{activeRoadmap?.careerTitle??'your career goals'}.</em></h2><p>{activeRoadmap?`${activeRoadmap.durationWeeks}-week personalised learning plan.`:'Complete your profile and explore career paths to get started.'}</p><button className="primary-btn" onClick={()=>go(activeRoadmap?'My roadmap':'Student profile')}>{activeRoadmap?'Continue learning':'Complete your profile'} <ArrowRight size={16}/></button></div><div className="readiness"><div className="readiness-ring" style={{background:`conic-gradient(#b2a3ff 0 ${readiness??0}%,#38334f ${readiness??0}% 100%)`}}><div><strong>{loading?'…':readiness??'—'}</strong><span>/ 100</span></div></div><b>Career readiness</b><small>{readiness==null?'Run a skill-gap analysis':'Latest saved assessment'}</small><span className="ring-caption">BASED ON YOUR DATA</span></div><div className="hero-orb orb-one"/><div className="hero-orb orb-two"/></section>
  <div className="section-heading"><div><h2>Your progress at a glance</h2><p>Signals calculated from your saved learning activity.</p></div><button className="text-btn" onClick={onRefresh}>Refresh progress <ArrowRight size={14}/></button></div>
  <div className="stats-grid"><Stat icon={<Target/>} label="Skills acquired" value={loading?'…':String(overview?.skillsAcquired??0)} note={overview?.assessmentsCompleted?`${overview.assessmentsCompleted} assessments completed`:'No assessments yet'}/><Stat icon={<BookOpen/>} label="Roadmap progress" value={loading?'…':`${overview?.roadmapCompletion??0}%`} note={overview?`${overview.tasksCompleted}/${overview.totalTasks} tasks completed`:'No roadmap yet'}/><Stat icon={<CheckCircle2/>} label="Projects completed" value={loading?'…':String(overview?.projectsCompleted??0)} note={overview?.projectsInProgress?`${overview.projectsInProgress} active · ${overview.projectProgressAverage??0}% average progress`:'No active projects'}/><Stat icon={<Trophy/>} label="Average assessment" value={loading?'…':overview?.averageAssessmentScore==null?'—':`${overview.averageAssessmentScore}%`} note={overview?.assessmentsCompleted?`${overview.assessmentsCompleted} completed`:'Take an assessment'} positive/></div>
  <div className="dashboard-grid"><section className="panel activity-panel"><div className="panel-head"><div><h3>Progress trends</h3><p>Recorded assessment scores and readiness over time</p></div><TrendingUp size={18}/></div>{chartData.length===0?<Empty title="No progress trends yet" hint="Complete an assessment or skill-gap analysis to see your chart."/>:<Suspense fallback={<div className="chart-wrap" role="status" aria-label="Loading progress chart"/>}><ProgressTrendChart data={chartData}/></Suspense>}</section>
   <section className="panel next-panel"><div className="panel-head"><div><h3>Next roadmap steps</h3><p>{activeRoadmap?.careerTitle??'Your saved learning plan'}</p></div><BookOpen size={16}/></div>{pendingTasks.length?pendingTasks.map((task)=><button className="action-item" key={task.id} onClick={()=>go('My roadmap')}><div className="action-icon violet"><Target/></div><div><b>{task.title}</b><small>Week {task.week}{task.isMilestone?' · Milestone':''}</small></div><ChevronRight size={17}/></button>):<Empty title="No pending roadmap tasks" hint="Generate or resume a roadmap to see your next steps."/>}<button className="outline-btn full" onClick={()=>go('My roadmap')}>Open my roadmap <ArrowRight size={15}/></button></section></div>
  <div className="bottom-grid"><section className="panel roadmap-panel"><div className="panel-head"><div><h3>Skill constellation</h3><p>Your recorded strengths</p></div><button className="text-btn" onClick={()=>go('Student profile')}>Edit profile <ArrowRight size={14}/></button></div>{loading?<p className="muted-pill">Loading skills…</p>:skills.length?skills.slice(0,5).map((skill,index)=>{const pct=Math.round((skill.proficiency/5)*100);return <div className="skill-line" key={skill.skill.id}><div><span>{skill.skill.name}</span><b>{pct}%</b></div><div className="progress-track"><i style={{width:`${pct}%`,background:['#A99AFF','#7DC8F5','#D9AE78','#86C9B0'][index%4]}}/></div></div>}):<Empty title="No skills tracked yet" hint="Add your education and skills to your profile."/>}</section>
   <section className="panel skills-panel"><div className="panel-head"><div><h3>Achievements</h3><p>Milestones earned from saved activity</p></div><Trophy size={17}/></div>{achievements.length?achievements.slice(0,4).map((achievement)=><div className="mini-roadmap" key={achievement.id}><span className="step-dot done"><Check size={13}/></span><div className="mini-step"><b>{achievement.title}</b><small>{achievement.description}</small></div></div>):<Empty title="No achievements yet" hint="Keep learning to unlock your first milestone."/>}</section></div>
  <section className="panel mt"><div className="panel-head"><div><h3>Recent activity</h3><p>Your latest saved learning events</p></div><Activity size={17}/></div>{activities.length?activities.slice(0,6).map((activity)=><div className="mini-roadmap" key={activity.id}><span className="step-dot"><Clock3 size={12}/></span><div className="mini-step"><b>{activity.description}</b><small>{activity.type.replace(/_/g,' ')} · {new Date(activity.createdAt).toLocaleString()}</small></div></div>):<Empty title="No activity recorded yet" hint="Completed assessments, roadmap tasks and projects will appear here."/>}</section>
  <footer className="footer"><span>© 2026 CareerPilot AI</span><span>Designed for your next chapter <span className="footer-star">✳</span></span><span>Progress reflects your saved records</span></footer>
 </div>;
}
function Stat({icon,label,value,note,positive}:{icon:any;label:string;value:string;note:string;positive?:boolean}){return <div className="stat-card"><div className="stat-top"><span className="stat-icon">{icon}</span>{positive&&<span className="stat-trend"><TrendingUp size={13}/></span>}</div><div className="stat-value">{value}</div><div className="stat-label">{label}</div><div className="stat-note">{note}</div></div>}
function Gate(){
 const { user, loading } = useAuth();
 if (loading) return <div className="auth-shell"><div className="auth-loading"><Sparkles size={22}/><span>Loading your workspace…</span></div></div>;
 if (!user) return <AuthScreen/>;
 return <DashboardApp/>;
}
export default function App(){ return <AuthProvider><Gate/></AuthProvider>; }

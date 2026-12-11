import React,{createContext,useCallback,useContext,useEffect,useMemo,useRef,useState} from 'react';
import {Link,NavLink,Navigate,Route,Routes,useLocation,useNavigate} from 'react-router-dom';
import {Activity,ArrowDownLeft,ArrowRight,ArrowUpRight,Banknote,BarChart3,Bell,BookOpen,BriefcaseBusiness,CalendarDays,Check,CheckCircle2,ChevronDown,ChevronLeft,ChevronRight,CircleHelp,Clock3,CloudUpload,Coins,CreditCard,Download,Ellipsis,Eye,EyeOff,FileText,Filter,Flag,Github,HeartPulse,Home,Info,Landmark,Layers,LayoutDashboard,LifeBuoy,Lightbulb,Linkedin,LockKeyhole,LogOut,Mail,Menu,MoreHorizontal,Moon,PiggyBank,Plus,Search,Settings,Shield,ShieldAlert,Sparkles,Sun,Target,TrendingDown,TrendingUp,Wallet,WifiOff,X} from 'lucide-react';
import {Area,AreaChart,Bar,BarChart,CartesianGrid,Cell,Line,LineChart,Pie,PieChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {api,ApiError} from './services/api.js';
import {demoBreakdown,demoSummary,demoTransactions,demoTrend,categories} from './data/demo.js';
import FixedExpensesEditor from './components/FixedExpensesEditor.jsx';
import PageSkeleton from './components/PageSkeleton.jsx';
import {DashboardScreen,ExpensesScreen,BudgetScreen,CashFlowScreen} from './AppScreens.jsx';
import SavingsScreen from './SavingsScreen.jsx';
import StudentToolsScreen from './StudentTools.jsx';
import WorkspaceSearch from './components/WorkspaceSearch.jsx';
import {TimezoneProvider,TimezoneUpdateContext,useTimezone} from './TimezoneContext.jsx';
import {calendarDate,currentCalendarDate,currentCalendarMonth,DEFAULT_TIMEZONE} from './utils/calendar.js';
import {healthRatingLabel,healthRatingMessage} from './utils/health.js';

const AuthContext=createContext(null); const useAuth=()=>useContext(AuthContext); const ThemeContext=createContext(null);
const DEMO_EMAIL='demo@smartfintech.app'; const DEMO_PASSWORD='student123';
const money=(v)=>v==null?'—':new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(Number(v)||0);
const monthNow=(timezone=Intl.DateTimeFormat().resolvedOptions().timeZone||DEFAULT_TIMEZONE)=>currentCalendarMonth(timezone); const titleCase=(s='')=>s.replace(/[_-]/g,' ').replace(/\b\w/g,m=>m.toUpperCase());
function IconMark({size=20}){return <span className="mark"><img src="/brand/logo-358572.png" alt="" style={{width:size+10,height:size+10}}/></span>}
function Logo({light=false}){const{user}=useAuth();return <Link to={user?'/app':'/'} className={`brand ${light?'brand-light':''}`}><IconMark size={30}/><span>Smart <b>FinTech</b></span></Link>}
function Button({children,variant='primary',className='',...props}){return <button className={`btn btn-${variant} ${className}`} {...props}>{children}</button>}
function PageTitle({eyebrow,title,description,action}){return <div className="page-title"><div>{eyebrow&&<div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{description&&<p>{description}</p>}</div>{action}</div>}
function AlertBox({children,onClose}){return <div className="alert-box"><Info size={18}/><span>{children}</span>{onClose&&<button aria-label="Dismiss" onClick={onClose}><X size={17}/></button>}</div>}
function Modal({title,children,onClose}){return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><section className="modal"><div className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20}/></button></div>{children}</section></div>}
function PublicNav({active}){const[open,setOpen]=useState(false);const{darkMode,setDarkMode}=useContext(ThemeContext);return <header className="public-nav"><div className="nav-inner"><Logo/><button className="mobile-menu icon-btn" onClick={()=>setOpen(!open)} aria-label="Toggle navigation">{open?<X/>:<Menu/>}</button><nav className={open?'nav-links open':'nav-links'}>{[['Home','/'],['Features','/features'],['How it Works','/how-it-works'],['About','/about']].map(([label,url])=><NavLink key={url} end={url==='/'} to={url} onClick={()=>setOpen(false)}>{label}</NavLink>)}</nav><div className="nav-actions"><button type="button" className="public-theme-toggle" aria-label={darkMode?'Switch to light mode':'Switch to dark mode'} aria-pressed={darkMode} onClick={()=>setDarkMode(value=>!value)}>{darkMode?<Sun size={18}/>:<Moon size={18}/>}</button><Link className="btn btn-outline btn-sm" to="/login">Log In</Link><Link className="btn btn-primary btn-sm" to="/register">Get Started <ArrowRight size={15}/></Link></div></div></header>}
function Footer(){return <footer className="footer"><div className="footer-main"><div className="footer-brand"><Logo/><p>Helping students make sense of every rupee.</p></div><div><b>Explore</b><Link to="/features">Features</Link><Link to="/how-it-works">How it works</Link><Link to="/about">About us</Link></div><div><b>Get in touch</b><Link to="/contact">Contact</Link><Link to="/contact">Student support</Link></div><div className="footer-note">Built for student life <span>✦</span><small>Educational tools only. Investment projections are estimates, not guarantees.</small></div></div><div className="footer-bottom"><span>© 2026 Smart FinTech</span><span>Made for students, with care.</span></div></footer>}
function PublicLayout({children,active}){return <><PublicNav active={active}/>{children}<Footer/></>}
function HeroPreview(){return <div className="hero-art"><img src="/brand/hero-dashboard-258f55.png" alt="Smart FinTech student dashboard preview"/><div className="float-pill"><span className="pill-icon"><TrendingUp size={17}/></span><span><small>Monthly savings</small><b>₹2,400 <em>+12%</em></b></span></div><div className="float-balance"><span className="balance-dot"/> Looking good <b>78 health score</b></div></div>}
function Landing(){return <PublicLayout active="/"><main><section className="hero container"><div className="hero-copy"><div className="badge"><Sparkles size={14}/> For College Students</div><h1>Track, Save, Invest.<br/>Manage Your Money<br/><span>Smarter.</span></h1><p>Plan, track, save and grow your money — all in one place, built for students.</p><div className="hero-buttons"><Link to="/register" className="btn btn-primary btn-lg">Get started for free <ArrowRight size={17}/></Link><Link to="/how-it-works" className="btn btn-outline btn-lg"><span className="play">▶</span> How it works</Link></div><div className="hero-proof"><div className="proof-icon"><Shield size={17}/></div><span>Made for student life</span><i/> <span>Private by design</span></div></div><HeroPreview/></section><section className="trust-strip"><div className="container trust-inner"><span>One calmer way to manage</span><b><Wallet/> Spending</b><b><Target/> Saving</b><b><Activity/> Planning</b><b><Shield/> Confidence</b></div></section><section className="section container"><div className="section-heading"><span className="eyebrow">A clearer money picture</span><h2>Small steps. Stronger<br/>money habits.</h2><p>Everything you need to feel more in control of your finances at college.</p></div><div className="feature-grid home-features"><FeatureCard icon={<Wallet/>} number="01" title="Know where it goes" text="Track your spending and see your habits clearly, without the spreadsheet headache."/><FeatureCard icon={<Target/>} number="02" title="Save with a purpose" text="Set goals that feel doable and watch small contributions add up over time."/><FeatureCard icon={<BarChart3/>} number="03" title="Plan your next move" text="Explore educational investment scenarios with cash flow and risk in view."/></div></section><section className="section section-tint"><div className="container split-section"><div className="mini-dashboard"><div className="mini-top"><div><span className="eyebrow">Your overview</span><h3>Good morning, Alex</h3></div><span className="live-dot"/></div><div className="mini-money"><small>Available balance</small><strong>₹8,420</strong><span><TrendingUp size={14}/> Looking steady this month</span></div><div className="mini-bars">{[42,58,49,72,62,84,55,76,91,65,78,60].map((h,i)=><i key={i} style={{height:`${h}%`,opacity:.45+i*.045}}/>)}</div><div className="mini-legend"><span>Week 1</span><span>Week 2</span><span>Week 3</span><span>Week 4</span></div></div><div className="split-copy"><span className="eyebrow">Money, made understandable</span><h2>A little more clarity can change a lot.</h2><p>Get a friendly overview of your spending, savings and what may be coming next. No judgement, just useful context for your decisions.</p><Link to="/features" className="text-link">Explore all features <ArrowRight size={16}/></Link></div></div></section><section className="section container"><div className="section-heading"><span className="eyebrow">How it works</span><h2>Four steps to feeling<br/>more in control.</h2></div><div className="steps-grid">{[['01','Set your starting point','Tell us about your monthly plan and the goals that matter.'],['02','Track your spending','Add expenses or import a statement to see patterns clearly.'],['03','Build a saving rhythm','Create small, flexible savings goals around student life.'],['04','Explore your options','Compare educational scenarios with your cash needs in mind.']].map(x=><div className="step" key={x[0]}><span>{x[0]}</span><h3>{x[1]}</h3><p>{x[2]}</p></div>)}</div></section><section className="cta-band container"><div className="cta-orb"/><div><span className="eyebrow">Start where you are</span><h2>Feel better about your money,<br/>one small step at a time.</h2><p>Free to get started. Made with student life in mind.</p></div><Link className="btn btn-white btn-lg" to="/register">Create your account <ArrowRight size={17}/></Link></section></main></PublicLayout>}
function FeatureCard({icon,number,title,text}){return <article className="feature-card"><div className="feature-card-top"><span className="feature-icon">{icon}</span><span className="feature-number">{number}</span></div><h3>{title}</h3><p>{text}</p></article>}
const fullFeatures=[
 ['Student profile & budget','Start with your monthly plan, fixed expenses, savings target and financial goals. Keep expected income separate from the cash you actually have.',['Allowance and income planning','Fixed and flexible expense plans','Monthly saving targets','Personal financial goals'],<Wallet/>],
 ['Expenses & spending patterns','Bring your day-to-day spending into focus with manual entries, transaction history and statement import.',['Manual expense entry and editing','CSV statement import','Category spending views','Unusual amount alerts'],<Activity/>],
 ['Cash flow & runway','Understand what your recent spending could mean for the rest of the month. Forecasts are estimates based on available information.',['Actual balance and cash flow','Upcoming essential expenses','Safe-to-spend estimate','Runway and shortage signals'],<TrendingUp/>],
 ['Savings that fit real life','Build a virtual savings routine with goals and optional rules. Savings entries are earmarks, not bank transfers.',['Savings goals and progress','Round-up simulations','Daily streak checks','Surplus based suggestions'],<Coins/>],
 ['Investment simulator','Explore educational scenarios using the options and assumptions available from the server. No orders or holdings are created.',['Risk profile and affordability','Compare available options','See estimated projections','Run what-if scenarios'],<BarChart3/>],
 ['Liquidity guardrails','Check whether a suggested contribution leaves enough room for essential expenses and a cash buffer.',['Cash crunch signals','Emergency reserve awareness','Essential expense priority','Investment affordability'],<Shield/>],
 ['Financial health score','A simple snapshot of spending, savings and cash habits, with suggestions you can act on.',['Overall wellness score','Budget discipline','Savings consistency','Personal improvement ideas'],<HeartPulse/>],
 ['Financial emergency mode','Get a practical view of available cash, essential costs and possible reductions when plans change.',['Available cash assessment','Essentials vs optional costs','Contribution pause suggestion','Estimated runway in days'],<LifeBuoy/>]
];
const featureCards=[
 {title:'Student Profile & Budget',description:'Set your allowance, income sources and monthly budget in minutes.',icon:<Wallet/>},
 {title:'Expense Tracking & Impulse Detection',description:'Log expenses and review unusual spending alerts without guessing at intent.',icon:<Activity/>},
 {title:'Cash-Flow Forecasting',description:'See your future balance and spending trends to plan ahead confidently.',icon:<TrendingUp/>},
 {title:'Automated Micro-Savings',description:'Save small amounts regularly with smart, goal-based automation.',icon:<Coins/>},
 {title:'AI Micro-Investment Simulator',description:'Compare index, liquid fund and digital gold scenarios with risk in view.',icon:<BarChart3/>},
 {title:'Behavioral Risk Guardrails',description:'Get gentle nudges and limits to avoid overspending and stay on track.',icon:<Shield/>},
 {title:'Financial Health Score',description:'Track your overall financial wellness with a simple, understandable score.',icon:<HeartPulse/>},
 {title:'Financial Emergency Mode',description:'Quickly manage unexpected expenses with a temporary budget and support options.',icon:<LifeBuoy/>}
];
function Features(){return <PublicLayout active="/features"><main className="features-page"><span className="feature-orb feature-orb-top"/><span className="feature-orb feature-orb-bottom"/><section className="feature-page-heading"><span className="eyebrow feature-page-label">Features</span><h1>Powerful Tools for Smarter<br/><span>Student Finance</span></h1><p>All-in-one features to help you plan, track, save, and grow your money as a student.</p></section><section className="feature-grid-page">{featureCards.map((feature,i)=><article className="feature-tile" key={feature.title} style={{'--tile-index':i}}><span className="tile-icon">{feature.icon}</span><h2>{feature.title}</h2><p>{feature.description}</p><span className="tile-rule"/><span className="tile-arrow" aria-hidden="true"><ArrowRight size={16}/></span></article>)}</section></main></PublicLayout>}
function About(){
 const founders=['Pranoy Thakur','Sai Kore','Mahak Lalwani'];
 return <PublicLayout active="/about"><main className="about-page">
  <section className="about-hero container"><div className="about-hero-copy"><span className="eyebrow">Our story · Built for student life</span><h1>Making money feel<br/><span>more manageable.</span></h1><p>Smart FinTech is a student-first project for understanding everyday spending, building savings habits and exploring financial choices with more clarity.</p><a className="btn btn-primary" href="#our-belief">What guides us <ArrowRight size={16}/></a></div><aside className="about-note"><span className="about-note-mark"><Activity size={23}/></span><small>A thoughtful companion</small><strong>Clarity for the<br/>money decisions<br/>students make every day.</strong><div className="about-note-foot"><span>Spend thoughtfully</span><i/><span>Save steadily</span><i/><span>Learn as you go</span></div></aside></section>
  <div className="about-principles"><div className="container"><span>Student-first</span><i/><span>Built for clarity</span><i/><span>Education over promises</span><i/><span>Your choices stay yours</span></div></div>
  <section className="about-values" id="our-belief"><div className="container values-grid"><article className="value-lead"><span className="eyebrow">Why we’re here</span><h2>Money skills should grow with you.</h2><p>College brings new independence and new decisions. We’re building a thoughtful companion to help make those decisions easier to understand.</p></article><article className="about-value-card"><span className="value-icon"><Target/></span><small>01 · OUR MISSION</small><h3>Make the everyday clearer.</h3><p>Give students accessible tools to understand spending, build savings habits and explore financial choices.</p></article><article className="about-value-card"><span className="value-icon"><Sparkles/></span><small>02 · OUR VISION</small><h3>Confidence that grows.</h3><p>A future where every student can approach their money with clarity, confidence and room to learn.</p></article></div></section>
  <section className="section container beliefs"><div><span className="eyebrow">What we believe</span><h2>Helpful, honest,<br/>and built with care.</h2><p className="about-belief-intro">Financial tools should support students without taking control away from them.</p></div><div className="belief-list">{[['Clarity over complexity','Financial tools should help you understand, not overwhelm.'],['Progress over perfection','Small, steady steps matter more than getting everything right.'],['Your choices stay yours','Insights support your decisions; they never make them for you.']].map(([a,b],i)=><article key={a}><span>0{i+1}</span><div><h3>{a}</h3><p>{b}</p></div><ArrowRight size={18}/></article>)}</div></section>
  <section className="section section-tint" id="founders"><div className="container founders"><div className="founders-intro"><span className="eyebrow">The people behind the project</span><h2>Made with a student perspective.</h2><p>Meet the team exploring how technology can make personal finance more approachable.</p><small>Founder profile URLs haven’t been supplied yet.</small></div><div className="founder-grid">{founders.map((name,i)=><article className="founder" key={name}><span className="founder-index">0{i+1}</span><div className="founder-monogram">{name.split(' ').map(s=>s[0]).join('')}</div><div className="founder-copy"><h3>{name}</h3><p>Co-founder</p></div><div className="founder-links" aria-label="Social profile links unavailable"><span title="LinkedIn URL not supplied" aria-disabled="true"><Linkedin size={15}/></span><span title="GitHub URL not supplied" aria-disabled="true"><Github size={15}/></span></div></article>)}</div></div></section>
 </main></PublicLayout>
}
function HowItWorks(){const steps=[['01','Set up your student profile','Add your monthly allowance plan, fixed costs, opening cash if you know it, and a savings target.'],['02','Track and understand expenses','Record expenses as you go or upload a CSV statement. Explore category totals and transaction history.'],['03','Build savings habits','Create a goal and use optional rules to estimate small, manageable contributions.'],['04','Make informed decisions','Review cash-flow estimates, liquidity signals and educational investment scenarios before deciding.']];return <PublicLayout active="/how-it-works"><main><section className="inner-hero container"><span className="eyebrow">Simple by design</span><h1>A clearer money picture,<br/><span>step by step.</span></h1><p>Get set up in minutes, then use simple tools to understand what’s happening and what could come next.</p></section><section className="how-preview container"><img src="/brand/get-started-visual-1cfcd5.png" alt="Illustration from the Smart FinTech setup design"/></section><section className="section container how-steps">{steps.map(([num,title,desc],i)=><article className="how-step" key={num}><div className="how-step-number">{num}</div><div><span className="eyebrow">Step {i+1}</span><h2>{title}</h2><p>{desc}</p></div><div className="how-step-icon">{[<BriefcaseBusiness/>,<Activity/>,<Target/>,<Lightbulb/>][i]}</div></article>)}</section><section className="center-cta container"><h2>Your money story starts with one step.</h2><Link to="/register" className="btn btn-primary btn-lg">Create your account <ArrowRight size={16}/></Link></section></main></PublicLayout>}
function Contact(){return <PublicLayout><main><section className="inner-hero container"><span className="eyebrow">We’re listening</span><h1>Say hello.</h1><p>Questions or product feedback? We’re not receiving messages through this page yet.</p></section><section className="contact-layout container"><div className="form-card contact-form"><h2>Feedback form unavailable</h2><p>No message delivery service is configured, so this page cannot submit or send your message.</p><Button type="button" disabled>Message sending unavailable</Button></div><aside className="contact-aside"><span className="feature-icon feature-icon-large"><Mail/></span><h3>We can’t receive messages here yet.</h3><p>This placeholder does not collect or transmit your contact details. Please check back when a support channel is published.</p></aside></section></main></PublicLayout>}
function AuthPage({mode}){const isRegister=mode==='register';const[showPass,setShowPass]=useState(false);const[loading,setLoading]=useState(false);const[err,setErr]=useState('');const{setUser}=useAuth();const nav=useNavigate();const[values,setValues]=useState({name:'',email:'',password:'',confirm:''});const change=e=>setValues({...values,[e.target.name]:e.target.value});async function submit(e){e.preventDefault();setErr('');if(isRegister&&values.password!==values.confirm){setErr('Passwords do not match.');return;}setLoading(true);try{if(!isRegister&&values.email.trim().toLowerCase()===DEMO_EMAIL&&values.password===DEMO_PASSWORD){const demoUser={id:'demo-student',name:'Pranoy Thakur',email:DEMO_EMAIL,isDemo:true};sessionStorage.setItem('smartfin_demo_user',JSON.stringify(demoUser));setUser(demoUser);nav('/app');return;}sessionStorage.removeItem('smartfin_demo_user');const result=isRegister?await api.register({name:values.name,email:values.email,password:values.password}):await api.login({email:values.email,password:values.password});const account=result?.user||result;setUser(account);nav(result?.profileComplete?'/app':'/onboarding');}catch(e){setErr(e.message)}finally{setLoading(false)}}return <main className="auth-page"><div className="auth-visual"><div className="auth-brand"><Logo/></div><div className="auth-visual-content"><span className="eyebrow">Money tools for student life</span><h1>Make money<br/>feel a little<br/><span>less complicated.</span></h1><p>Plan, track, save and grow — at your pace.</p><div className="auth-checks"><span><CheckCircle2/> Track everyday expenses</span><span><CheckCircle2/> Build savings goals</span><span><CheckCircle2/> Explore with confidence</span></div></div><div className="auth-visual-bottom">Smart FinTech <span>·</span> Made for students</div></div><div className="auth-content"><div className="auth-mobile-brand"><Logo/></div><Link to="/" className="back-link"><ChevronLeft size={17}/> Back to home</Link><form className="auth-form" onSubmit={submit}><span className="eyebrow">{isRegister?'Your next chapter':'Welcome back'}</span><h2>{isRegister?'Create your account':'Log in to Smart FinTech'}</h2><p>{isRegister?'Start making sense of your money. It only takes a moment.':'Pick up right where you left off.'}</p>{!isRegister&&<div className="demo-login-card"><div><b>Demo access</b><small>Synthetic workspace · local browser data</small></div><span><code>{DEMO_EMAIL}</code><code>{DEMO_PASSWORD}</code></span><button type="button" onClick={()=>setValues({...values,email:DEMO_EMAIL,password:DEMO_PASSWORD})}>Use demo credentials</button></div>}{err&&<div className="form-error-box"><Info size={17}/>{err}</div>}{isRegister&&<label>Full name<input name="name" value={values.name} onChange={change} required minLength="2" autoComplete="name" placeholder="Your name"/></label>}<label>College email<input name="email" value={values.email} onChange={change} required type="email" autoComplete="email" placeholder="you@college.edu"/></label><label>Password<div className="password-wrap"><input name="password" value={values.password} onChange={change} required minLength="8" type={showPass?'text':'password'} autoComplete={isRegister?'new-password':'current-password'} placeholder="At least 8 characters"/><button type="button" aria-label="Toggle password visibility" onClick={()=>setShowPass(!showPass)}>{showPass?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>{isRegister&&<label>Confirm password<input name="confirm" value={values.confirm} onChange={change} required minLength="8" type={showPass?'text':'password'} autoComplete="new-password" placeholder="Enter your password again"/></label>}<Button type="submit" disabled={loading} className="auth-submit">{loading?<><span className="spinner"/> Please wait…</>:isRegister?'Create account':'Log in'}{!loading&&<ArrowRight size={16}/>}</Button><div className="auth-switch">{isRegister?'Already have an account?':'New to Smart FinTech?'} <Link to={isRegister?'/login':'/register'}>{isRegister?'Log in':'Get started'}</Link></div><div className="auth-privacy"><LockKeyhole size={14}/> Your account is protected with secure sign-in.</div></form><div className="auth-footer"><Link to="/contact">Need help?</Link><span>© 2026 Smart FinTech</span></div></div></main>}


const appNav=[['Dashboard','/app',Home],['Expenses','/app/transactions',CreditCard],['Budget','/app/budgets',Layers],['Cash Flow','/app/cash-flow',TrendingUp],['Savings','/app/savings',PiggyBank],['Investments','/app/investments',TrendingUp],['Smart Tools','/app/tools',Sparkles],['Health Score','/app/health',HeartPulse],['Emergency Mode','/app/emergency',ShieldAlert]];
function AppShell({children}) {
  const {darkMode,setDarkMode}=useContext(ThemeContext);
  const [sidebar, setSidebar] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const [userMenu, setUserMenu] = useState(false);
  const sidebarRef = useRef(null);
  const menuButtonRef = useRef(null);
  const sidebarWasOpen = useRef(false);
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (!sidebar) {
      if (sidebarWasOpen.current) menuButtonRef.current?.focus();
      sidebarWasOpen.current = false;
      return undefined;
    }

    sidebarWasOpen.current = true;
    const focusable = [...sidebarRef.current.querySelectorAll('a[href], button:not(:disabled)')];
    const focusTimer = window.setTimeout(() => sidebarRef.current?.querySelector('.sidebar-close')?.focus(), 0);
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setSidebar(false);
        return;
      }
      if (event.key !== 'Tab' || !focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!sidebarRef.current.contains(document.activeElement) || (event.shiftKey && document.activeElement === first)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [sidebar]);
  useEffect(() => {
    api.alerts().then(value => setAlerts(Array.isArray(value) ? value : [])).catch(() => {});
  }, []);
  async function logout() {
    if (user?.isDemo) sessionStorage.removeItem('smartfin_demo_user');
    else try { await api.logout(); } catch {}
    setUser(null);
    navigate('/login');
  }
  const initials = (user?.name || user?.fullName || 'ST').split(' ').map(part => part[0]).slice(0, 2).join('').toUpperCase();
  const unread = alerts.filter(alert => !alert.readAt && !alert.isRead).length;
  return <div className={`app-shell ${darkMode ? 'theme-dark' : ''} ${location.pathname === '/app' ? 'dashboard-shell' : ''}`}>
    <aside ref={sidebarRef} id="student-navigation" className={`sidebar ${sidebar ? 'sidebar-open' : ''}`} role={sidebar ? 'dialog' : undefined} aria-modal={sidebar ? 'true' : undefined} aria-label={sidebar ? 'Student navigation' : undefined}>
      <div className="sidebar-brand"><Logo/><button className="icon-btn sidebar-close" onClick={() => setSidebar(false)} aria-label="Close navigation"><X/></button></div>
      <nav className="side-nav" aria-label="Student workspace">
        {appNav.map(([label, url, Icon]) => <NavLink end={url === '/app'} key={url} to={url} onClick={() => setSidebar(false)}><Icon size={20}/><span>{label}</span></NavLink>)}
      </nav>
      <div className="sidebar-bottom">
        <NavLink to="/app/settings" onClick={() => setSidebar(false)}><Settings size={20}/><span>Settings</span></NavLink>
        <button type="button" onClick={logout}><LogOut size={20}/><span>Log Out</span></button>
      </div>
    </aside>
    {sidebar && <button className="sidebar-shade" aria-label="Close navigation" onClick={() => setSidebar(false)}/>}
    <div className="app-main">
      <header className="app-topbar">
        <button ref={menuButtonRef} className="icon-btn menu-toggle" onClick={() => setSidebar(true)} aria-label="Open navigation" aria-expanded={sidebar} aria-controls="student-navigation"><Menu/></button>
        <WorkspaceSearch/>
        <div className="top-actions">
          <span className="demo-indicator"><i/>{user?.isDemo ? 'Sample data' : user ? 'Signed in' : 'Sample data'}</span>
          <button type="button" className="top-theme-toggle" aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'} aria-pressed={darkMode} onClick={()=>setDarkMode(value=>!value)}>{darkMode?<Sun size={18}/>:<Moon size={18}/>}</button>
          <button className="icon-btn notification-btn" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`} onClick={() => navigate('/app/alerts')}><Bell size={20}/>{unread > 0 && <i/>}</button>
          <button type="button" className="top-profile" aria-expanded={userMenu} onClick={() => setUserMenu(value => !value)}>
            <span className="top-avatar">{initials}</span><span className="top-profile-copy"><b>{user?.name || user?.fullName || 'Student account'}</b><small>Student</small></span><ChevronDown size={18}/>
          </button>
          {userMenu && <div className="top-user-menu"><Link to="/app/settings" onClick={() => setUserMenu(false)}><Settings size={16}/>Settings</Link><button onClick={logout}><LogOut size={16}/>Log Out</button></div>}
        </div>
      </header>
      <main className="app-content">{children}</main>
    </div>
  </div>;
}
function Card({children,className='',id}){return <section id={id} className={`app-card ${className}`}>{children}</section>}
function StatCard({label,value,change,icon,color='purple',note}){return <Card className="stat-card"><div className="stat-top"><span>{label}</span><span className={`stat-icon stat-${color}`}>{icon}</span></div><strong>{value}</strong>{note?<small className="stat-note">{note}</small>:<span className={`stat-change ${change?.startsWith('-')?'positive':''}`}>{change&&<TrendingUp size={13}/>} {change}</span>}</Card>}

function InvestmentsPage(){
 const[options,setOptions]=useState([]),[risk,setRisk]=useState('moderate'),[amount,setAmount]=useState(1000),[horizon,setHorizon]=useState(3),[selected,setSelected]=useState('index_fund'),[result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true);
 useEffect(()=>{api.options().then(v=>{const loaded=Array.isArray(v)?v:(v?.items||v?.options||[]);setOptions(loaded);if(!loaded.length)setError('No investment assumptions are available from the server.');}).catch(e=>setError(e.message)).finally(()=>setLoading(false))},[]);
 const rows=options.map(option=>({id:option.id,name:option.label||option.name||option.id,risk:option.riskLevel,annualReturnScenarios:option.annualReturnScenarios||{}}));
 const selectedOption=rows.find(row=>row.id===selected)||rows[0];
 const serverProjection=result?.selectedProjection?.optionId===selectedOption?.id&&result?.selectedProjection?.scenario===risk
  ?result.selectedProjection
  :result?.projections?.find(item=>item.optionId===selectedOption?.id&&item.scenario===risk);
 const optionProjections=result?.projections?.filter(item=>item.optionId===selectedOption?.id)||[];
 const chartRows=optionProjections.map(item=>({name:titleCase(item.scenario),scenario:item.scenario,estimate:item.estimatedValue}));
 const selectedEstimate=serverProjection?.estimatedValue??null;
 async function run(){if(!selectedOption)return;setBusy(true);setError('');try{setResult(await api.compareSimulations({monthlyAmount:Number(amount),durationMonths:Number(horizon)*12,optionId:selectedOption.id,scenario:risk,contributionTiming:'end'}))}catch(e){setResult(null);setError(`${e.message} No projection is available until the backend calculation succeeds.`)}finally{setBusy(false)}}
 if(loading)return <><PageTitle eyebrow="LEARN BEFORE YOU DECIDE" title="Investment simulator" description="Explore educational examples and compare assumptions at your own pace."/><PageSkeleton label="Loading investment assumptions"/></>;
 return <>
  <PageTitle eyebrow="LEARN BEFORE YOU DECIDE" title="Investment simulator" description="Explore educational examples and compare assumptions at your own pace."/>
  <div className="data-note"><Info size={15}/>Educational estimates only. These projections are not guaranteed returns, financial advice, or real investments.</div>
  <div className="simulator-layout investment-page">
   <Card className="sim-controls">
    <div className="card-heading"><div><h3>Build a scenario</h3><p>Adjust the assumptions to see how they affect estimates.</p></div><span className="feature-icon"><SlidersIcon/></span></div>
    <label>Monthly contribution <div className="range-value">{money(amount)}</div><input className="range" type="range" min="100" max="10000" step="100" value={amount} onChange={e=>{setAmount(e.target.value);setResult(null)}}/><div className="range-labels"><span>₹100</span><span>₹10,000</span></div></label>
    <label>Time horizon<select value={horizon} onChange={e=>{setHorizon(e.target.value);setResult(null)}}><option value="1">1 year</option><option value="3">3 years</option><option value="5">5 years</option><option value="10">10 years</option></select></label>
    <label>Risk scenario<select value={risk} onChange={e=>setRisk(e.target.value)}><option value="conservative">Conservative</option><option value="moderate">Moderate</option><option value="optimistic">Optimistic</option></select></label>
    <label>Option<select value={selectedOption?.id||''} onChange={e=>setSelected(e.target.value)}>{rows.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
    <Button onClick={run} disabled={busy||!selectedOption}>{busy?'Calculating…':'Run scenario'} <ArrowRight size={16}/></Button>{error&&<p className="form-error">{error}</p>}
   </Card>
   <Card className="sim-result">
    <div className="card-heading"><div><span className="eyebrow">SELECTED PROJECTION</span><h3>{selectedOption?`${selectedOption.name} · ${titleCase(risk)}`:'Investment assumptions unavailable'}</h3></div><span className="sim-badge">{serverProjection?`${serverProjection.annualReturnAssumption}% p.a.`:'Run to calculate'}</span></div>
    <p className="range-value">{selectedEstimate==null?'—':money(selectedEstimate)}</p>
    {selectedOption&&<p className="projection-caption">Assumed annual return: {serverProjection?`${serverProjection.annualReturnAssumption}%`:'Run the scenario to calculate'} · Associated risk: {titleCase(serverProjection?.riskLevel||selectedOption.risk||'unknown')}.</p>}
    <div className={`projection-chart ${chartRows.length?'has-data':'is-empty'}`}>{chartRows.length?<ResponsiveContainer width="100%" height="100%"><BarChart data={chartRows} margin={{top:10,right:10,left:-12,bottom:0}}><CartesianGrid vertical={false} stroke="#eeeaf9"/><XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill:'#747187',fontSize:12}}/><YAxis axisLine={false} tickLine={false} tick={{fill:'#8d8a9d',fontSize:11}}/><Tooltip formatter={v=>money(v)}/><Bar dataKey="estimate" fill="#6a56d5" radius={[7,7,0,0]} barSize={44}>{chartRows.map(item=><Cell key={item.scenario} fill={item.scenario===risk?'#4935c6':'#a99af5'}/>)}</Bar></BarChart></ResponsiveContainer>:<span>Run a scenario to see the projected values.</span>}</div>
    <div className="option-list">{rows.map((row,index)=><div className="option-row" key={row.id}><span className={`option-dot dot-${index%3}`}/><span><b>{row.name}</b><small>{row.risk}</small></span><strong>{row.annualReturnScenarios[risk]??'—'}% <small>{titleCase(risk)} annual assumption</small></strong></div>)}</div>
    {result?.riskAssessment?.status==='assessed'&&<p className="projection-caption" role="status">Risk assessment: {title(result.riskAssessment.level)} ({result.riskAssessment.score}/100). {serverProjection?.riskProfileFit==='above_assessed_profile'?'This option has higher volatility than your assessment profile indicates.':''} The calculation considers income regularity, essential expenses, savings runway, investment horizon, and loss comfort.</p>}
    <p className="projection-caption">{chartRows.length?'The chart shows the backend’s conservative, moderate and optimistic results for this option. ':''}All outcomes use end-of-month contributions. Actual results may be lower, including a loss of principal.</p>
   </Card>
  </div>
  <div className="guardrail-note"><Shield size={18}/><span><b>Keep a cash cushion first.</b> Planned contributions should fit after essential expenses and emergency needs. The simulator does not place orders or move money.</span><Link to="/app/emergency">Check liquidity <ArrowRight size={14}/></Link></div>
  {result?.decisionSupport&&<Card className="decision-support-card"><div className="card-heading"><div><span className="eyebrow">BEGINNER DECISION SUPPORT</span><h3>{result.decisionSupport.verdictLabel}</h3><p>{result.decisionSupport.summary}</p></div><span className={`decision-badge decision-${result.decisionSupport.verdict}`}>{titleCase(result.decisionSupport.recommendation)}</span></div><div className="decision-highlights">{result.decisionSupport.recommendedOption&&<div className="decision-highlight"><small>Best beginner fit for {horizon} yr{Number(horizon)===1?'':'s'}</small><b>{result.decisionSupport.recommendedOption.optionLabel}</b><span>{result.decisionSupport.recommendedOption.reason}</span></div>}<div className="decision-highlight"><small>Safe monthly headroom</small><b>{result.decisionSupport.recommendedMonthlyAmount==null?'Set opening cash':`${money(result.decisionSupport.recommendedMonthlyAmount)}/mo`}</b><span>After essentials, emergency reserve, and {money(result.decisionSupport.monthlySavingsCommitment||0)}/mo savings commitment.</span></div></div><div className="decision-factors">{result.decisionSupport.factors?.map(factor=><div className={`decision-factor status-${factor.status}`} key={factor.key}><div className="decision-factor-head"><b>{factor.label}</b><span>{factor.valueSummary}</span></div><p>{factor.explanation}</p></div>)}</div>{result.decisionSupport.nextSteps?.length>0&&<div className="decision-next-steps"><b>Suggested next steps</b><ul>{result.decisionSupport.nextSteps.map((step,index)=><li key={index}>{step}</li>)}</ul></div>}</Card>}
  {result?.projections&&<Card className="simulation-result"><div className="card-heading"><div><h3>Scenario outcomes · {serverProjection?.optionLabel||selectedOption?.name}</h3><p>Backend projections for the selected investment option.</p></div><strong className="simulation-result-guardrail">Guardrail: {titleCase(result.recommendation)}</strong></div><div className="table-scroll"><table className="data-table simulation-outcomes-table"><thead><tr><th>Scenario</th><th>Annual return</th><th>Investment risk</th><th>Estimated value</th><th>Estimated gain</th></tr></thead><tbody>{optionProjections.map(item=><tr key={item.optionId+'-'+item.scenario} aria-selected={item.scenario===risk}><td>{titleCase(item.scenario)}{item.scenario===risk?' · Selected':''}</td><td>{item.annualReturnAssumption}%</td><td>{titleCase(item.riskLevel)}</td><td>{money(item.estimatedValue)}</td><td>{money(item.estimatedGain)}</td></tr>)}</tbody></table></div><p className="projection-caption">{result.guardrailMessage||'Cash-flow guardrail: proceed'} Actual outcomes may differ; no investment is made.</p></Card>}
 </>;
}
function SlidersIcon(){return <Filter/>}
function HealthPage(){
 const [health,setHealth]=useState(null),[historyData,setHistoryData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const isDemo=Boolean(window.sessionStorage.getItem('smartfin_demo_user'));
 useEffect(()=>{let active=true;Promise.allSettled([api.health(),api.healthHistory(6)]).then(([hRes,histRes])=>{if(!active)return;if(hRes.status==='fulfilled')setHealth(hRes.value);else setError(hRes.reason?.message||'Unable to load health score.');if(histRes.status==='fulfilled')setHistoryData(histRes.value);}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[]);
 const rawScore=health?.score,hasScore=rawScore!==null&&rawScore!==undefined&&Number.isFinite(Number(rawScore));
 const score=hasScore?Math.max(0,Math.min(100,Number(rawScore))):(isDemo&&error?78:null);
 const labels={budgetAdherence:'Budget adherence',savingsConsistency:'Savings consistency',expenseStability:'Expense stability',emergencyLiquidity:'Emergency liquidity',investmentAffordability:'Investment affordability'};
 const source=health?.components??health?.factors;
 const parts=Array.isArray(source)?source.map((item,index)=>({key:item.id||item.name||index,name:item.name||item.label||'Financial factor',score:item.score??item.value??item.points,weight:item.weight})):source&&typeof source==='object'?Object.entries(source).map(([key,value])=>({key,name:labels[key]||key.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase()),score:value?.score??value?.value??value?.points,weight:value?.weight})):isDemo?[{key:'spending',name:'Spending consistency',score:82},{key:'savings',name:'Savings performance',score:71},{key:'liquidity',name:'Available liquidity',score:76},{key:'budget',name:'Budget discipline',score:84}]:[];
 const validParts=parts.filter(item=>item.score!==null&&item.score!==undefined&&Number.isFinite(Number(item.score))).map(item=>({...item,score:Math.max(0,Math.min(100,Number(item.score)))}));
 const recommendations=Array.isArray(health?.recommendations)?health.recommendations.filter(item=>typeof item==='string'&&item.trim()):[];
 const rating=health?.rating||(isDemo&&error?'good':'insufficient_data');
 const ratingLabel=healthRatingLabel(rating);
 const historyPoints=(historyData?.history||[]).filter(item=>item.score!=null);
 const delta=historyData?.deltaFromPrevious;
 if(loading)return <div className="health-page"><PageTitle eyebrow="YOUR MONEY HABITS" title="Financial health" description="A snapshot to help you reflect and choose a helpful next step."/><PageSkeleton label="Loading financial health"/></div>;
 return <div className="health-page"><PageTitle eyebrow="YOUR MONEY HABITS" title="Financial health" description="A snapshot to help you reflect and choose a helpful next step."/>
  <div className="data-note"><Info size={15}/>This score is an educational indicator based on available data, not a credit score or financial assessment.</div>
  {error&&<div className="data-note" role="status"><WifiOff size={15}/>{isDemo?'Showing the local demo score because the health service is unavailable.':'Health data could not be loaded. Try refreshing the page.'}</div>}
  <div className="health-layout"><Card className="health-overview"><span className="eyebrow">OVERALL WELLNESS</span>{score!==null?<><div className="score-display"><div className="score-gauge" style={{'--score':score+'%'}}><div><strong>{score}</strong><small>/ 100</small></div></div><div><h2>{ratingLabel}</h2><p>Backend rating · Based on currently available health signals.</p>{delta!=null&&<span className={`health-delta-badge ${delta>0?'up':delta<0?'down':'flat'}`}>{delta>=0?'+':''}{delta} pts vs last month</span>}</div></div><div className="health-sparkline">{historyPoints.length?<ResponsiveContainer width="100%" height={115}><AreaChart data={historyPoints} margin={{top:8,right:8,left:-24,bottom:0}}><defs><linearGradient id="healthHistFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#4935c6" stopOpacity={0.22}/><stop offset="100%" stopColor="#4935c6" stopOpacity={0.02}/></linearGradient></defs><CartesianGrid stroke="#eee9fa" vertical={false}/>  <XAxis dataKey="label" tick={{fontSize:12,fill:'#747187'}}/><YAxis domain={[0,100]} tick={{fontSize:12,fill:'#8d8a9d'}}/><Tooltip content={({active,payload})=>{if(!active||!payload?.length)return null;const d=payload[0].payload;return <div className="timeline-tooltip"><b>{d.label}</b><div><span>Score</span><b>{d.score} / 100</b></div><div><span>Rating</span><b>{healthRatingLabel(d.rating)}</b></div></div>;}}/><Area type="monotone" dataKey="score" stroke="#4935c6" strokeWidth={2.5} fill="url(#healthHistFill)" dot={{r:3.5,fill:'#4935c6',stroke:'#fff',strokeWidth:1.5}} activeDot={{r:5}}/></AreaChart></ResponsiveContainer>:<div className="screen-empty compact">Record activity across months to see your score history.</div>}</div><small className="estimate-note">{historyData?.methodology||'Score history is calculated from monthly recorded budgets, savings, and expenses. This is not a validated financial standard.'}</small></>:<div className="health-no-score"><span className="recommend-icon"><HeartPulse/></span><h2>More activity needed</h2><p>There isn’t enough recorded information to calculate a health score yet. Add transactions and budgets, then check back.</p></div>}</Card>
   <Card className="health-factors"><div className="card-heading"><div><h3>What makes up your score</h3><p>Only available factors are included</p></div><HeartPulse color="#4935c6"/></div>{validParts.length?validParts.map((part,index)=><div className="factor-row" key={part.key}><div><span>{part.name}</span><b>{part.score}</b></div><div className="progress"><i style={{width:part.score+'%'}}/></div></div>):<div className="screen-empty compact">No score factors are available yet. The score appears when the underlying financial data is sufficient.</div>}{Array.isArray(health?.missingComponents)&&health.missingComponents.length>0&&<div className="health-missing-factors"><p>More activity will unlock these factors:</p>{health.missingComponents.map(key=><div className="health-missing-factor" key={key}><span>{labels[key]||key}</span><small>Not enough data yet</small></div>)}</div>}</Card></div>
  {historyPoints.length>0&&<Card className="health-history-card"><div className="card-heading"><div><span className="eyebrow">WELLNESS OVER TIME</span><h3>6-Month Financial Health History</h3><p>{historyData?.averageScore!=null?`Average score: ${historyData.averageScore}/100`:''}{historyData?.bestMonth?` · Best month: ${historyData.bestMonth.label} (${historyData.bestMonth.score}/100)`:''}</p></div><span className="sim-badge">{titleCase(historyData?.trendDirection||'history')}</span></div><div className="health-history-grid">{(historyData?.history||[]).map(item=><div key={item.month} className={`health-month-tile ${item.score==null?'empty':''}`}><small>{item.label}</small><strong>{item.score==null?'—':item.score}</strong><span>{item.score==null?'Insufficient data':healthRatingLabel(item.rating)}</span></div>)}</div></Card>}
  <section className="health-recommendations"><div className="health-recommendations-head"><span className="eyebrow">YOUR NEXT STEPS</span><h2>Small actions, steady progress.</h2><p>Suggestions from your available financial health data.</p></div>{recommendations.length?<div className="recommendation-grid">{recommendations.map((item,index)=><Card key={index}><span className="recommend-icon">{index===0?<Target/>:index===1?<Wallet/>:<Activity/>}</span><span className="eyebrow">STEP {String(index+1).padStart(2,'0')}</span><h3>{item}</h3><p>Use this as a prompt for your next money check-in.</p></Card>)}</div>:<Card className="health-recommendation-empty"><CircleHelp/><span>{score===null?'Recommendations will appear after enough financial activity is recorded.':'No specific changes are suggested from the current health data.'}</span></Card>}</section>
 </div>;
}

function EmergencyPage(){
 const[liquidity,setLiquidity]=useState(null),[result,setResult]=useState(null),[scenario,setScenario]=useState('extra_expense'),[durationMonths,setDurationMonths]=useState(1),[delayDays,setDelayDays]=useState(30),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[actualCash,setActualCash]=useState(0),[essentialExpenses,setEssentialExpenses]=useState(0),[cashOverride,setCashOverride]=useState(false),[essentialsOverride,setEssentialsOverride]=useState(false),[amount,setAmount]=useState(900),[isActive,setIsActive]=useState(false);
 useEffect(()=>{let active=true;api.liquidity().then(value=>{if(!active)return;setLiquidity(value);setActualCash(value.actualCash==null?0:Number(value.actualCash));setEssentialExpenses(value.upcomingEssentialExpenses==null?0:Number(value.upcomingEssentialExpenses))}).catch(failure=>{if(active)setError(`Unable to load current liquidity: ${failure.message||'data is unavailable'}`)}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[]);
 const scenarioLabels={extra_expense:'Unexpected expense',income_reduction:'Income reduction',allowance_delay:'Allowance delay',savings_increase:'Savings increase'};
 const viewLabel=loading?'Loading data':isActive?'Emergency mode active':result?'Scenario complete':'Live snapshot';
 const currentRunway=result?result.projected?.estimatedRunwayDays:liquidity?.runwayDays,currentRunwayValue=Number(currentRunway),hasRunway=currentRunway!=null&&Number.isFinite(currentRunwayValue),currentPictureWarning=result?.projected?.liquidityWarning===true;
 const currentPictureHeading=currentPictureWarning||hasRunway&&currentRunwayValue<7?'Cash may not cover upcoming essentials.':!hasRunway?'Review your cash runway.':currentRunwayValue<30?'Plan carefully around upcoming bills.':'There’s some breathing room.';
 const actualCashLimit=Math.max(30000,Number(liquidity?.actualCash)||0,actualCash),essentialLimit=Math.max(15000,Number(liquidity?.upcomingEssentialExpenses)||0,essentialExpenses);
 async function run(){const amountValue=Number(amount),duration=Number(durationMonths),delay=Number(delayDays),cashValue=Number(actualCash),essentialValue=Number(essentialExpenses);if(![amountValue,duration,delay,cashValue,essentialValue].every(Number.isFinite)||amountValue<=0||duration<1||duration>12||cashValue<0||essentialValue<0||(scenario==='allowance_delay'&&(delay<1||delay>90))){setError('Enter valid non-negative cash and essential expenses, a positive scenario amount, and an allowed duration or delay.');return}setBusy(true);setError('');try{setResult(await api.whatIf({scenario,amount:amountValue,durationMonths:scenario==='allowance_delay'?1:duration,...(scenario==='allowance_delay'?{delayDays:delay}:{}),...(liquidity?.actualCash!=null||cashOverride?{actualCash:cashValue}:{}),...(liquidity?.upcomingEssentialExpenses!=null||essentialsOverride?{upcomingEssentialExpenses:essentialValue}:{})}));setIsActive(true)}catch(e){setError(`${e.message} No account changes were made.`)}finally{setBusy(false)}}
 if(loading)return <div className="emergency-page"><PageTitle eyebrow="WHEN PLANS CHANGE" title="Emergency mode" description="Review your current liquidity and test planning scenarios."/><PageSkeleton label="Loading emergency planning data"/></div>;
 return <div className="emergency-page">
  <PageTitle eyebrow="WHEN PLANS CHANGE" title="Emergency mode" description="Review your current liquidity and test planning scenarios." action={<span className="emergency-badge"><span/> {viewLabel}</span>}/>
  <div className="data-note"><Info size={15}/>Scenarios are non-mutating planning estimates. They do not create transactions, change savings, pause accounts, cancel payments, or modify investments.</div>
  {error&&<AlertBox>{error}</AlertBox>}
  <Card className="emergency-banner"><span className="emergency-emblem"><ShieldAlert size={27}/></span><div><span className="eyebrow">YOUR CURRENT PICTURE</span><h2>{currentPictureHeading}</h2><p>{result?'This runway estimate reflects your changed scenario assumptions. No account data was changed.':'Post-obligation runway reserves cash for upcoming planned bills. Activate this temporary planning view when you need to test a change.'}</p></div><span className="banner-days"><b>{loading?'…':currentRunway==null?'—':currentRunway}</b><small>days after<br/>planned bills</small></span><Button variant={isActive?'outline':'primary'} onClick={()=>{if(isActive){setIsActive(false);setResult(null);return}setIsActive(true);document.getElementById('emergency-scenario-assumptions')?.scrollIntoView({behavior:'smooth',block:'center'})}} disabled={loading}>{isActive?'Exit emergency mode':'Activate emergency mode'} <ArrowRight size={15}/></Button></Card>
  <div className="emergency-grid">
   <Card className="emergency-cash" id="emergency-scenario-assumptions"><h3>Scenario assumptions</h3><p>Choose the change you want to test. Overrides apply to this simulation only and are not saved.</p>
    <div className="emergency-assumption-fields">
    <label>Adjusted actual cash <span>{liquidity?.actualCash==null&&!cashOverride?'Set scenario override · ':''}{money(actualCash)}</span><input type="range" min="0" max={actualCashLimit} step="100" value={actualCash} onChange={e=>{setActualCash(Number(e.target.value));setCashOverride(true);setResult(null)}}/></label>
    <label>Adjusted essential expenses due soon <span>{liquidity?.upcomingEssentialExpenses==null&&!essentialsOverride?'Set scenario override · ':''}{money(essentialExpenses)}</span><input type="range" min="0" max={essentialLimit} step="100" value={essentialExpenses} onChange={e=>{setEssentialExpenses(Number(e.target.value));setEssentialsOverride(true);setResult(null)}}/></label>
    <label>Scenario<select value={scenario} onChange={e=>{setScenario(e.target.value);setResult(null)}}><option value="extra_expense">Unexpected expense</option><option value="income_reduction">Income reduction</option><option value="allowance_delay">Allowance delay</option><option value="savings_increase">Increased savings</option></select></label>
    <label>{scenario==='extra_expense'?'Unexpected expense amount':scenario==='income_reduction'?'Monthly income reduction':scenario==='allowance_delay'?'Allowance amount delayed':'Additional monthly savings'} <span>{money(amount)}</span><input type="range" min="0" max="8000" step="100" value={amount} onChange={e=>{setAmount(Number(e.target.value));setResult(null)}}/></label>
    {scenario!=='allowance_delay'&&<label>Scenario duration in months<input type="number" min="1" max="12" step="1" value={durationMonths} onChange={e=>{setDurationMonths(e.target.value);setResult(null)}}/></label>}
    {scenario==='allowance_delay'&&<label>Delay allowance by days<input type="number" min="1" max="90" step="1" value={delayDays} onChange={e=>{setDelayDays(e.target.value);setResult(null)}}/></label>}
    </div>
    <Button variant="outline" onClick={run} disabled={busy||loading||Number(amount)<=0||Number(durationMonths)<1||Number(durationMonths)>12||(scenario==='allowance_delay'&&(Number(delayDays)<1||Number(delayDays)>90))}>{busy?'Checking…':'Run planning simulation'} <ArrowRight size={15}/></Button>{Number(amount)<=0&&<p className="projection-caption">Set a positive scenario amount to run the simulation.</p>}
   </Card>
   <Card className="emergency-breakdown"><div className="card-heading"><div><h3>Current liquidity</h3><p>Values below are the backend liquidity response, not scenario overrides.</p></div><span className="feature-icon"><Wallet/></span></div>
    <div className="breakdown-row"><span><i className="bd-purple"/> Actual cash</span><b>{money(liquidity?.actualCash)}</b></div>
    <div className="breakdown-row"><span><i className="bd-orange"/> Reserved savings</span><b>{money(liquidity?.reservedSavings)}</b></div>
    <div className="breakdown-row"><span><i className="bd-orange"/> Upcoming essential expenses</span><b>{money(liquidity?.upcomingEssentialExpenses)}</b></div>
    <div className="breakdown-row breakdown-total"><span>Available to spend</span><b>{money(liquidity?.availableToSpend)}</b></div>
    <div className="breakdown-row"><span>Average daily spending</span><b>{money(liquidity?.averageDailySpend)}</b></div>
    <div className="runway-callout"><Clock3 size={18}/><span><b>{liquidity?.runwayDays==null?'Post-obligation runway unavailable':`${liquidity.runwayDays} days after planned bills`}</b><small>Gross cash runway: {liquidity?.grossRunwayDays==null?'unavailable':`${liquidity.grossRunwayDays} days`}.</small></span></div>
   </Card>
  </div>
  {result&&<Card className="simulation-result emergency-simulation-result"><div className="simulation-result-heading"><div><span className="eyebrow">PLANNING RESULTS</span><h3>{scenarioLabels[result.scenario?.type||scenario]}</h3><p>No account or investment records were changed.</p></div><span className="sim-badge">Estimate only</span></div>
   <div className="simulation-highlights">
    <div><small>Available to spend</small><b>{money(result.projected?.availableToSpend)}</b></div>
    <div><small>Expected month-end balance</small><b>{money(result.projected?.predictedMonthEndCash)}</b></div>
    <div><small>Estimated runway</small><b>{result.projected?.estimatedRunwayDays==null?'Unavailable':`${result.projected.estimatedRunwayDays} days`}</b></div>
    <div><small>Liquidity warning</small><b>{result.projected?.liquidityWarning==null?'Unavailable':result.projected.liquidityWarning?'Needs attention':'No immediate warning'}</b></div>
   </div>
   <div className="simulation-result-grid">
    <div className="simulation-result-column">
     <section className="simulation-result-section"><h4>Baseline position</h4><div className="simulation-result-values">
     <div><span>Adjusted actual cash</span><b>{money(result.baseline?.actualCash)}</b></div>
     <div><span>Reserved savings</span><b>{money(result.baseline?.reservedSavings)}</b></div>
     <div><span>Essential expenses due soon</span><b>{money(result.baseline?.upcomingEssentialExpenses)}</b></div>
     <div><span>Available before scenario</span><b>{money(result.baseline?.availableToSpend)}</b></div>
     <div><span>Average daily spending</span><b>{money(result.baseline?.averageDailySpend)}</b></div>
     <div><span>Baseline month-end balance</span><b>{money(result.baseline?.predictedMonthEndCash)}</b></div>
     </div></section>
     <section className="simulation-result-section"><h4>Changed assumptions</h4><div className="simulation-result-values">
     <div><span>Scenario amount</span><b>{money(result.scenario?.amount)}</b></div>
     <div><span>Duration</span><b>{result.scenario?.durationMonths} month(s)</b></div>
     {result.scenario?.delayDays!=null&&<div><span>Allowance delay</span><b>{result.scenario.delayDays} days</b></div>}
     </div></section>
    </div>
    <div className="simulation-result-column">
     <section className="simulation-result-section projected-position-section"><h4>Projected position</h4><div className="simulation-result-values">
     <div><span>Cash equivalent after scenario</span><b>{money(result.projected?.actualCashEquivalent)}</b></div>
     {result.scenario?.type==='savings_increase'&&<div><span>Virtual savings goal impact</span><b>{money(result.projected?.goalImpact)}</b></div>}
     </div></section>
     <section className="simulation-result-section recommended-actions-section"><h4>Recommended actions</h4><div className="simulation-result-values">
     <div><span>Protect essential expenses</span><b>{result.emergencyActions?.protectEssentialExpenses?'Recommended':'Not indicated'}</b></div>
     <div><span>Pause suggested contributions</span><b>{result.emergencyActions?.pauseSuggestedInvestmentContributions?'Recommended':'Not indicated'}</b></div>
     <div><span>Essential expenses next 30 days</span><b>{money(result.emergencyActions?.essentialExpensesNext30Days)}</b></div>
     </div>
     {result.emergencyActions?.optionalExpensesToReview?.length>0&&<div className="simulation-recommendations"><b>Optional expenses to review</b><ul>{result.emergencyActions.optionalExpensesToReview.map((expense,index)=><li key={`${expense.name}-${index}`}>{expense.name} · {money(expense.monthlyAmount)}/month — {expense.suggestion}</li>)}</ul></div>}
     {result.recommendations?.length>0&&<div className="simulation-recommendations"><b>Next steps</b><ul>{result.recommendations.map((recommendation,index)=><li key={index}>{recommendation}</li>)}</ul></div>}
     </section>
    </div>
   </div>
  </Card>}
 </div>;
}
function AlertsPage(){const[items,setItems]=useState([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);async function load(){setLoading(true);setError('');try{const value=await api.alerts();setItems(Array.isArray(value)?value:(value?.items||value?.alerts||[]))}catch(e){setError(e.message||'Unable to load alerts.')}finally{setLoading(false)}}useEffect(()=>{load()},[]);async function read(alert){try{await api.readAlert(alert.id||alert._id);await load()}catch(e){setError(e.message||'Unable to mark this alert as read.')}}return <><PageTitle eyebrow="STAY IN THE LOOP" title="Alerts" description="Helpful nudges and unusual spending signals." action={<Button variant="outline" onClick={load} disabled={loading}><Activity size={15}/> Refresh</Button>}/>{error&&<div className="data-note" role="alert"><Info size={15}/>{error}</div>}<Card className="alert-list-card">{loading?<PageSkeleton variant="list" label="Loading alerts"/>:error?null:items.length?items.map((a,i)=><article className={`alert-row ${a.readAt||a.isRead?'alert-read':''}`} key={a.id||a._id||i}><span className={`alert-icon alert-type-${a.type||'general'}`}>{a.type==='savings'?<Target/>:a.type==='risk'?<ShieldAlert/>:<Activity/>}</span><div><h3>{a.title||titleCase(a.type||'Update')}</h3><p>{a.message||a.description}</p><small>{(a.createdAt||a.date||'').slice(0,10)||'Recent'}</small></div>{!(a.readAt||a.isRead)&&<button className="btn btn-quiet btn-sm" onClick={()=>read(a)}>Mark read</button>}</article>):<p className="empty-small">No alerts yet.</p>}</Card></>}
function fixedExpensePayload(items){
 return items.map(item=>({
  ...(item.id?{id:item.id}:{}),name:item.name.trim(),amount:Number(item.amount),
  category:item.category.trim(),dueDay:Number(item.dueDay),
  ...(item.recurrence&&item.recurrence!=='monthly'?{dueMonth:Number(item.dueMonth||1)}:{}),
  isEssential:Boolean(item.isEssential),recurrence:item.recurrence||'monthly',isActive:item.isActive!==false,
 }));
}
function fixedExpenseForm(items=[]){
 return items.map(item=>({...item,amount:String(item.amount),dueDay:String(item.dueDay),dueMonth:String(item.dueMonth||1),recurrence:item.recurrence||'monthly',isActive:item.isActive!==false,isEssential:Boolean(item.isEssential)}));
}
function Onboarding(){
 const[step,setStep]=useState(0),[error,setError]=useState(''),[saving,setSaving]=useState(false);
 const[form,setForm]=useState({monthlyAllowance:'12000',monthlyStipend:'0',monthlyOtherIncome:'0',openingBalance:'',openingBalanceAsOf:currentCalendarDate('Asia/Kolkata'),savingsTarget:'2000',timezone:'Asia/Kolkata',riskTolerance:'moderate',riskAssessment:{incomeRegularity:'variable',monthlyEssentialExpenses:'0',existingSavings:'0',investmentHorizonMonths:'36',lossComfort:'moderate'},fixedExpenses:[]});
 const navigate=useNavigate();
 function update(event){setForm(current=>({...current,[event.target.name]:event.target.value}))}
 async function finish(event){
  event.preventDefault();setError('');setSaving(true);
  try{
   const payload={...form,monthlyAllowance:Number(form.monthlyAllowance),monthlyStipend:Number(form.monthlyStipend),monthlyOtherIncome:Number(form.monthlyOtherIncome),savingsTarget:Number(form.savingsTarget),riskTolerance:form.riskAssessment.lossComfort,riskAssessment:{...form.riskAssessment,monthlyEssentialExpenses:Number(form.riskAssessment.monthlyEssentialExpenses),existingSavings:Number(form.riskAssessment.existingSavings),investmentHorizonMonths:Number(form.riskAssessment.investmentHorizonMonths)},fixedExpenses:fixedExpensePayload(form.fixedExpenses)};
   if(form.openingBalance===''){delete payload.openingBalance;delete payload.openingBalanceAsOf}else payload.openingBalance=Number(form.openingBalance);
   await api.saveProfile(payload);
   navigate('/app');
  }catch(failure){setError(failure.message+' Your profile was not saved.')}
  finally{setSaving(false)}
 }
 return <main className="onboarding-page">
  <div className="onboarding-head"><Logo/><span>Step {step+1} of 2</span></div>
  <div className="onboarding-progress"><i style={{width:step?'100%':'50%'}}/></div>
  <form className="onboarding-card" onSubmit={step===1?finish:event=>{event.preventDefault();setStep(1)}}>
   <span className="eyebrow">LET’S GET TO KNOW YOUR PLAN</span>
   <h1>{step?'A little more about you':'Start with your monthly picture'}</h1>
   <p>{step?'These details help the tools show more relevant estimates.':'Planned income is not counted as actual cash until recorded as a transaction.'}</p>
   {!step?<>
    <label>Monthly allowance (₹)<input name="monthlyAllowance" type="number" min="0" step="0.01" value={form.monthlyAllowance} onChange={update}/></label>
    <div className="form-two"><label>Monthly stipend (₹)<input name="monthlyStipend" type="number" min="0" step="0.01" value={form.monthlyStipend} onChange={update}/></label><label>Other monthly income (₹)<input name="monthlyOtherIncome" type="number" min="0" step="0.01" value={form.monthlyOtherIncome} onChange={update}/></label></div>
    <label>Monthly savings target (₹)<input name="savingsTarget" type="number" min="0" step="0.01" value={form.savingsTarget} onChange={update}/></label>
   </>:<>
    <label>Opening balance (₹) <span className="optional-label">Optional, for cash estimates</span><input name="openingBalance" type="number" min="0" step="0.01" value={form.openingBalance} onChange={update} placeholder="Leave blank if unknown"/></label>
    {form.openingBalance!==''&&<label>Balance as of<input type="date" name="openingBalanceAsOf" value={form.openingBalanceAsOf} onChange={update}/></label>}
    <section className="risk-assessment-fields">
     <h2>Student risk-profile assessment</h2>
     <p>These answers are combined with essential costs, savings runway, and time horizon. Comfort with losses alone does not determine affordability.</p>
     <label>How regular is your income?<select value={form.riskAssessment.incomeRegularity} onChange={event=>setForm(current=>({...current,riskAssessment:{...current.riskAssessment,incomeRegularity:event.target.value}}))}><option value="regular">Regular each month</option><option value="variable">Somewhat variable</option><option value="irregular">Irregular or uncertain</option></select></label>
     <label>Estimated essential expenses per month (₹)<input type="number" min="0" step="0.01" value={form.riskAssessment.monthlyEssentialExpenses} onChange={event=>setForm(current=>({...current,riskAssessment:{...current.riskAssessment,monthlyEssentialExpenses:event.target.value}}))}/></label>
     <label>Existing savings (₹)<input type="number" min="0" step="0.01" value={form.riskAssessment.existingSavings} onChange={event=>setForm(current=>({...current,riskAssessment:{...current.riskAssessment,existingSavings:event.target.value}}))}/></label>
     <label>Investment horizon<select value={form.riskAssessment.investmentHorizonMonths} onChange={event=>setForm(current=>({...current,riskAssessment:{...current.riskAssessment,investmentHorizonMonths:event.target.value}}))}><option value="6">Less than 1 year</option><option value="12">1 year</option><option value="36">3 years</option><option value="60">5 years</option><option value="120">10 years</option></select></label>
     <label>How comfortable are you with potential losses?<select value={form.riskAssessment.lossComfort} onChange={event=>setForm(current=>({...current,riskAssessment:{...current.riskAssessment,lossComfort:event.target.value}}))}><option value="low">Not comfortable</option><option value="moderate">Somewhat comfortable</option><option value="high">Comfortable with volatility</option></select></label>
    </section>
    <label>Timezone<select name="timezone" value={form.timezone} onChange={update}><option value="Asia/Kolkata">India (Asia/Kolkata)</option></select></label>
    <FixedExpensesEditor items={form.fixedExpenses} onChange={fixedExpenses=>setForm(current=>({...current,fixedExpenses}))}/>
   </>}
   {error&&<div className="form-error-box"><Info size={17}/>{error}</div>}
   <div className="onboarding-actions">{step===1&&<Button type="button" variant="outline" onClick={()=>setStep(0)}><ChevronLeft size={16}/> Back</Button>}<Button disabled={saving}>{saving?'Saving…':step?'Finish setup':'Continue'} {!saving&&<ArrowRight size={16}/>}</Button></div>
  </form>
  <p className="onboarding-foot"><LockKeyhole size={14}/> Your information is private and secure.</p>
 </main>;
}
function SettingsPage(){
 const{user,setUser}=useAuth();
 const{darkMode,setDarkMode}=useContext(ThemeContext);
 const updateTimezone=useContext(TimezoneUpdateContext);
 const[message,setMessage]=useState(''),[profileStatus,setProfileStatus]=useState(''),[saving,setSaving]=useState(false),[profileLoading,setProfileLoading]=useState(true),[profileLoaded,setProfileLoaded]=useState(false);
 const[profile,setProfile]=useState({monthlyAllowance:'',monthlyStipend:'',monthlyOtherIncome:'',openingBalance:'',openingBalanceAsOf:'',savingsTarget:'',riskTolerance:'moderate',riskAssessment:{incomeRegularity:'variable',monthlyEssentialExpenses:'',existingSavings:'',investmentHorizonMonths:'36',lossComfort:'moderate'},timezone:'Asia/Kolkata',fixedExpenses:[]});
 useEffect(()=>{api.profile().then(data=>{setProfileLoaded(true);setProfile(current=>({...current,...data,monthlyAllowance:String(data.monthlyAllowance??current.monthlyAllowance),monthlyStipend:String(data.monthlyStipend??current.monthlyStipend),monthlyOtherIncome:String(data.monthlyOtherIncome??current.monthlyOtherIncome),openingBalance:data.openingBalance==null?'':String(data.openingBalance),savingsTarget:String(data.savingsTarget??current.savingsTarget),riskAssessment:data.riskAssessment?{...data.riskAssessment,monthlyEssentialExpenses:String(data.riskAssessment.monthlyEssentialExpenses),existingSavings:String(data.riskAssessment.existingSavings),investmentHorizonMonths:String(data.riskAssessment.investmentHorizonMonths)}:current.riskAssessment,fixedExpenses:fixedExpenseForm(data.fixedExpenses||[])}))}).catch(error=>setProfileStatus(error.message)).finally(()=>setProfileLoading(false))},[]);
 function update(e){setProfile(current=>({...current,[e.target.name]:e.target.value}))}
 async function saveProfile(e){e.preventDefault();setSaving(true);setProfileStatus('');try{const payload={monthlyAllowance:Number(profile.monthlyAllowance),monthlyStipend:Number(profile.monthlyStipend),monthlyOtherIncome:Number(profile.monthlyOtherIncome),savingsTarget:Number(profile.savingsTarget),riskTolerance:profile.riskAssessment.lossComfort,riskAssessment:{incomeRegularity:profile.riskAssessment.incomeRegularity,monthlyEssentialExpenses:Number(profile.riskAssessment.monthlyEssentialExpenses),existingSavings:Number(profile.riskAssessment.existingSavings),investmentHorizonMonths:Number(profile.riskAssessment.investmentHorizonMonths),lossComfort:profile.riskAssessment.lossComfort},timezone:profile.timezone,fixedExpenses:fixedExpensePayload(profile.fixedExpenses)};if(profile.openingBalance!==''&&profile.openingBalance!=null){payload.openingBalance=Number(profile.openingBalance);payload.openingBalanceAsOf=profile.openingBalanceAsOf}const saved=await api.saveProfile(payload);setProfile({...profile,...saved,monthlyAllowance:String(saved.monthlyAllowance),monthlyStipend:String(saved.monthlyStipend),monthlyOtherIncome:String(saved.monthlyOtherIncome),openingBalance:saved.openingBalance==null?'':String(saved.openingBalance),savingsTarget:String(saved.savingsTarget),riskAssessment:{...saved.riskAssessment,monthlyEssentialExpenses:String(saved.riskAssessment.monthlyEssentialExpenses),existingSavings:String(saved.riskAssessment.existingSavings),investmentHorizonMonths:String(saved.riskAssessment.investmentHorizonMonths)},fixedExpenses:fixedExpenseForm(saved.fixedExpenses||[])});updateTimezone(saved.timezone||profile.timezone);setProfileStatus('Student profile saved.')}catch(error){const detail=error.details?.map(item=>`${item.field.replace(/^body\./,'')}: ${item.message}`).join('; ');setProfileStatus(detail?`${error.message}: ${detail}`:error.message)}finally{setSaving(false)}}
 async function reset(){await api.resetDemo();setMessage('Synthetic demo data reset. Reloading the workspace…');window.setTimeout(()=>window.location.reload(),450)}
 async function logout(){if(user?.isDemo)sessionStorage.removeItem('smartfin_demo_user');else try{await api.logout()}catch{}setUser(null);setMessage('You have been logged out.')}
 if(profileLoading)return <><PageTitle eyebrow="YOUR ACCOUNT" title="Settings" description="Manage your student profile, money plan and account session."/><PageSkeleton label="Loading account plan"/></>;
 return <>
  <PageTitle eyebrow="YOUR ACCOUNT" title="Settings" description="Manage your student profile, money plan and account session."/>
  <Card className="settings-card"><div className="settings-avatar">{(user?.name||'ST').split(' ').map(x=>x[0]).slice(0,2).join('').toUpperCase()}</div><div><h3>{user?.name||user?.fullName||'Student account'}</h3><p>{user?.email||'Your profile details appear here.'}</p></div></Card>
  <Card className="profile-settings-card">
   <div><h3>Student money plan</h3><p>These are planning values. Allowance is not counted as actual cash until recorded as income.</p></div>
   <form className="profile-settings-form" onSubmit={saveProfile}>
    <label>Monthly allowance<input name="monthlyAllowance" type="number" min="0" step="0.01" value={profile.monthlyAllowance} onChange={update}/></label>
    <label>Monthly stipend<input name="monthlyStipend" type="number" min="0" step="0.01" value={profile.monthlyStipend} onChange={update}/></label>
    <label>Other monthly income<input name="monthlyOtherIncome" type="number" min="0" step="0.01" value={profile.monthlyOtherIncome} onChange={update}/></label>
    <label>Opening balance<input name="openingBalance" type="number" min="0" step="0.01" value={profile.openingBalance} onChange={event=>setProfile(current=>({...current,openingBalance:event.target.value,openingBalanceAsOf:event.target.value?(current.openingBalanceAsOf||currentCalendarDate(current.timezone)):''}))} placeholder="Optional"/></label>
    {profile.openingBalance!==''&&<label>Balance as of<input name="openingBalanceAsOf" type="date" required value={profile.openingBalanceAsOf||currentCalendarDate(profile.timezone)} onChange={update}/></label>}
    <label>Monthly savings target<input name="savingsTarget" type="number" min="0" step="0.01" value={profile.savingsTarget} onChange={update}/></label>
    <section className="profile-settings-wide risk-assessment-fields">
     <h3>Student risk-profile assessment</h3>
     <p>Calculation uses income regularity, essential-expense burden, savings runway, investment horizon, and loss comfort.</p>
     <label>Income regularity<select value={profile.riskAssessment.incomeRegularity} onChange={event=>setProfile(current=>({...current,riskAssessment:{...current.riskAssessment,incomeRegularity:event.target.value}}))}><option value="regular">Regular each month</option><option value="variable">Somewhat variable</option><option value="irregular">Irregular or uncertain</option></select></label>
     <label>Essential expenses per month (₹)<input type="number" min="0" step="0.01" value={profile.riskAssessment.monthlyEssentialExpenses} onChange={event=>setProfile(current=>({...current,riskAssessment:{...current.riskAssessment,monthlyEssentialExpenses:event.target.value}}))}/></label>
     <label>Existing savings (₹)<input type="number" min="0" step="0.01" value={profile.riskAssessment.existingSavings} onChange={event=>setProfile(current=>({...current,riskAssessment:{...current.riskAssessment,existingSavings:event.target.value}}))}/></label>
     <label>Investment horizon<select value={profile.riskAssessment.investmentHorizonMonths} onChange={event=>setProfile(current=>({...current,riskAssessment:{...current.riskAssessment,investmentHorizonMonths:event.target.value}}))}><option value="6">Less than 1 year</option><option value="12">1 year</option><option value="36">3 years</option><option value="60">5 years</option><option value="120">10 years</option></select></label>
     <label>Comfort with potential losses<select value={profile.riskAssessment.lossComfort} onChange={event=>setProfile(current=>({...current,riskAssessment:{...current.riskAssessment,lossComfort:event.target.value}}))}><option value="low">Not comfortable</option><option value="moderate">Somewhat comfortable</option><option value="high">Comfortable with volatility</option></select></label>
     {profile.riskProfile?.status==='assessed'&&<p role="status">Calculated profile: {titleCase(profile.riskProfile.level)} · {profile.riskProfile.score}/100</p>}
    </section>
    <div className="profile-settings-wide"><FixedExpensesEditor items={profile.fixedExpenses} onChange={fixedExpenses=>setProfile(current=>({...current,fixedExpenses}))}/></div>
    <div className="profile-settings-actions">{profileStatus&&<span role="status">{profileStatus}</span>}<Button disabled={saving||profileLoading||!profileLoaded}>{saving?'Saving…':'Save money plan'}</Button></div>
   </form>
  </Card>
  {user?.isDemo&&<Card className="settings-card"><span className="feature-icon"><Activity/></span><div><h3>Synthetic demo workspace</h3><p>Your changes are stored locally in this browser. They do not reach the Smart FinTech API or affect real accounts.</p></div><Button variant="outline" onClick={reset}>Reset demo data</Button></Card>}
  <Card className="settings-card"><span className="feature-icon"><LockKeyhole/></span><div><h3>Account session</h3><p>{user?.isDemo?'This is a local demo session.':'Sign out to end the current session.'}</p></div><Button variant="outline" onClick={logout}><LogOut size={16}/> Log out</Button></Card>
  {message&&<AlertBox>{message}</AlertBox>}
 </>;
}
function AppRoutes(){const {user}=useAuth();return <TimezoneProvider><AppShell><Routes><Route index element={<DashboardScreen name={user?.name||user?.fullName||'Student'}/>}/><Route path="transactions" element={<ExpensesScreen/>}/><Route path="expenses" element={<ExpensesScreen/>}/><Route path="budgets" element={<BudgetScreen/>}/><Route path="budget" element={<BudgetScreen/>}/><Route path="cash-flow" element={<CashFlowScreen/>}/><Route path="savings" element={<SavingsScreen/>}/><Route path="tools" element={<StudentToolsScreen/>}/><Route path="investments" element={<InvestmentsPage/>}/><Route path="health" element={<HealthPage/>}/><Route path="emergency" element={<EmergencyPage/>}/><Route path="alerts" element={<AlertsPage/>}/><Route path="settings" element={<SettingsPage/>}/><Route path="*" element={<Navigate to="/app" replace/>}/></Routes></AppShell></TimezoneProvider>}
function AuthProvider({children}){const[user,setUser]=useState(()=>{try{return JSON.parse(sessionStorage.getItem('smartfin_demo_user'))}catch{return null}}),[checked,setChecked]=useState(false);useEffect(()=>{if(user?.isDemo){setChecked(true);return;}api.me().then(v=>setUser(current=>current?.isDemo?current:(v?.user||v||null))).catch(()=>{}).finally(()=>setChecked(true))},[]);return <AuthContext.Provider value={{user,setUser,checked}}>{children}</AuthContext.Provider>}
function LandingRoute(){const{user,checked}=useAuth();return checked&&user?<Navigate to="/app" replace/>:<Landing/>}
export default function App(){const[darkMode,setDarkMode]=useState(()=>{try{return localStorage.getItem('smartfin_theme')==='dark'}catch{return false}});useEffect(()=>{try{localStorage.setItem('smartfin_theme',darkMode?'dark':'light')}catch{}},[darkMode]);useEffect(()=>{const sync=event=>{if(event.key==='smartfin_theme')setDarkMode(event.newValue==='dark')};window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync)},[]);return <ThemeContext.Provider value={{darkMode,setDarkMode}}><div className={`site-theme ${darkMode?'theme-dark':''}`}><AuthProvider><Routes><Route path="/" element={<LandingRoute/>}/><Route path="/features" element={<Features/>}/><Route path="/about" element={<About/>}/><Route path="/how-it-works" element={<HowItWorks/>}/><Route path="/contact" element={<Contact/>}/><Route path="/login" element={<AuthPage mode="login"/>}/><Route path="/register" element={<AuthPage mode="register"/>}/><Route path="/onboarding" element={<Onboarding/>}/><Route path="/app/*" element={<AppRoutes/>}/><Route path="*" element={<Navigate to="/" replace/>}/></Routes></AuthProvider></div></ThemeContext.Provider>}



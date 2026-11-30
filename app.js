/* eKeyLoops: live real estate transaction workspaces.
   Runs on Supabase when config.js has keys; otherwise runs as a
   preview that syncs live between tabs of the same browser. */
(function(){
'use strict';
const CFG=window.EKEY_CONFIG||{};
const LIVE_MODE=!!(CFG.supabaseUrl&&CFG.supabaseAnonKey);

/* ================= utilities ================= */
const DAY=864e5;
const base=()=>{const b=new Date();b.setHours(0,0,0,0);return b};
const pad=n=>String(n).padStart(2,'0');
const isoOf=t=>{const x=new Date(t);return x.getFullYear()+'-'+pad(x.getMonth()+1)+'-'+pad(x.getDate())};
const iso=n=>isoOf(base().getTime()+n*DAY);
const at=(n,h=10,m=0)=>base().getTime()+n*DAY+h*36e5+m*6e4;
const todayIso=()=>iso(0);
const rid=p=>p+'_'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>(n||n===0)&&n!==''&&!isNaN(n)?'$'+Number(n).toLocaleString('en-US'):'';
const moneyShort=n=>{n=Number(n)||0;if(n>=1e6)return '$'+(n/1e6).toFixed(n>=1e7?0:1)+'M';if(n>=1e3)return '$'+Math.round(n/1e3)+'K';return '$'+n};
const fmtDay=s=>{if(!s)return '';const d=new Date(s+'T00:00:00');if(isNaN(d))return s;return d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:d.getFullYear()!==new Date().getFullYear()?'numeric':undefined})};
const ts=v=>typeof v==='number'?v:new Date(v).getTime();
const fmtWhen=v=>{const t=ts(v);const diff=Date.now()-t;if(diff<45e3)return 'just now';if(diff<36e5)return Math.max(1,Math.floor(diff/6e4))+'m ago';const d=new Date(t);const sameDay=isoOf(t)===todayIso();if(sameDay)return Math.floor(diff/36e5)+'h ago';return d.toLocaleDateString(undefined,{month:'short',day:'numeric'})+', '+d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})};
const fmtFull=v=>new Date(ts(v)).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
const initials=n=>String(n||'?').replace(/@.*/,'').split(/[\s&._-]+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase()||'?';
const AVA=['#F47B20','#AE9A8D','#6B6B6B','#D98B4F','#8C7466','#B5651D','#8F8F8F'];
const avaColor=n=>{let h=0;for(const c of String(n))h=(h*31+c.charCodeAt(0))>>>0;return AVA[h%AVA.length]};
const daysUntil=s=>Math.round((new Date(s+'T00:00:00')-base())/DAY);
const clone=o=>o==null?o:JSON.parse(JSON.stringify(o));
const lc=s=>String(s||'').toLowerCase();

/* deep diff -> [{path, from, to}] for the activity log */
function diff(a,b,path,out){
  out=out||[];path=path||'';
  if(out.length>40)return out;
  if(JSON.stringify(a)===JSON.stringify(b))return out;
  const isObj=x=>x&&typeof x==='object';
  if(Array.isArray(a)&&Array.isArray(b)&&(a.concat(b)).every(x=>isObj(x)&&x.id)){
    const am=new Map(a.map(x=>[x.id,x])),bm=new Map(b.map(x=>[x.id,x]));
    b.forEach(x=>{const label=x.name||x.title||x.role||x.id;if(!am.has(x.id))out.push({path:path,from:null,to:'added '+label});else diff(am.get(x.id),x,path+' › '+label,out)});
    a.forEach(x=>{if(!bm.has(x.id))out.push({path:path,from:'removed '+(x.name||x.title||x.role||x.id),to:null})});
    const ka=a.filter(x=>bm.has(x.id)).map(x=>x.id),kb=b.filter(x=>am.has(x.id)).map(x=>x.id);
    if(ka.join('|')!==kb.join('|')){const nm=id=>{const x=bm.get(id);return x.name||x.title||x.role||x.pid||id};out.push({path:(path?path+' › ':'')+'order',from:ka.map(nm).join(', '),to:kb.map(nm).join(', ')})}
    return out;
  }
  if(isObj(a)&&isObj(b)&&!Array.isArray(a)&&!Array.isArray(b)){
    new Set(Object.keys(a).concat(Object.keys(b))).forEach(k=>{if(k.startsWith('_'))return;diff(a[k],b[k],path?path+' › '+k:k,out)});
    return out;
  }
  const show=v=>v==null||v===''?null:(isObj(v)?(Array.isArray(v)?v.map(x=>isObj(x)?(x.name||x.title||x.pid||x.id||'item'):x).join(', '):'(details)'):String(v));
  out.push({path,from:show(a),to:show(b)});
  return out;
}

/* ================= reference lists ================= */
const ROLES=['Listing Agent','Buying Agent','Seller','Buyer','Listing Broker','Buying Broker','Escrow/Title','Loan Officer','Inspector','Appraiser','Home Warranty','Attorney','Transaction Coordinator','Admin','Tenant','Landlord','Other'];
const SIGNER_ROLES=['Seller','Buyer','Tenant','Landlord'];
const STATUSES={
  Listing:['Pre-Listing','Active Listing','Under Contract','Sold','Archived'],
  Purchase:['Pre-Offer','Offer Submitted','Under Contract','Sold','Archived'],
  Lease:['Pre-Lease','Application','Lease Signed','Leased','Archived'],
  Other:['Open','In Progress','Under Contract','Closed','Archived']
};
const stageIdx=l=>(STATUSES[l.type]||STATUSES.Other).indexOf(l.status);
const statusClass=l=>['s-pre','s-active','s-contract','s-closed','s-archived'][Math.max(0,stageIdx(l))];
const PERMS=['View Only','Can Sign','Can Fill & Sign','Can Edit in Private'];
const PROVIDER_CATS=[{k:'Utilities',icon:'bolt'},{k:'Home Improvement',icon:'tools'},{k:'Mortgage',icon:'bank'},{k:'Home Security',icon:'shield'},{k:'Home Inspection',icon:'search'},{k:'Moving & Storage',icon:'truck'},{k:'Home Warranty',icon:'badge'},{k:'Attorney',icon:'scale'}];
const STATES=['','AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'];
const DEFAULT_MEMBERS=[
  {email:'estephenson57@gmail.com',display_name:'E. Stephenson',role:'admin',can_review:true},
  {email:'assistant@ekeyrealestate.com',display_name:'Assistant',role:'admin',can_review:true},
  {email:'documents@ekeyrealestate.com',display_name:'Documents',role:'admin',can_review:true},
  {email:'mae@ekeyrealestate.com',display_name:'Mae',role:'admin',can_review:true},
  {email:'marketing@ekeyrealestate.com',display_name:'Marketing',role:'member',can_review:false},
  {email:'compliance@ekeyrealestate.com',display_name:'Compliance',role:'member',can_review:true},
  {email:'info@ekeyrealestate.com',display_name:'Info',role:'member',can_review:false}
];

/* ================= icons ================= */
const P={
  loops:'<path d="M7.5 8.5a3.5 3.5 0 1 0 0 7c2.5 0 3.5-2 4.5-3.5s2-3.5 4.5-3.5a3.5 3.5 0 1 1 0 7c-2.5 0-3.5-2-4.5-3.5S10 8.5 7.5 8.5z"/>',
  tasks:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.5 2.5 5-5"/>',
  people:'<circle cx="9" cy="9" r="3.2"/><path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6"/><circle cx="16.5" cy="8" r="2.6"/><path d="M15.5 13.6c2.6-.2 4.5 1.2 5 4"/>',
  templates:'<rect x="7" y="3" width="13" height="16" rx="2"/><path d="M4 7v12a2 2 0 0 0 2 2h10"/><path d="M10.5 8h6M10.5 11.5h6M10.5 15h3.5"/>',
  reports:'<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  activity:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  bell:'<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  search:'<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  folder:'<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  download:'<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  print:'<path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/>',
  doc:'<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/>',
  send:'<path d="m4 12 16-8-6 16-2.5-6.5z"/>',
  check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  review:'<path d="M9 4h6v3H9z"/><path d="M8 5.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6.5a1 1 0 0 0-1-1h-2"/><path d="m9 14 2 2 4-4"/>',
  pen:'<path d="m15.5 4.5 4 4L9 19l-5 1 1-5z"/>',
  camera:'<path d="M4 8a1 1 0 0 1 1-1h3l1.5-2h5L16 7h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><circle cx="12" cy="13" r="3.5"/>',
  upload:'<path d="M12 16V4.5"/><path d="m7.5 9 4.5-4.5L16.5 9"/><path d="M4.5 15v4a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4"/>',
  trash:'<path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  eye:'<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  undo:'<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  list:'<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2"/>',
  tag:'<path d="M3.5 12V4.5H11l9.5 9.5-7.5 7.5z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
  bolt:'<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/>',
  tools:'<path d="m14.5 6.5 3-3 3 3-3 3"/><path d="M17.5 6.5 6 18l-2.5.5L4 16 15.5 4.5"/><path d="m4 4 5 5M15 15l5 5"/>',
  bank:'<path d="M3.5 9.5 12 4l8.5 5.5z"/><path d="M5.5 10v7M10 10v7M14 10v7M18.5 10v7M3.5 20h17"/>',
  shield:'<path d="M12 3.5 19 6v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="m9 12 2 2 4-4"/>',
  truck:'<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  badge:'<circle cx="12" cy="9.5" r="5.5"/><path d="m9 14.5-1.5 6.5L12 19l4.5 2-1.5-6.5"/>',
  scale:'<path d="M12 4v16M7 20h10M5 7h14"/><path d="m5 7-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/>',
  user:'<circle cx="12" cy="8.5" r="3.8"/><path d="M5 20c.8-3.8 3.6-5.6 7-5.6s6.2 1.8 7 5.6"/>',
  team:'<circle cx="12" cy="8" r="3.2"/><path d="M6 19c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><circle cx="5" cy="10" r="2.2"/><circle cx="19" cy="10" r="2.2"/>',
  workflow:'<rect x="3" y="4" width="6" height="5" rx="1.5"/><rect x="15" y="4" width="6" height="5" rx="1.5"/><rect x="9" y="15" width="6" height="5" rx="1.5"/><path d="M6 9v2.5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V9M12 12.5V15"/>',
  clause:'<path d="M5 5h14M5 9.5h14M5 14h9"/><path d="m14 19 2 2 4-4"/>',
  reset:'<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
  filter:'<path d="M4 5h16l-6 7.5V19l-4 1.5v-8z"/>',
  info:'<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8v.2"/>',
  arrow:'<path d="M15 5 8 12l7 7"/>',
  logout:'<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16l-4-4 4-4M6 12h10"/>',
  lock:'<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  link:'<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  flag:'<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  grip:'<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" stroke-width="3.2"/>',
  move:'<path d="M12 3v18M3 12h18"/><path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  field:'<rect x="3.5" y="7" width="17" height="10" rx="2"/><path d="M7 12h6"/>'
};
const I=(n,c)=>'<svg class="i'+(c?' '+c:'')+'" viewBox="0 0 24 24" aria-hidden="true">'+(P[n]||'')+'</svg>';
const INFINITY='<svg class="inf" viewBox="0 0 200 90" aria-hidden="true"><defs><linearGradient id="infg" x1="0" x2="1"><stop offset="0" stop-color="#F9B47F"/><stop offset=".55" stop-color="#F47B20"/><stop offset="1" stop-color="#A9A9A9"/></linearGradient></defs><path class="inf-track" d="M100 45C80 15 30 10 30 45s50 30 70 0 70-35 70 0-50 30-70 0z"/><path class="inf-run" d="M100 45C80 15 30 10 30 45s50 30 70 0 70-35 70 0-50 30-70 0z"/></svg>';

/* property illustrations, used until someone uploads a photo */
const SCENES=[
  {sky:['#FDE6D3','#F9B47F'],wall:'#FFFBF6',roof:'#6B6B6B',door:'#F47B20',ground:'#C9B8AA',kind:'two'},
  {sky:['#EFE7E1','#C9C9C9'],wall:'#AE9A8D',roof:'#4F4A47',door:'#F9B47F',ground:'#B7A698',kind:'ranch'},
  {sky:['#FFE9D6','#F47B20'],wall:'#F6EEE7',roof:'#8E7B6E',door:'#5E5E5E',ground:'#D8C3B1',kind:'condo'},
  {sky:['#F4ECE6','#AE9A8D'],wall:'#FFF8F1',roof:'#F47B20',door:'#6B6B6B',ground:'#BFAE9F',kind:'cottage'}
];
function scene(i){
  const s=SCENES[(i||0)%SCENES.length];const g='g'+Math.random().toString(36).slice(2,8);let h='';
  if(s.kind==='two')h='<rect x="110" y="70" width="180" height="120" fill="'+s.wall+'"/><path d="M96 76 200 22l104 54z" fill="'+s.roof+'"/><rect x="186" y="132" width="30" height="58" rx="3" fill="'+s.door+'"/><rect x="128" y="92" width="36" height="28" fill="#CFE0EA" opacity=".85"/><rect x="236" y="92" width="36" height="28" fill="#CFE0EA" opacity=".85"/><rect x="128" y="140" width="36" height="28" fill="#CFE0EA" opacity=".85"/><rect x="236" y="140" width="36" height="28" fill="#CFE0EA" opacity=".85"/><rect x="250" y="36" width="14" height="28" fill="'+s.roof+'"/>';
  if(s.kind==='ranch')h='<rect x="70" y="112" width="260" height="78" fill="'+s.wall+'"/><path d="M58 116 140 76h120l82 40z" fill="'+s.roof+'"/><rect x="180" y="138" width="30" height="52" rx="2" fill="'+s.door+'"/><rect x="92" y="132" width="60" height="30" fill="#E8EEF0" opacity=".9"/><rect x="236" y="132" width="70" height="58" fill="#E3D9D0"/><path d="M236 145h70M236 158h70M236 171h70" stroke="#CDBFB3" stroke-width="2"/>';
  if(s.kind==='condo')h='<rect x="120" y="40" width="160" height="150" fill="'+s.wall+'"/><rect x="120" y="34" width="160" height="10" fill="'+s.roof+'"/>'+[60,92,124].map(y=>[136,182,228].map(x=>'<rect x="'+x+'" y="'+y+'" width="34" height="22" fill="#D6E3EA" opacity=".9"/>').join('')).join('')+'<rect x="186" y="152" width="28" height="38" fill="'+s.door+'"/><rect x="280" y="96" width="60" height="94" fill="'+s.roof+'" opacity=".55"/>';
  if(s.kind==='cottage')h='<rect x="130" y="100" width="140" height="90" fill="'+s.wall+'"/><path d="M116 106 200 46l84 60z" fill="'+s.roof+'"/><rect x="188" y="140" width="26" height="50" rx="12" fill="'+s.door+'"/><circle cx="200" cy="82" r="11" fill="#D6E3EA"/><rect x="146" y="124" width="30" height="26" fill="#D6E3EA"/><rect x="226" y="124" width="30" height="26" fill="#D6E3EA"/>';
  return '<svg viewBox="0 0 400 225" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Property illustration"><defs><linearGradient id="'+g+'" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+s.sky[0]+'"/><stop offset="1" stop-color="'+s.sky[1]+'"/></linearGradient></defs><rect width="400" height="225" fill="url(#'+g+')"/><circle cx="330" cy="54" r="20" fill="#FFF6EC" opacity=".8"/><ellipse cx="60" cy="190" rx="44" ry="48" fill="#9C9C9C" opacity=".5"/><ellipse cx="350" cy="192" rx="38" ry="44" fill="#8E7B6E" opacity=".45"/>'+h+'<rect y="188" width="400" height="37" fill="'+s.ground+'"/><path d="M186 190h28l14 35h-56z" fill="#EADFD5" opacity=".8"/></svg>';
}

/* ================= state ================= */
const R=new Map();           // id -> {id,kind,data,version,updated_by,updated_at,created_by,created_at}
let ACT=[];                  // activity, newest first
let MEMBERS=[];
let SIGNREQ=new Map();       // e-sign requests by token              // team list
let ONLINE={};               // email -> last seen
let ME=null;                 // {email, display_name, role, can_review}
let D=null;                  // driver
const signedUrlCache={};
const ui={screen:'loading',pop:null,modal:null,tab:'documents',lf:'all',lq:'',ls:'created',lview:'grid',ldir:'desc',lfx:{arch:'hide',types:[],stages:[]},ldrawer:false,tv:'assigned',pv:'providers',pq:'',tpl:'loops',actFilter:'all',actWho:'all',draft:null,authErr:'',authBusy:false,authMode:'login',recovery:false,live:'connecting'};

const kind=k=>[...R.values()].filter(r=>r.kind===k);
const loops=()=>kind('loop');
/* ===== profiles: switch between your own loops, the whole team, and agents you work for ===== */
const TEAM_NAME='eKey Real Estate Team';
function profileList(){
  const out=[{id:'me:'+ME.email,name:ME.display_name,sub:'My profile',grp:'mine'}];
  if(isAdmin())out.push({id:'team',name:TEAM_NAME,sub:'Team · every loop',grp:'admin'});
  kind('profile').slice().sort((a,b)=>a.data.name.localeCompare(b.data.name)).forEach(r=>{const d=r.data;if(isAdmin()||(d.access||[]).map(lc).includes(ME.email))out.push({id:r.id,name:d.name,sub:d.title||'Agent',grp:'acting'})});
  if(isAdmin())MEMBERS.filter(m=>lc(m.email)!==ME.email).slice().sort((a,b)=>a.display_name.localeCompare(b.display_name)).forEach(m=>out.push({id:'me:'+lc(m.email),name:m.display_name,sub:'Team member',grp:'members'}));
  return out}
function curProfile(){const list=profileList();let id=ui.profile;if(!id){try{id=localStorage.getItem('ekey-profile-'+ME.email)}catch(e){}}
  const p=list.find(x=>x.id===id)||(isAdmin()?list.find(x=>x.id==='team'):list[0]);ui.profile=p.id;return p}
const loopProfile=r=>r.data.profile||('me:'+lc(r.data.agent||r.created_by||''));
const inProfile=(r,p)=>{p=p||curProfile();return p.id==='team'||loopProfile(r)===p.id};
const myLoops=()=>{const p=curProfile();return loops().filter(r=>inProfile(r,p))};
function profileName(id){if(id==='team')return TEAM_NAME;if(String(id).startsWith('me:'))return memberName(id.slice(3));const r=getR(id);return r?r.data.name:'Removed profile'}
const getR=id=>R.get(id);
const member=email=>MEMBERS.find(m=>lc(m.email)===lc(email));
const memberName=email=>{const m=member(email);if(m)return m.display_name;if(!email)return 'Someone';if(String(email).startsWith('client: '))return String(email).slice(8);const c=kind('contact').find(r=>r.data.email&&lc(r.data.email)===lc(email));return c?c.data.name:email};
const isAdmin=()=>ME&&ME.role==='admin';
const canReview=()=>ME&&(ME.role==='admin'||ME.can_review);
function person(pid){
  if(!pid)return{name:'Unknown',email:''};
  if(pid.startsWith('m:')){const m=member(pid.slice(2));return{id:pid,name:m?m.display_name:pid.slice(2),email:pid.slice(2),role:m&&m.role==='admin'?'Admin':'Team',company:'eKey Real Estate',team:true}}
  const r=getR(pid);return r?Object.assign({id:pid},r.data):{id:pid,name:'Removed contact',email:''};
}
const allDocs=l=>l.folders.flatMap(f=>f.docs.map(doc=>({doc,folder:f})));

/* ================= drivers ================= */
const IDB=(()=>{let dbp=null;const open=()=>dbp||(dbp=new Promise((res,rej)=>{try{const r=indexedDB.open('ekeyloops-files',1);r.onupgradeneeded=()=>r.result.createObjectStore('f');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}}));
  return{put:async(k,v)=>{const db=await open();return new Promise((res,rej)=>{const t=db.transaction('f','readwrite');t.objectStore('f').put(v,k);t.oncomplete=()=>res();t.onerror=()=>rej(t.error)})},
    get:async k=>{const db=await open();return new Promise((res,rej)=>{const q=db.transaction('f').objectStore('f').get(k);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}}})();
function demoDriver(){
  const KEY='ekeyloops-preview-v2',SKEY='ekeyloops-preview-user';
  let bc=null;try{bc=new BroadcastChannel('ekeyloops-preview')}catch(e){}
  const listeners=[];
  const read=()=>{try{const o=JSON.parse(localStorage.getItem(KEY)||'null');if(o&&o.records)return o}catch(e){}return null};
  const mem={db:read()};
  const write=()=>{try{localStorage.setItem(KEY,JSON.stringify(mem.db))}catch(e){}};
  const fresh=()=>{const d=read();if(d)mem.db=d;return mem.db};
  const emit=msg=>{listeners.forEach(f=>f(msg));try{bc&&bc.postMessage(msg)}catch(e){}};
  if(bc)bc.onmessage=e=>{fresh();listeners.forEach(f=>f(e.data))};
  window.addEventListener('storage',e=>{if(e.key===KEY)fresh()});
  function ensure(){if(!mem.db){mem.db=demoSeed();write()}return mem.db}
  let presenceTimer=null;
  return {
    mode:'preview',
    async session(){try{const e=sessionStorage.getItem(SKEY);return e?{email:e}:null}catch(e){return null}},
    async signIn(email){const m=DEFAULT_MEMBERS.concat(ensure().members).find(x=>lc(x.email)===lc(email));if(!m)throw new Error('That email is not on the eKeyLoops team list.');try{sessionStorage.setItem(SKEY,lc(email))}catch(e){}return{email:lc(email)}},
    async signOut(){try{sessionStorage.removeItem(SKEY)}catch(e){};if(presenceTimer)clearInterval(presenceTimer)},
    async resetPassword(){},
    async updatePassword(){},
    async loadAll(){const db=fresh()||ensure();return{records:clone(db.records),activity:clone(db.activity).slice(0,1500),members:clone(db.members)}},
    async insert(rec){const db=fresh();const now=new Date().toISOString();const r=Object.assign({version:1,created_by:ME.email,created_at:now,updated_by:ME.email,updated_at:now},clone(rec));db.records.push(r);write();emit({t:'rec',op:'upsert',rec:r});return{ok:true,rec:r}},
    async update(id,data,version){const db=fresh();const r=db.records.find(x=>x.id===id);if(!r)return{ok:false,error:'This item was deleted by someone else.'};if(r.version!==version)return{ok:false,conflict:true};r.data=clone(data);r.version++;r.updated_by=ME.email;r.updated_at=new Date().toISOString();write();emit({t:'rec',op:'upsert',rec:r});return{ok:true,rec:clone(r)}},
    async fetch(id){const db=fresh();return clone(db.records.find(x=>x.id===id))},
    async remove(id){const db=fresh();db.records=db.records.filter(x=>x.id!==id);write();emit({t:'rec',op:'delete',id});return{ok:true}},
    async log(a){const db=fresh();const row=Object.assign({id:Date.now()+Math.random(),at:new Date().toISOString(),actor:ME.email},a);db.activity.unshift(row);db.activity=db.activity.slice(0,3000);write();emit({t:'act',row});return row},
    async saveMember(m){const db=fresh();const i=db.members.findIndex(x=>lc(x.email)===lc(m.email));if(i>-1)db.members[i]=Object.assign(db.members[i],m);else db.members.push(m);write();emit({t:'members',members:db.members});return{ok:true}},
    async removeMember(email){const db=fresh();db.members=db.members.filter(x=>lc(x.email)!==lc(email));write();emit({t:'members',members:db.members});return{ok:true}},
    async upload(path,file){try{await IDB.put(path,file)}catch(e){}signedUrlCache[path]=URL.createObjectURL(file);return{ok:true,path}},
    async fileUrl(path){if(signedUrlCache[path])return signedUrlCache[path];try{const b=await IDB.get(path);if(b){const u=URL.createObjectURL(b);signedUrlCache[path]=u;return u}}catch(e){}return null},
    subscribe(cb){listeners.push(cb);cb({t:'status',status:'live'})},
    startPresence(){const tick=()=>emit({t:'presence',email:ME.email,at:Date.now()});tick();presenceTimer=setInterval(tick,5000);window.addEventListener('beforeunload',()=>emit({t:'presence',email:ME.email,at:0}))},
    resetAll(){mem.db=demoSeed();write();emit({t:'reload'})},
    async loadSign(){const db=fresh();return clone(db.sign||[])},
    async addSign(rows){const db=fresh();db.sign=(db.sign||[]).concat(rows.map(r=>Object.assign({created_by:ME.email,created_at:new Date().toISOString(),expires_at:new Date(Date.now()+30*864e5).toISOString()},r)));write();rows.forEach(r=>emit({t:'sreq',row:db.sign.find(x=>x.token===r.token)}));return{ok:true}},
    async setSign(token,patch){const db=fresh();const r=(db.sign||[]).find(x=>x.token===token);if(r){Object.assign(r,patch);write();emit({t:'sreq',row:r})}return{ok:true}},
    async signEvents(){return[]},async signEvent(){}
  };
}

function supaDriver(){
  const sb=window.supabase.createClient(CFG.supabaseUrl,CFG.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true},realtime:{params:{eventsPerSecond:20}}});
  const listeners=[];let chan=null,pres=null;
  const emit=m=>listeners.forEach(f=>f(m));
  sb.auth.onAuthStateChange((ev,session)=>{if(ev==='PASSWORD_RECOVERY'){ui.recovery=true;ui.screen='setpw';render()}if(ev==='SIGNED_OUT'&&ME){ME=null;ui.screen='login';render()}});
  async function all(table,order){let out=[],from=0;for(;;){let q=sb.from(table).select('*').range(from,from+999);if(order)q=q.order(order,{ascending:false});const {data,error}=await q;if(error)throw error;out=out.concat(data);if(data.length<1000||table==='activity')break;from+=1000}return out}
  return {
    mode:'live',
    async session(){const {data}=await sb.auth.getSession();if(!data.session)return null;const u=data.session.user;this.mustChange=!!(u.user_metadata&&u.user_metadata.must_change_password);return{email:lc(u.email)}},
    async signIn(email,password){const {data,error}=await sb.auth.signInWithPassword({email,password});if(error)throw new Error(error.message==='Invalid login credentials'?'Wrong email or password.':error.message);this.mustChange=!!(data.user.user_metadata&&data.user.user_metadata.must_change_password);return{email:lc(data.user.email)}},
    async signOut(){try{pres&&await pres.untrack()}catch(e){}await sb.auth.signOut()},
    async resetPassword(email){const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});if(error)throw error},
    async updatePassword(pw){const {error}=await sb.auth.updateUser({password:pw,data:{must_change_password:false}});if(error)throw error;this.mustChange=false},
    async loadAll(){const [records,activity,members]=await Promise.all([all('records'),sb.from('activity').select('*').order('at',{ascending:false}).limit(1500).then(r=>{if(r.error)throw r.error;return r.data}),all('members')]);return{records,activity,members}},
    async insert(rec){const {data,error}=await sb.from('records').insert({id:rec.id,kind:rec.kind,data:rec.data}).select();if(error)return{ok:false,error:error.message};return{ok:true,rec:data[0]}},
    async update(id,dat,version){const {data,error}=await sb.from('records').update({data:dat}).eq('id',id).eq('version',version).select();if(error)return{ok:false,error:error.message};if(!data.length){const f=await this.fetch(id);return f?{ok:false,conflict:true}:{ok:false,error:'This item was deleted by someone else.'}}return{ok:true,rec:data[0]}},
    async fetch(id){const {data}=await sb.from('records').select('*').eq('id',id).maybeSingle();return data},
    async loadSign(){const {data,error}=await sb.from('sign_requests').select('*');return error?[]:data},
    async addSign(rows){const {error}=await sb.from('sign_requests').insert(rows);return error?{ok:false,error:error.message}:{ok:true}},
    async setSign(token,patch){const {error}=await sb.from('sign_requests').update(patch).eq('token',token);return error?{ok:false,error:error.message}:{ok:true}},
    async signEvents(tokens){if(!tokens.length)return[];const {data}=await sb.from('sign_events').select('*').in('token',tokens).order('at',{ascending:true});return data||[]},
    async signEvent(token,loop_id,event){await sb.from('sign_events').insert({token,loop_id,event,actor:ME.email})},
    async remove(id){const {error}=await sb.from('records').delete().eq('id',id);return error?{ok:false,error:error.message}:{ok:true}},
    async log(a){const {data,error}=await sb.from('activity').insert(a).select();if(error){console.warn(error);return null}return data[0]},
    async saveMember(m){const {error}=await sb.from('members').upsert(m);return error?{ok:false,error:error.message}:{ok:true}},
    async removeMember(email){const {error}=await sb.from('members').delete().eq('email',email);return error?{ok:false,error:error.message}:{ok:true}},
    async upload(path,file){const {error}=await sb.storage.from('documents').upload(path,file,{upsert:true,contentType:file.type||undefined});return error?{ok:false,error:error.message}:{ok:true,path}},
    async fileUrl(path){const {data,error}=await sb.storage.from('documents').createSignedUrl(path,3600);return error?null:data.signedUrl},
    subscribe(cb){listeners.push(cb);
      chan=sb.channel('ekey-db')
        .on('postgres_changes',{event:'*',schema:'public',table:'records'},p=>{if(p.eventType==='DELETE')emit({t:'rec',op:'delete',id:p.old.id});else emit({t:'rec',op:'upsert',rec:p.new})})
        .on('postgres_changes',{event:'INSERT',schema:'public',table:'activity'},p=>emit({t:'act',row:p.new}))
        .on('postgres_changes',{event:'*',schema:'public',table:'sign_requests'},p=>emit({t:'sreq',row:p.new&&p.new.token?p.new:null}))
        .on('postgres_changes',{event:'*',schema:'public',table:'members'},async()=>{const m=await all('members');emit({t:'members',members:m})})
        .subscribe(s=>emit({t:'status',status:s==='SUBSCRIBED'?'live':(s==='CHANNEL_ERROR'||s==='TIMED_OUT'||s==='CLOSED'?'offline':'connecting')}));
    },
    startPresence(){pres=sb.channel('ekey-presence',{config:{presence:{key:ME.email}}});
      pres.on('presence',{event:'sync'},()=>{const st=pres.presenceState();const o={};Object.keys(st).forEach(k=>o[k]=Date.now());emit({t:'presenceSync',online:o})});
      pres.subscribe(async s=>{if(s==='SUBSCRIBED')await pres.track({email:ME.email,at:Date.now()})});}
  };
}

/* ================= data mutations ================= */
let renderQueued=false;
function renderSoon(){if(renderQueued)return;renderQueued=true;requestAnimationFrame(()=>{renderQueued=false;guardedRender()})}
function guardedRender(){if(DRAG.on||FIELD_DRAG){ui.dragDirty=true;return}const a=document.activeElement;if(a&&a.closest&&a.closest('[data-guard]')&&a.matches('input,textarea,select')){ui.dirty=true;showStale();return}render()}
function showStale(){const el=document.getElementById('stale');if(el)el.hidden=false}
document.addEventListener('focusout',e=>{if(ui.dirty&&e.target.closest&&e.target.closest('[data-guard]')){setTimeout(()=>{const a=document.activeElement;if(!(a&&a.closest&&a.closest('[data-guard]'))){ui.dirty=false;render()}},120)}});

async function logAct(action,summary,target,changes){
  const row={action,summary,target_kind:target?target.kind:null,target_id:target?target.id:null,changes:changes&&changes.length?changes.slice(0,40):null};
  const saved=await D.log(row);
  if(saved&&!ACT.find(a=>String(a.id)===String(saved.id)))ACT.unshift(saved);
  renderSoon();
}
async function create(k,data,summary,action){
  const rec={id:rid(k),kind:k,data};
  R.set(rec.id,Object.assign({version:1,created_by:ME.email,created_at:new Date().toISOString(),updated_by:ME.email,updated_at:new Date().toISOString()},rec));renderSoon();
  const res=await D.insert(rec);
  if(!res.ok){R.delete(rec.id);renderSoon();toast(friendlyErr(res.error));return null}
  R.set(rec.id,res.rec);
  if(summary!==false)await logAct(action||'created',summary||('created '+label(k)+' "'+(data.name||data.title||'')+'"'),{kind:k,id:rec.id},null);
  return rec.id;
}
async function mutate(id,fn,meta){
  for(let attempt=0;attempt<4;attempt++){
    const rec=R.get(id);if(!rec){toast('This item no longer exists.');return false}
    const before=rec.data;const after=clone(before);
    const ret=fn(after,before);if(ret===false)return false;
    const changes=diff(before,after);if(!changes.length)return true;
    R.set(id,Object.assign({},rec,{data:after}));renderSoon();
    const res=await D.update(id,after,rec.version);
    if(res.ok){R.set(id,res.rec);const m=typeof meta==='function'?meta(after,before):meta;if(m!==false)await logAct((m&&m.action)||'updated',(m&&m.summary)||('updated '+label(rec.kind)+' "'+(after.name||after.title||'')+'"'),{kind:rec.kind,id},changes);return true}
    if(res.conflict){const f=await D.fetch(id);if(f)R.set(id,f);else{R.delete(id);renderSoon();toast('Someone else deleted this.');return false}continue}
    R.set(id,rec);renderSoon();toast(friendlyErr(res.error));return false;
  }
  toast('Busy item: several people are editing it. Try again.');return false;
}
async function removeRec(id,summary){
  const rec=R.get(id);if(!rec)return;R.delete(id);renderSoon();
  const res=await D.remove(id);
  if(!res.ok){R.set(id,rec);renderSoon();toast(friendlyErr(res.error));return false}
  await logAct('deleted',summary||('deleted '+label(rec.kind)+' "'+(rec.data.name||rec.data.title||'')+'"'),{kind:rec.kind,id},[{path:'',from:rec.data.name||rec.data.title||rec.kind,to:null}]);return true;
}
function friendlyErr(e){e=String(e||'');if(/row-level security|permission|policy/i.test(e))return 'Only admins can change that.';if(/JWT|session/i.test(e))return 'Your session expired. Sign in again.';return e||'Something went wrong. Try again.'}
const LABELS={loop:'loop',contact:'contact',loop_template:'loop template',doc:'document',doc_folder:'document folder',tasklist:'task list',clause:'clause',workflow:'workflow',ptask:'personal task',notification:'notification',providers:'service providers',settings:'settings'};
const label=k=>LABELS[k]||k;

function notifyEmails(emails,text,loopId){const to=[...new Set(emails.filter(Boolean).map(lc))].filter(e=>e!==ME.email);if(!to.length)return;create('notification',{to,text,loop:loopId||null,at:Date.now(),readBy:[]},false)}

/* ================= seed data ================= */
function starterRecords(){
  const out=[];const add=(k,id,data)=>{out.push({id,kind:k,data});return id};
  const wfStages=()=>[
    {id:'st1',name:'Needs Review',isDefault:true,resubmit:'',notify:['reviewers']},
    {id:'st2',name:'Returned to Agent',isDefault:false,resubmit:'Needs Review',notify:['agent']},
    {id:'st3',name:'Approved',isDefault:false,resubmit:'',notify:['agent']},
    {id:'st4',name:'Closed',isDefault:false,resubmit:'',notify:['agent','admins']},
    {id:'st5',name:'Deal Failed',isDefault:false,resubmit:'',notify:['admins']}];
  const wL=add('workflow','workflow_listing',{name:'Listing',stages:wfStages()});
  const wB=add('workflow','workflow_buying',{name:'Buying',stages:wfStages()});
  add('workflow','workflow_rental',{name:'Rental',stages:wfStages()});
  const tl=(id,name,items)=>add('tasklist',id,{name,items:items.map(([t,o])=>({id:rid('ti'),title:t,offset:o}))});
  const t1=tl('tasklist_listing','Listing checklist',[['Signed listing agreement',0],["Seller's disclosure completed",2],['Professional photos booked',3],['Enter listing in MLS',5],['Install sign and lockbox',5],['First open house',9]]);
  const t2=tl('tasklist_buyer','Buyer under contract',[['Earnest money delivered',3],['Option period ends: inspection',7],['Appraisal ordered',10],['Loan approval received',21],['Final walkthrough',28],['Closing',30]]);
  const t3=tl('tasklist_compliance','Broker compliance',[['All signatures complete',0],['Commission disbursement form',2],['Submit folders for review',3],['File closed in back office',5]]);
  tl('tasklist_lease','Lease checklist',[['Rental application received',0],['Background check',2],['Lease signed',5],['Move-in inspection',7]]);
  [['Inspection contingency',"Buyer's obligation to close is contingent upon Buyer's approval of a property inspection performed by a licensed inspector of Buyer's choosing within 7 days after the Effective Date."],
   ['Financing contingency','This contract is contingent upon Buyer obtaining loan approval for a conventional loan of not less than 80% of the Sales Price within 21 days after the Effective Date.'],
   ['Appraisal gap coverage','If the appraised value is less than the Sales Price, Buyer agrees to pay up to $15,000 of the difference in cash at closing, and the Sales Price will not be reduced.'],
   ['Seller leaseback','Seller may remain in possession of the Property for up to 14 days after closing under a temporary residential lease, with a security deposit of $2,000.']].forEach(([t,b],i)=>add('clause','clause_'+i,{title:t,body:b}));
  const fIn=add('doc_folder','docfolder_inbox',{name:'Inbox',system:true});
  const fL=add('doc_folder','docfolder_listing',{name:'Listing Documents'});
  const fB=add('doc_folder','docfolder_buying',{name:'Buying Documents'});
  const fR=add('doc_folder','docfolder_rental',{name:'Rental Documents'});
  const fO=add('doc_folder','docfolder_office',{name:'Office Forms'});
  [['Listing Agreement',fL,true],["Seller's Disclosure Notice",fL,true],['Lead-Based Paint Disclosure',fL,true],['Listing Presentation',fL,false],
   ['Buyer Representation Agreement',fB,true],['Residential Purchase Agreement',fB,true],['Third Party Financing Addendum',fB,true],['Inspection Response',fB,false],['Amendment to Contract',fB,false],['Back-Up Contract Addendum',fB,false],
   ['Residential Lease',fR,true],['Basic Information for Lease',fR,false],
   ['Wire Fraud Warning',fO,true],['Closing Disclosure',fO,true],['Commission Disbursement Form',fO,true]].forEach(([n,f,r],i)=>add('doc','doc_'+i,{name:n,folder:f,required:r,provider:'eKey Real Estate',added:Date.now()}));
  add('loop_template','looptpl_listing',{name:'Listing transaction',type:'Listing',enabled:true,folders:[{id:'f1',name:'Listing Paperwork',workflow:wL,docs:[{id:'d1',name:'Listing Agreement',required:true},{id:'d2',name:"Seller's Disclosure Notice",required:true},{id:'d3',name:'Lead-Based Paint Disclosure',required:true}]},{id:'f2',name:'Contract',workflow:wL,docs:[{id:'d4',name:'Residential Purchase Agreement',required:true}]},{id:'f3',name:'Closing',workflow:wL,docs:[{id:'d5',name:'Closing Disclosure',required:true},{id:'d6',name:'Commission Disbursement Form',required:true}]}],people:[],taskLists:[t1,t3],roles:['Listing Agent','Seller','Listing Broker','Buying Agent','Buyer','Escrow/Title','Admin']});
  add('loop_template','looptpl_purchase',{name:'Purchase transaction',type:'Purchase',enabled:true,folders:[{id:'f1',name:'Buyer Representation',workflow:wB,docs:[{id:'d1',name:'Buyer Representation Agreement',required:true},{id:'d2',name:'Wire Fraud Warning',required:true}]},{id:'f2',name:'Offer',workflow:wB,docs:[{id:'d3',name:'Residential Purchase Agreement',required:true},{id:'d4',name:'Third Party Financing Addendum',required:false}]},{id:'f3',name:'Under Contract',workflow:wB,docs:[{id:'d5',name:'Inspection Response',required:false},{id:'d6',name:'Amendment to Contract',required:false}]},{id:'f4',name:'Closing',workflow:wB,docs:[{id:'d7',name:'Closing Disclosure',required:true}]}],people:[],taskLists:[t2,t3],roles:['Buying Agent','Buyer','Buying Broker','Loan Officer','Escrow/Title','Inspector','Admin']});
  add('loop_template','looptpl_lease',{name:'Lease transaction',type:'Lease',enabled:true,folders:[{id:'f1',name:'Lease',workflow:'workflow_rental',docs:[{id:'d1',name:'Residential Lease',required:true},{id:'d2',name:'Basic Information for Lease',required:false}]}],people:[],taskLists:['tasklist_lease'],roles:['Listing Agent','Landlord','Tenant']});
  add('providers','providers_main',{map:{}});
  return out;
}
function demoSeed(){
  const now=new Date().toISOString();
  const recs=starterRecords();
  const C=(id,name,email,role,phone,company,city)=>recs.push({id,kind:'contact',data:{name,email,role,phone,company:company||'',city:city||'Austin',state:'TX',country:'USA'}});
  C('contact_maya','Maya Lim','maya.lim@example.com','Buyer','(512) 555-0141');
  C('contact_daniel','Daniel Ortiz','daniel.ortiz@example.com','Seller','(512) 555-0172');
  C('contact_grace','Grace Ortiz','grace.ortiz@example.com','Seller','(512) 555-0173');
  C('contact_priya','Priya Natarajan','priya@harborlending.example','Loan Officer','(512) 555-0110','Harbor Lending');
  C('contact_sam','Sam Whitfield','sam@clearpathtitle.example','Escrow/Title','(512) 555-0188','Clearpath Title');
  C('contact_jordan','Jordan Reyes','jordan@truesight.example','Inspector','(512) 555-0123','TrueSight Inspections','Round Rock');
  C('contact_alex','Alex Chen','alex@northgaterealty.example','Listing Agent','(512) 555-0199','Northgate Realty');
  C('contact_leah','Leah Brooks','leah@brookslaw.example','Attorney','(512) 555-0156','Brooks Law');
  C('contact_rina','Rina Patel','rina.patel@example.com','Seller','(512) 555-0164','','Round Rock');
  C('contact_hoang','Hoang Nguyen','hoang.nguyen@example.com','Buyer','(512) 555-0137','','Cedar Park');
  C('contact_movers','Bright Line Movers','hello@brightline.example','Other','(512) 555-0190','Bright Line Movers');
  recs.find(r=>r.kind==='providers').data.map={'Mortgage':'contact_priya','Home Inspection':'contact_jordan','Attorney':'contact_leah','Moving & Storage':'contact_movers'};
  const mae='m:mae@ekeyrealestate.com',es='m:estephenson57@gmail.com';
  const doc=(name,o)=>Object.assign({id:rid('doc'),name,status:'Draft',review:null,route:[],signed:[],signedAt:{},required:true,file:null,pages:2+Math.floor(Math.random()*7),updated:Date.now()},o||{});
  const tasks=(tlId,start,done,asg)=>{const tl=recs.find(r=>r.id===tlId).data;return tl.items.map((it,i)=>({id:rid('t'),title:it.title,due:iso(start+it.offset),done:i<done,doneBy:i<done?asg:null,assignee:asg,list:tl.name}))};
  recs.push({id:'loop_ortiz',kind:'loop',data:{name:'Ortiz – 1420 Maple Crest Dr, Austin',address:'1420 Maple Crest Dr, Austin, TX 78704',mls:'7781203',type:'Listing',status:'Active Listing',photo:0,template:'looptpl_listing',
    details:{price:685000,beds:4,baths:3,sqft:2410,year:2004,listDate:iso(-9),contractDate:'',closeDate:'',commission:3,earnest:''},
    folders:[{id:'f1',name:'Listing Paperwork',workflow:'workflow_listing',docs:[doc('Listing Agreement',{status:'Signed',signed:['contact_daniel','contact_grace'],route:[{pid:'contact_daniel',perm:'Can Sign',step:1},{pid:'contact_grace',perm:'Can Sign',step:1}],review:'Approved'}),doc("Seller's Disclosure Notice",{status:'Signed',signed:['contact_daniel','contact_grace'],route:[{pid:'contact_daniel',perm:'Can Fill & Sign',step:1},{pid:'contact_grace',perm:'Can Fill & Sign',step:1}],review:'Approved'}),doc('Lead-Based Paint Disclosure',{status:'Shared',route:[{pid:'contact_daniel',perm:'Can Sign',step:1},{pid:'contact_grace',perm:'Can Sign',step:1}],signed:['contact_daniel']})]},
      {id:'f2',name:'Contract',workflow:'workflow_listing',docs:[doc('Residential Purchase Agreement')]},
      {id:'f3',name:'Closing',workflow:'workflow_listing',docs:[doc('Closing Disclosure'),doc('Commission Disbursement Form')]}],
    people:[{id:'p1',pid:mae,role:'Listing Agent'},{id:'p2',pid:'contact_daniel',role:'Seller'},{id:'p3',pid:'contact_grace',role:'Seller'}],
    tasks:tasks('tasklist_listing',-14,4,'mae@ekeyrealestate.com'),review:null,agent:'mae@ekeyrealestate.com'}});
  recs.push({id:'loop_lim',kind:'loop',data:{name:'Lim – 88 Harbor View Ln #4B, Austin',address:'88 Harbor View Ln #4B, Austin, TX 78701',mls:'7764410',type:'Purchase',status:'Under Contract',photo:2,template:'looptpl_purchase',
    details:{price:512000,beds:2,baths:2,sqft:1180,year:2016,listDate:'',contractDate:iso(-8),closeDate:iso(22),commission:2.5,earnest:5000},
    folders:[{id:'f1',name:'Buyer Representation',workflow:'workflow_buying',docs:[doc('Buyer Representation Agreement',{status:'Signed',signed:['contact_maya'],route:[{pid:'contact_maya',perm:'Can Sign',step:1}],review:'Approved'}),doc('Wire Fraud Warning',{status:'Signed',signed:['contact_maya'],route:[{pid:'contact_maya',perm:'Can Sign',step:1}],review:'Approved'})]},
      {id:'f2',name:'Offer',workflow:'workflow_buying',docs:[doc('Residential Purchase Agreement',{status:'Signed',signed:['contact_maya','contact_alex'],route:[{pid:'contact_maya',perm:'Can Sign',step:1},{pid:'contact_alex',perm:'Can Edit in Private',step:2}],review:'Needs Review'}),doc('Third Party Financing Addendum',{status:'Signed',signed:['contact_maya'],route:[{pid:'contact_maya',perm:'Can Sign',step:1}],review:'Needs Review',required:false})]},
      {id:'f3',name:'Under Contract',workflow:'workflow_buying',docs:[doc('Inspection Response',{status:'Shared',route:[{pid:'contact_maya',perm:'Can Fill & Sign',step:1},{pid:'contact_alex',perm:'Can Sign',step:2}],required:false}),doc('Amendment to Contract',{required:false})]},
      {id:'f4',name:'Closing',workflow:'workflow_buying',docs:[doc('Closing Disclosure')]}],
    people:[{id:'p1',pid:es,role:'Buying Agent'},{id:'p2',pid:'contact_maya',role:'Buyer'},{id:'p3',pid:'contact_alex',role:'Listing Agent'},{id:'p4',pid:'contact_priya',role:'Loan Officer'},{id:'p5',pid:'contact_sam',role:'Escrow/Title'},{id:'p6',pid:'contact_jordan',role:'Inspector'}],
    tasks:tasks('tasklist_buyer',-8,2,'estephenson57@gmail.com').concat(tasks('tasklist_compliance',14,0,'documents@ekeyrealestate.com')),
    review:{state:'submitted',workflow:'workflow_buying',stage:'Needs Review',folders:['Offer'],note:'Offer package executed, ready for compliance.',at:at(-1,10,30),by:'estephenson57@gmail.com'},agent:'estephenson57@gmail.com'}});
  recs.push({id:'loop_patel',kind:'loop',data:{name:'Patel – 230 Willow Bend Rd, Round Rock',address:'230 Willow Bend Rd, Round Rock, TX 78664',mls:'',type:'Listing',status:'Pre-Listing',photo:3,template:'looptpl_listing',
    details:{price:449900,beds:3,baths:2,sqft:1720,year:1998,listDate:iso(6),contractDate:'',closeDate:'',commission:3,earnest:''},
    folders:[{id:'f1',name:'Listing Paperwork',workflow:'workflow_listing',docs:[doc('Listing Agreement',{status:'Shared',route:[{pid:'contact_rina',perm:'Can Sign',step:1}]}),doc("Seller's Disclosure Notice",{status:'Shared',route:[{pid:'contact_rina',perm:'Can Fill & Sign',step:1}]})]},{id:'f2',name:'Contract',workflow:'workflow_listing',docs:[]},{id:'f3',name:'Closing',workflow:'workflow_listing',docs:[]}],
    people:[{id:'p1',pid:'m:marketing@ekeyrealestate.com',role:'Listing Agent'},{id:'p2',pid:'contact_rina',role:'Seller'}],
    tasks:tasks('tasklist_listing',-3,0,'marketing@ekeyrealestate.com'),review:null,agent:'marketing@ekeyrealestate.com'}});
  recs.push({id:'loop_nguyen',kind:'loop',data:{name:'Nguyen – 9 Cedar Hollow Ct, Cedar Park',address:'9 Cedar Hollow Ct, Cedar Park, TX 78613',mls:'7712058',type:'Purchase',status:'Sold',photo:1,template:'looptpl_purchase',
    details:{price:398000,beds:3,baths:2,sqft:1560,year:2011,listDate:'',contractDate:iso(-40),closeDate:iso(-6),commission:2.5,earnest:4000},
    folders:[{id:'f1',name:'Offer',workflow:'workflow_buying',docs:[doc('Residential Purchase Agreement',{status:'Signed',signed:['contact_hoang'],route:[{pid:'contact_hoang',perm:'Can Sign',step:1}],review:'Approved'})]},{id:'f2',name:'Closing',workflow:'workflow_buying',docs:[doc('Closing Disclosure',{status:'Signed',signed:['contact_hoang'],route:[{pid:'contact_hoang',perm:'Can Sign',step:1}],review:'Approved'})]}],
    people:[{id:'p1',pid:mae,role:'Buying Agent'},{id:'p2',pid:'contact_hoang',role:'Buyer'},{id:'p3',pid:'contact_priya',role:'Loan Officer'},{id:'p4',pid:'contact_sam',role:'Escrow/Title'}],
    tasks:tasks('tasklist_buyer',-36,6,'mae@ekeyrealestate.com'),review:{state:'done',workflow:'workflow_buying',stage:'Approved',folders:['Offer','Closing'],note:'',at:at(-5,9),by:'compliance@ekeyrealestate.com'},agent:'mae@ekeyrealestate.com'}});
  recs.push({id:'ptask_1',kind:'ptask',data:{owner:'mae@ekeyrealestate.com',title:'Renew E&O insurance',due:iso(-2),done:false}});
  recs.push({id:'ptask_2',kind:'ptask',data:{owner:'estephenson57@gmail.com',title:'Call back Hoang about referral',due:iso(0),done:false}});
  const stamp={loop_ortiz:[-12,'mae@ekeyrealestate.com',at(-1,15,40),'mae@ekeyrealestate.com'],loop_lim:[-20,'estephenson57@gmail.com',at(-1,10,30),'estephenson57@gmail.com'],loop_patel:[-3,'marketing@ekeyrealestate.com',at(-3,15),'marketing@ekeyrealestate.com'],loop_nguyen:[-45,'mae@ekeyrealestate.com',at(-5,9),'compliance@ekeyrealestate.com']};
  const records=recs.map(r=>{const st=stamp[r.id];const c=st?new Date(at(st[0],9)).toISOString():new Date(at(-30,9)).toISOString();return Object.assign({version:1,created_by:st?st[1]:'mae@ekeyrealestate.com',created_at:c,updated_by:st?st[3]:'mae@ekeyrealestate.com',updated_at:st?new Date(st[2]).toISOString():c},r)});
  const A=(t,actor,action,summary,tid,changes)=>({id:Math.random(),at:new Date(t).toISOString(),actor,action,summary,target_kind:tid&&tid.startsWith('loop_')?'loop':null,target_id:tid||null,changes:changes||null});
  const activity=[
    A(at(0,8,5),'mae@ekeyrealestate.com','login','signed in'),
    A(at(-1,15,40),'mae@ekeyrealestate.com','signed','recorded Daniel Ortiz signing "Lead-Based Paint Disclosure"','loop_ortiz'),
    A(at(-1,14),'mae@ekeyrealestate.com','shared','shared "Lead-Based Paint Disclosure" with Daniel Ortiz, Grace Ortiz','loop_ortiz'),
    A(at(-1,10,30),'estephenson57@gmail.com','review','submitted Offer for review in "Lim – 88 Harbor View Ln #4B"','loop_lim',[{path:'review › stage',from:null,to:'Needs Review'}]),
    A(at(-1,9,2),'estephenson57@gmail.com','login','signed in'),
    A(at(-3,15),'marketing@ekeyrealestate.com','created','created loop "Patel – 230 Willow Bend Rd, Round Rock" from Listing transaction','loop_patel'),
    A(at(-5,9),'compliance@ekeyrealestate.com','review','moved Offer, Closing to Approved in "Nguyen – 9 Cedar Hollow Ct"','loop_nguyen',[{path:'review › stage',from:'Needs Review',to:'Approved'}]),
    A(at(-6,16),'mae@ekeyrealestate.com','status','changed status of "Nguyen – 9 Cedar Hollow Ct" from Under Contract to Sold','loop_nguyen',[{path:'status',from:'Under Contract',to:'Sold'}]),
    A(at(-9,10),'mae@ekeyrealestate.com','status','changed status of "Ortiz – 1420 Maple Crest Dr" from Pre-Listing to Active Listing','loop_ortiz',[{path:'status',from:'Pre-Listing',to:'Active Listing'}]),
    A(at(-10,11),'mae@ekeyrealestate.com','member','changed Marketing\'s role from Admin to Member',null,[{path:'Marketing › role',from:'admin',to:'member'}])
  ];
  return {records,activity,members:clone(DEFAULT_MEMBERS)};
}

/* ================= live event handling ================= */
function onEvent(m){
  if(m.t==='status'){ui.live=m.status;renderHeaderOnly();return}
  if(m.t==='reload'){boot();return}
  if(m.t==='rec'){
    if(m.op==='delete'){if(R.has(m.id)){R.delete(m.id);renderSoon()}return}
    const cur=R.get(m.rec.id);if(cur&&cur.version>m.rec.version)return;
    R.set(m.rec.id,m.rec);renderSoon();
    if(m.rec.kind==='notification'&&(m.rec.data.to||[]).includes(ME.email)&&(!cur))toast('🔔 '+m.rec.data.text,true);
    return;
  }
  if(m.t==='act'){
    if(ACT.find(a=>String(a.id)===String(m.row.id)))return;
    ACT.unshift(m.row);
    if(lc(m.row.actor)!==ME.email&&m.row.action!=='presence'){toast(memberName(m.row.actor)+' '+m.row.summary,true);if(m.row.action==='sign')SND.play('success')}
    renderSoon();return;
  }
  if(m.t==='sreq'){if(!m.row)return;const old=SIGNREQ.get(m.row.token);SIGNREQ.set(m.row.token,m.row);if(old&&old.status!==m.row.status&&m.row.status==='opened')toast(m.row.signer_name+' opened the signing link',true);renderSoon();if(ui.modal&&(ui.modal.type==='doc'||ui.modal.type==='links'))renderModal();return}
  if(m.t==='members'){MEMBERS=m.members;const me=member(ME.email);if(!me){toast('Your access was removed.');D.signOut();ME=null;ui.screen='login';render();return}ME=Object.assign({},me,{email:lc(me.email)});renderSoon();return}
  if(m.t==='presence'){if(m.at)ONLINE[m.email]=m.at;else delete ONLINE[m.email];renderHeaderOnly();return}
  if(m.t==='presenceSync'){ONLINE=m.online;renderHeaderOnly();return}
}
setInterval(()=>{if(D&&D.mode==='preview'){const cut=Date.now()-12000;let ch=false;Object.keys(ONLINE).forEach(k=>{if(ONLINE[k]<cut){delete ONLINE[k];ch=true}});if(ch)renderHeaderOnly()}},4000);
setInterval(()=>{if(ui.screen==='app'&&!ui.modal)renderSoon()},60000);

/* ================= boot & auth ================= */
async function boot(){
  ui.screen='loading';render();
  try{
    if(LIVE_MODE){await loadSupabase();D=D&&D.mode==='live'?D:supaDriver()}else{D=D&&D.mode==='preview'?D:demoDriver()}
    if(/type=(recovery|invite)/.test(location.hash)){ui.recovery=true}
    const s=await D.session();
    if(ui.recovery&&s){ui.screen='setpw';render();return}
    if(!s){ui.screen='login';render();return}
    await enter(s.email,false);
  }catch(e){console.error(e);ui.screen='error';ui.err=String(e.message||e);render()}
}
function loadSupabase(){const srcs=['vendor/supabase.js','https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js'];return new Promise((res,rej)=>{if(window.supabase)return res();const next=i=>{if(i>=srcs.length)return rej(new Error('Could not load the Supabase library. Check your connection.'));const s=document.createElement('script');s.src=srcs[i];s.onload=()=>window.supabase?res():next(i+1);s.onerror=()=>next(i+1);document.head.appendChild(s)};next(0)})}
let subscribed=false;
async function enter(email,freshLogin){
  const data=await D.loadAll();
  MEMBERS=data.members;
  const me=member(email);
  if(!me){await D.signOut();ui.authErr='That email is not on the eKeyLoops team list. Ask an admin to add you.';ui.screen='login';render();return}
  ME=Object.assign({},me,{email:lc(me.email)});
  R.clear();data.records.forEach(r=>R.set(r.id,r));
  try{SIGNREQ=new Map((await D.loadSign()).map(x=>[x.token,x]))}catch(e){SIGNREQ=new Map()}
  ACT=data.activity.slice().sort((a,b)=>ts(b.at)-ts(a.at));
  if(!subscribed){D.subscribe(onEvent);subscribed=true}
  D.startPresence();ONLINE[ME.email]=Date.now();
  if(freshLogin)await logAct('login','signed in',null,null);
  ui.screen='app';
  if(!location.hash)location.hash='loops';
  if(D.mustChange)ui.modal={type:'pw',forced:true};
  render();
  if(ui.modal&&ui.modal.forced)renderModal();
  if(freshLogin)SND.play('welcome');
}

/* ================= rendering helpers ================= */
function route(){
  const h=(location.hash||'').slice(1);
  if(h.startsWith('loop-')&&getR(h.slice(5))){if(ui.lastLoop!==h.slice(5)){ui.lastLoop=h.slice(5);ui.tab=ui.tab||'documents';if(!ui.keepTab)ui.tab='documents'}ui.keepTab=false;return{name:'loop',id:h.slice(5)}}
  if(['loops','tasks','people','templates','reports','activity','team','new-loop','notifications'].includes(h))return{name:h};
  return{name:'loops'};
}
window.addEventListener('hashchange',()=>{if(/type=(recovery|invite)|access_token/.test(location.hash))return;ui.pop=null;if(ui.screen==='app'){render();window.scrollTo(0,0)}});
const NAV=[{id:'loops',label:'Loops',icon:'loops'},{id:'tasks',label:'Tasks',icon:'tasks'},{id:'people',label:'People',icon:'people'},{id:'templates',label:'Templates',icon:'templates'},{id:'reports',label:'Reports',icon:'reports'}];
const ava=(name,size,cls)=>'<span class="ava'+(cls?' '+cls:'')+'" style="background:'+avaColor(name)+(size?';width:'+size+'px;height:'+size+'px;font-size:'+Math.round(size*.36)+'px':'')+'" title="'+esc(name)+'">'+esc(initials(name))+'</span>';
const seenKey=()=>'ekey-seen-'+(ME?ME.email:'');
const getSeen=()=>{try{const v=localStorage.getItem(seenKey());if(v==null){const t=Date.now()-2*DAY;localStorage.setItem(seenKey(),String(t));return t}return Number(v)}catch(e){return Date.now()-2*DAY}};
const setSeen=()=>{try{localStorage.setItem(seenKey(),String(Date.now()))}catch(e){}};
function feed(){
  const notes=kind('notification').filter(n=>(n.data.to||[]).includes(ME.email)).map(n=>({id:n.id,at:n.data.at,text:n.data.text,loop:n.data.loop,who:n.created_by,note:true,read:(n.data.readBy||[]).includes(ME.email)}));
  const acts=ACT.filter(a=>lc(a.actor)!==ME.email&&a.action!=='login'&&a.action!=='logout').slice(0,40).map(a=>({id:'a'+a.id,at:ts(a.at),text:memberName(a.actor)+' '+a.summary,loop:a.target_kind==='loop'?a.target_id:null,who:a.actor}));
  return notes.concat(acts).sort((a,b)=>b.at-a.at).slice(0,50);
}
function header(r){
  const seen=getSeen();const f=feed();const unread=f.filter(x=>x.note?!x.read:x.at>seen).length;
  const active=r.name==='loop'||r.name==='new-loop'?'loops':r.name;
  const online=Object.keys(ONLINE).filter(e=>member(e));
  let pop='';
  if(ui.pop==='notif'){
    pop='<div class="pop" role="dialog" aria-label="Notifications"><div class="pop-h"><h3>Notifications</h3><button class="link-btn" data-a="notif-read-all">Mark all read</button></div><div class="pop-list">'+
      (f.length?f.map(n=>{const l=n.loop&&getR(n.loop);return '<button class="notif'+((n.note?!n.read:n.at>seen)?' unread':'')+(n.note?' direct':'')+'" data-a="notif-open" data-id="'+n.id+'" data-loop="'+(n.loop||'')+'"><span class="b"></span>'+ava(memberName(n.who),30)+'<span><span class="notif-t">'+esc(n.text)+'</span><br><span class="small muted">'+(l?esc(l.data.name)+' · ':'')+fmtWhen(n.at)+'</span></span></button>'}).join(''):'<p class="muted" style="padding:16px">You are all caught up.</p>')+
      '</div><div class="pop-foot2"><a href="#notifications" data-a="pop-close-nav">See all notifications</a><a href="#activity" data-a="pop-close-nav">Activity log</a></div></div>';
  }
  if(ui.pop==='prof'){const cur=curProfile();const list=profileList();const cnt=id=>loops().filter(r=>id==='team'||loopProfile(r)===id).length;
    const sec=(g,t)=>{const xs=list.filter(x=>x.grp===g);return xs.length?'<p class="pp-grp">'+t+'</p>'+xs.map(x=>'<button class="pp-item'+(x.id===cur.id?' on':'')+'" data-a="prof-switch" data-k="'+esc(x.id)+'" role="menuitemradio" aria-checked="'+(x.id===cur.id)+'">'+ava(x.name,32)+'<span class="grow"><b>'+esc(x.name)+'</b><small>'+esc(x.sub)+'</small></span><span class="small muted num">'+cnt(x.id)+'</span></button>').join(''):''};
    pop='<div class="pop prof-pop" role="menu" aria-label="Profiles"><div class="pop-h"><div><b>'+esc(ME.display_name)+'</b><div class="small muted">'+esc(ME.email)+'</div></div></div><div class="pop-list">'+
      sec('mine','My profile')+sec('admin','Admin profile')+sec('acting','Acting as')+sec('members','Team members')+
      (list.length<2?'<p class="small muted" style="padding:6px 14px 12px">An admin can give you access to an agent\'s profile on the Team page.</p>':'')+
      '<div class="pp-acct"><p class="pp-grp">Account</p>'+(D.mode==='live'?'<button class="menu-item" data-a="open-pw">'+I('lock','sm')+'Change password</button>':'')+'<button class="menu-item" data-a="snd-toggle">'+I('bell','sm')+(SND.on()?'Sounds on':'Sounds off')+'</button><button class="menu-item" data-a="sign-out">'+I('logout','sm')+'Sign out</button></div>'+
      '</div>'+(isAdmin()?'<a class="pop-foot" href="#team" data-a="pop-close-nav">'+I('plus','sm')+' Add or manage profiles</a>':'')+'</div>';
  }
  if(ui.pop==='me'){
    pop='<div class="pop" style="width:280px"><div class="pop-h"><div style="display:flex;gap:10px;align-items:center">'+ava(ME.display_name,38)+'<div><b>'+esc(ME.display_name)+'</b><div class="small muted">'+esc(ME.email)+'</div><div class="small"><span class="tag">'+(ME.role==='admin'?'Admin':'Team member')+'</span>'+(ME.can_review?' <span class="tag">Reviewer</span>':'')+'</div></div></div></div>'+
      '<a class="menu-item" href="#activity">'+I('activity','sm')+'Activity log</a>'+
      (isAdmin()?'<a class="menu-item" href="#team">'+I('team','sm')+'Team & logins</a>':'')+
      (D.mode==='live'?'<button class="menu-item" data-a="open-pw">'+I('lock','sm')+'Change password</button>':'')+
      (D.mode==='preview'?'<button class="menu-item" data-a="reset-demo">'+I('reset','sm')+'Reset preview data</button>':'')+
      '<button class="menu-item" data-a="snd-toggle">'+I('bell','sm')+(SND.on()?'Sounds on':'Sounds off')+'</button>'+
      '<button class="menu-item" data-a="sign-out">'+I('logout','sm')+(D.mode==='preview'?'Sign out or switch user':'Sign out')+'</button></div>';
  }
  const liveLbl={live:'Live',connecting:'Connecting',offline:'Offline'}[ui.live]||'Live';
  return '<header class="top" id="top"><div class="top-in">'+
    '<a class="brand" href="#loops" aria-label="eKeyLoops home"><span class="mark"><img src="assets/logo-mark.png" alt=""></span><span class="word"><b>eKey</b><i>Loops</i></span></a>'+
    '<span class="live-dot '+ui.live+'" title="'+liveLbl+': changes appear for everyone instantly"><i></i>'+liveLbl+'</span>'+
    '<nav class="mainnav" aria-label="Main">'+NAV.map(n=>'<a href="#'+n.id+'" class="'+(active===n.id?'on':'')+'"'+(active===n.id?' aria-current="page"':'')+'>'+I(n.icon)+'<span>'+n.label+'</span></a>').join('')+'</nav>'+
    '<div class="top-tools"><div class="online" title="Online now: '+esc(online.map(memberName).join(', '))+'">'+online.slice(0,4).map(e=>ava(memberName(e),28,'on')).join('')+(online.length>4?'<span class="more">+'+(online.length-4)+'</span>':'')+'</div>'+
    (()=>{const p=curProfile();return '<button class="prof-pill'+(p.grp==='mine'?'':' acting')+'" data-a="toggle-pop" data-pop="prof" aria-haspopup="true" aria-expanded="'+(ui.pop==='prof'?'true':'false')+'" title="Switch profile">'+ava(p.name,28)+'<span class="pp-t"><b>'+esc(p.name)+'</b><small>'+esc(p.sub)+'</small></span><span class="pp-car" aria-hidden="true">▾</span></button>'})()+
    '<button class="iconbtn" data-a="toggle-pop" data-pop="notif" aria-label="Notifications, '+unread+' unread">'+I('bell')+(unread?'<i class="dot">'+(unread>9?'9+':unread)+'</i>':'')+'</button>'+
    '<button class="avatar" data-a="toggle-pop" data-pop="me" aria-label="My profile" style="background:'+avaColor(ME.display_name)+'">'+esc(initials(ME.display_name))+'</button>'+pop+'</div>'+
    '</div></header>';
}
function renderHeaderOnly(){if(ui.screen!=='app')return;const h=document.getElementById('top');if(!h)return;const t=document.createElement('div');t.innerHTML=header(route());h.replaceWith(t.firstChild)}
function pageHead(title,sub,right,links){return '<div class="page-h"><div><h1>'+title+'</h1>'+(sub?'<p class="sub">'+sub+'</p>':'')+(links||'')+'</div>'+(right||'')+'</div>'}
function dueChip(due,done){if(!due)return '';const n=daysUntil(due);let c='due',t=fmtDay(due);if(!done&&n<0){c+=' over';t='Overdue · '+t}else if(!done&&n===0){c+=' soon';t='Due today'}else if(!done&&n<=2)c+=' soon';return '<span class="'+c+'">'+t+'</span>'}
function docStatusPill(doc){
  if(doc.status==='Signed')return '<span class="pill d-signed">Signed</span>';
  if(doc.status==='Shared'){const need=doc.route.filter(r=>r.perm!=='View Only').length;const got=doc.signed.length;return got?'<span class="pill d-partial">Signed '+got+' of '+need+'</span>':'<span class="pill d-shared">Out for signature</span>'}
  return '<span class="pill d-draft">'+(doc.route&&doc.route.length?'Shared to view':'Not shared')+'</span>';
}
function reviewPill(r){if(!r)return '';const m={'Needs Review':'r-needs','Approved':'r-approved','Returned to Agent':'r-returned','Closed':'r-approved','Deal Failed':'r-returned','No Review Needed':'r-none'};return '<span class="pill '+(m[r]||'r-needs')+'">'+esc(r)+'</span>'}
function photoHTML(p){
  if(typeof p==='number'||p==null)return scene(p||0);
  if(typeof p==='string'&&p.startsWith('data:'))return '<img src="'+p+'" alt="Property photo">';
  if(typeof p==='string'){const u=signedUrlCache[p];if(u)return '<img src="'+esc(u)+'" alt="Property photo">';D.fileUrl(p).then(url=>{if(url){signedUrlCache[p]=url;renderSoon()}});return scene(0)}
  return scene(0);
}
function ring(pct,size){const r=(size-6)/2,c=2*Math.PI*r;return '<svg class="ring" width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'" aria-hidden="true"><circle cx="'+size/2+'" cy="'+size/2+'" r="'+r+'" class="ring-bg"/><circle cx="'+size/2+'" cy="'+size/2+'" r="'+r+'" class="ring-fg" stroke-dasharray="'+c+'" stroke-dashoffset="'+(c*(1-pct/100))+'"/></svg>'}
function loopProgress(l){const t=l.tasks.length,d=l.tasks.filter(x=>x.done).length;const docs=allDocs(l),s=docs.filter(x=>x.doc.status==='Signed').length;const total=t+docs.length;return{t,d,docs:docs.length,s,pct:total?Math.round((d+s)/total*100):0,overdue:l.tasks.filter(x=>!x.done&&x.due&&daysUntil(x.due)<0).length}}

/* ================= LOGIN ================= */
function viewLogin(){
  const preview=!LIVE_MODE;
  const set=ui.screen==='setpw';
  return '<div class="auth"><div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div>'+
    '<div class="auth-card"><img class="auth-logo" src="assets/logo-full.png" alt="eKeyLoops">'+INFINITY+
    (set?'<h1>Set your password</h1><p class="sub">Choose a password you will use to sign in to eKeyLoops.</p><form data-f="set-pw" class="auth-form"><label class="f">New password<input type="password" name="pw" id="pw1" minlength="8" required autocomplete="new-password"></label><label class="f">Repeat password<input type="password" name="pw2" id="pw2" minlength="8" required autocomplete="new-password"></label>'+(ui.authErr?'<p class="err">'+esc(ui.authErr)+'</p>':'')+'<button class="btn primary big" type="submit"'+(ui.authBusy?' disabled':'')+'>Save and continue</button></form>':
    ui.authMode==='forgot'?'<h1>Reset your password</h1><p class="sub">We will email you a link to choose a new one.</p><form data-f="forgot" class="auth-form"><label class="f">Email<input type="email" name="email" id="fe" required autocomplete="email"></label>'+(ui.authErr?'<p class="err">'+esc(ui.authErr)+'</p>':'')+(ui.authOk?'<p class="ok">'+esc(ui.authOk)+'</p>':'')+'<button class="btn primary big" type="submit">Send reset link</button><button class="link-btn" data-a="auth-mode" data-k="login" type="button">Back to sign in</button></form>':
    '<h1>Welcome back</h1><p class="sub">Sign in to your team\'s transaction workspace.</p>'+
    '<form data-f="login" class="auth-form"><label class="f">Email<input type="email" name="email" id="le" required autocomplete="username" value="'+esc(ui.lastEmail||'')+'"></label>'+
    '<label class="f">Password<input type="password" name="pw" id="lp" '+(preview?'placeholder="Any password works in the preview"':'required')+' autocomplete="current-password"></label>'+
    (ui.authErr?'<p class="err">'+esc(ui.authErr)+'</p>':'')+
    '<button class="btn primary big" type="submit"'+(ui.authBusy?' disabled':'')+'>'+(ui.authBusy?'Signing in…':'Sign in')+'</button>'+
    (preview?'':'<button class="link-btn" type="button" data-a="auth-mode" data-k="forgot">Forgot password?</button>')+'</form>'+
    (preview?'<div class="quick"><p class="eyebrow">Preview: sign in as</p><div class="quick-grid">'+DEFAULT_MEMBERS.map(m=>'<button class="quick-btn" data-a="quick-login" data-email="'+m.email+'">'+ava(m.display_name,30)+'<span><b>'+esc(m.display_name)+'</b><small>'+(m.role==='admin'?'Admin':'Team')+'</small></span></button>').join('')+'</div><p class="hint">Open a second tab, sign in as someone else, and watch changes appear live in both.</p></div>':''))+
    '</div><p class="auth-foot">eKey Real Estate · Secure team workspace</p></div>';
}

/* ================= LOOPS ================= */
function viewLoops(){
  const groups=[{k:'all',label:'All active',test:l=>stageIdx(l)!==4,color:'var(--taupe)'},{k:'0',label:'Pre-listing / pre-offer',test:l=>stageIdx(l)===0,color:'var(--grey)'},{k:'1',label:'Active',test:l=>stageIdx(l)===1,color:'var(--peach)'},{k:'2',label:'Under contract',test:l=>stageIdx(l)===2,color:'var(--orange)'},{k:'3',label:'Sold / closed',test:l=>stageIdx(l)===3,color:'var(--good)'},{k:'4',label:'Archived',test:l=>stageIdx(l)===4,color:'var(--muted)'}];
  const prof=curProfile();const all=myLoops().map(r=>({r,l:r.data}));
  const g=groups.find(x=>x.k===ui.lf)||groups[0];
  const q=lc(ui.lq.trim());
  const fx=ui.lfx;if(ui.lf==='4'){fx.arch='only';ui.lf='all'}
  let list=all.filter(x=>{const si=stageIdx(x.l);if(fx.arch==='hide'&&si===4)return false;if(fx.arch==='only'&&si!==4)return false;if(ui.lf!=='all'&&String(si)!==ui.lf)return false;
    if(fx.types.length&&!fx.types.includes(STATUSES[x.l.type]?x.l.type:'Other'))return false;if(fx.stages.length&&si!==4&&!fx.stages.includes(String(si)))return false;return true});
  if(q)list=list.filter(({l})=>lc(l.name+' '+l.address+' '+l.mls+' '+l.people.map(p=>person(p.pid).name).join(' ')).includes(q));
  const S={created:(a,b)=>ts(b.r.created_at)-ts(a.r.created_at),updated:(a,b)=>ts(b.r.updated_at)-ts(a.r.updated_at),name:(a,b)=>a.l.name.localeCompare(b.l.name),price:(a,b)=>(b.l.details.price||0)-(a.l.details.price||0),closing:(a,b)=>(a.l.details.closeDate||'9999').localeCompare(b.l.details.closeDate||'9999')};
  list.sort(S[ui.ls]||S.created);if(ui.ldir==='asc')list.reverse();
  const pipeline='<div class="pipeline">'+groups.slice(0,5).map(x=>{const n=all.filter(y=>x.test(y.l)).length;const vol=all.filter(y=>x.test(y.l)).reduce((s,y)=>s+(Number(y.l.details.price)||0),0);return '<button class="stage'+(ui.lf===x.k?' on':'')+'" data-a="loops-filter" data-k="'+x.k+'"><b class="num">'+n+'</b><span>'+x.label+'</span><em class="num">'+(vol?moneyShort(vol):'')+'</em><i style="background:'+x.color+'"></i></button>'}).join('')+'</div>';
  const seen=getSeen();const unreadBy={};feed().forEach(n=>{if(n.loop&&(n.note?!n.read:n.at>seen))unreadBy[n.loop]=(unreadBy[n.loop]||0)+1});
  const card=({r,l})=>{const p=loopProgress(l);const by=r.updated_by;const sts=STATUSES[l.type]||STATUSES.Other;const arch=stageIdx(l)===4;const un=unreadBy[r.id]||0;
    const cd=l.details.closeDate?new Date(l.details.closeDate+'T00:00:00'):null;const priceLbl={Listing:'Listing',Purchase:'Purchase',Lease:'Lease'}[l.type]||'Price';
    return '<div class="loop-card'+(arch?' archived':'')+'" data-loop="'+r.id+'"><a class="loop-photo" href="#loop-'+r.id+'" tabindex="-1" aria-hidden="true">'+photoHTML(l.photo)+'<span class="pill '+statusClass(l)+'">'+esc(l.status)+'</span></a>'+
    (un?'<button class="lc-bell" data-a="lc-bell" data-id="'+r.id+'" title="'+un+' unread update'+(un>1?'s':'')+'" aria-label="'+un+' unread updates for '+esc(l.name)+'">'+I('bell','sm')+'<b class="num">'+(un>9?'9+':un)+'</b></button>':'')+
    '<div class="loop-body"><div class="lc-head"><a class="loop-name" href="#loop-'+r.id+'">'+esc(l.name)+'</a>'+
      '<button class="lc-close'+(cd?' set':'')+'" data-a="lc-closing" data-id="'+r.id+'" title="'+(cd?'Closing date. Click to change.':'Enter the closing date')+'">'+(cd?'<b class="num">'+cd.getDate()+'</b><span>'+cd.toLocaleDateString(undefined,{month:'short'})+'</span>':'<span>Enter<br>Closing</span>')+'</button></div>'+
    '<div class="lc-sel"><select data-c="loop-type" data-id="'+r.id+'" aria-label="Type of '+esc(l.name)+'">'+Object.keys(STATUSES).map(t=>'<option'+(t===l.type?' selected':'')+'>'+t+'</option>').join('')+'</select><select data-c="loop-status" data-id="'+r.id+'" class="'+statusClass(l)+'-t" aria-label="Status of '+esc(l.name)+'">'+sts.map(x=>'<option'+(x===l.status?' selected':'')+'>'+x+'</option>').join('')+'</select></div>'+
    '<div class="lc-price"><span class="muted">'+priceLbl+':</span> <button class="link-btn" data-a="lc-price" data-id="'+r.id+'">'+(l.details.price?'<b class="num">'+money(l.details.price)+'</b>':'Enter price')+'</button></div>'+
    '<div class="loop-foot num"><span>Created '+fmtDay(isoOf(ts(r.created_at)))+'</span><span>Tasks '+p.d+'/'+p.t+(p.overdue?' · <b class="bad">'+p.overdue+' overdue</b>':'')+'</span><span>Signed '+p.s+'/'+p.docs+'</span>'+(l.review&&l.review.state==='submitted'?'<span class="pill r-needs">'+esc(l.review.stage)+'</span>':'')+'<button class="link-btn lc-arch" data-a="lc-archive" data-id="'+r.id+'">'+(arch?'Unarchive':'Archive')+'</button></div>'+
    (prof.id==='team'?'<div class="lc-owner">'+I('user','sm')+esc(profileName(loopProfile(r)))+'</div>':'')+'<div class="loop-upd">'+ava(memberName(by),20)+'<span>'+esc(memberName(by))+' · '+fmtWhen(r.updated_at)+'</span></div></div></div>'};
  const row=({r,l})=>{const p=loopProgress(l);return '<a class="loop-row" href="#loop-'+r.id+'">'+ring(p.pct,38)+'<div style="min-width:0"><b>'+esc(l.name)+'</b><div class="small muted">'+esc(l.type)+' · <span class="'+statusClass(l)+'-t">'+esc(l.status)+'</span>'+(l.details.price?' · '+money(l.details.price):'')+'</div></div><span class="small muted num">'+p.d+'/'+p.t+' tasks</span><span class="small muted">'+fmtWhen(r.updated_at)+'</span></a>'};
  const empty=all.length===0?'<div class="empty">'+EMPTY_ART+'<h3>Let\'s get started</h3><p>Loops are online workspaces to manage your real estate transactions. Use them to share documents and track your progress.</p><a class="btn primary" href="#new-loop" data-a="start-loop">'+I('plus','sm')+'Add a loop</a></div>':'<div class="empty"><h3>No loops match</h3><p>Try a different search or stage.</p><button class="btn" data-a="loops-clear">Clear filters</button></div>';
  const needsStarter=isAdmin()&&!kind('workflow').length&&!kind('loop_template').length;
  return '<div class="wrap">'+pageHead(esc(prof.name),'<span class="prof-sub">'+esc(prof.sub)+'</span> Loops are online workspaces for your home sales, purchases and leases.','<a class="btn primary glow" href="#new-loop" data-a="start-loop">'+I('plus','sm')+'Create a loop</a>','<div class="page-links"><a href="#activity">'+I('activity','sm')+'Activity log</a><a href="#notifications">'+I('bell','sm')+'Notifications</a>'+(isAdmin()?'<a href="#team">'+I('team','sm')+'Team</a>':'')+'</div>')+
    (D.mode==='preview'?'<div class="demo-note">'+I('info','sm')+'<span><b>Preview with example data.</b> Changes sync live between tabs in this browser. Once connected to Supabase, they sync for your whole team.</span></div>':'')+
    (needsStarter?'<div class="banner warn">'+I('templates')+'<div class="grow"><b>Your workspace is empty.</b><div class="small">Load the starter workflows, loop templates, task lists, clauses and document list. You can edit all of them afterwards.</div></div><button class="btn primary sm" data-a="load-starter">Load starter templates</button></div>':'')+
    pipeline+
    '<div class="toolbar"><label class="search">'+I('search','sm')+'<input type="search" id="loop-q" placeholder="Search by address, title, MLS#, person" value="'+esc(ui.lq)+'" data-c="loops-q" aria-label="Search loops"></label>'+
    '<select id="loop-sort" data-c="loops-sort" aria-label="Sort loops">'+[['created','Sort: Creation date'],['updated','Sort: Last updated'],['name','Sort: Name'],['price','Sort: Price'],['closing','Sort: Closing date']].map(o=>'<option value="'+o[0]+'"'+(ui.ls===o[0]?' selected':'')+'>'+o[1]+'</option>').join('')+'</select>'+
    '<button class="btn icon-only" data-a="loops-dir" title="'+(ui.ldir==='asc'?'Oldest first. Click for newest first.':'Newest first. Click for oldest first.')+'" aria-label="Sort direction: '+(ui.ldir==='asc'?'ascending':'descending')+'"><span class="dir'+(ui.ldir==='asc'?' up':'')+'">↓</span></button>'+
    (()=>{const n=(fx.arch!=='hide'?1:0)+fx.types.length+fx.stages.length;return '<button class="btn'+(n?' primary':'')+'" data-a="lf-open" aria-expanded="'+(ui.ldrawer?'true':'false')+'">'+I('filter','sm')+'Filters'+(n?' <b class="badge-n num">'+n+'</b>':'')+'</button>'})()+
    '<div class="seg" role="group" aria-label="View"><button class="'+(ui.lview==='grid'?'on':'')+'" data-a="lview" data-k="grid">Cards</button><button class="'+(ui.lview==='list'?'on':'')+'" data-a="lview" data-k="list">List</button></div></div>'+
    (fx.arch==='only'?'<div class="filter-note">'+I('info','sm')+'Showing archived loops only. <button class="link-btn" data-a="lf-arch" data-k="hide">Show active loops</button></div>':'')+
    (list.length?(ui.lview==='list'?'<div class="panel loop-list">'+list.map(row).join('')+'</div>':'<div class="loop-grid">'+list.map(card).join('')+'</div>'):empty)+'</div>';
}
const LSTAGES=[['0','Pre-listing / pre-offer'],['1','Active / offer submitted'],['2','Under contract'],['3','Sold / closed']];
function savedFilters(){try{return JSON.parse(localStorage.getItem('ekey-lfilters-'+ME.email)||'[]')}catch(e){return[]}}
function storeFilters(a){try{localStorage.setItem('ekey-lfilters-'+ME.email,JSON.stringify(a))}catch(e){}}
function filterDrawer(){const all=myLoops().map(x=>({r:x,l:x.data}));const fx=ui.lfx;const sv=savedFilters();const cnt=f=>all.filter(f).length;
  const cb=(c,k,on,label,n)=>'<label class="chk"><input type="checkbox" class="cb" data-c="'+c+'" data-k="'+k+'"'+(on?' checked':'')+'><span class="grow">'+label+'</span><span class="small muted num">'+n+'</span></label>';
  return '<div class="drawer-scrim" data-a="lf-close"></div><aside class="drawer" role="dialog" aria-label="Filters"><div class="drawer-h"><h3>Filters</h3><button class="x" data-a="lf-close" aria-label="Close filters">×</button></div><div class="drawer-b">'+
    '<section><p class="eyebrow">Saved filters</p>'+(sv.length?'<div class="saved-f">'+sv.map((f,i)=>'<div class="sf-row"><button class="sf" data-a="lf-use" data-k="'+i+'">'+I('filter','sm')+esc(f.name)+'</button><button class="x-btn" data-a="lf-del" data-k="'+i+'" aria-label="Delete saved filter '+esc(f.name)+'">×</button></div>').join('')+'</div>':'<p class="small muted">Set filters below, then save them to use again with one click.</p>')+'<button class="btn sm" data-a="lf-save">'+I('plus','sm')+'Save current filters</button></section>'+
    '<section><p class="eyebrow">Archived loops</p><div class="seg wide" role="group">'+[['hide','Hide'],['only','Only archived'],['all','Show all']].map(o=>'<button class="'+(fx.arch===o[0]?'on':'')+'" data-a="lf-arch" data-k="'+o[0]+'">'+o[1]+'</button>').join('')+'</div></section>'+
    '<section><p class="eyebrow">Loop type</p>'+Object.keys(STATUSES).map(t=>cb('lf-type',t,fx.types.includes(t),t,cnt(x=>(STATUSES[x.l.type]?x.l.type:'Other')===t))).join('')+'</section>'+
    '<section><p class="eyebrow">Loop status</p>'+LSTAGES.map(o=>cb('lf-stage',o[0],fx.stages.includes(o[0]),o[1],cnt(x=>String(stageIdx(x.l))===o[0]))).join('')+'</section>'+
    '</div><div class="drawer-f"><button class="btn ghost" data-a="lf-clear">Clear all</button><button class="btn primary" data-a="lf-close">Show loops</button></div></aside>'}
const EMPTY_ART='<svg class="art" viewBox="0 0 320 170" aria-hidden="true" fill="none" stroke="var(--taupe)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M90 150V92l70-48 70 48v58"/><path d="M76 100 160 40l84 60"/><rect x="146" y="112" width="28" height="38"/><rect x="104" y="106" width="28" height="22"/><rect x="188" y="106" width="28" height="22"/><path d="M200 66V48h12v26"/><path d="M20 150h280"/><circle cx="48" cy="118" r="18"/><path d="M48 136v14"/><circle cx="272" cy="120" r="16"/><path d="M272 136v14"/><ellipse cx="62" cy="40" rx="12" ry="16" stroke="var(--peach)"/><path d="M56 56h12l-2 8h-8z" stroke="var(--peach)"/></svg>';

/* ================= NEW LOOP ================= */
function freshDraft(){const t=kind('loop_template').find(x=>x.data.type==='Listing'&&x.data.enabled!==false);return{step:1,name:'',type:'Listing',template:t?t.id:'',photo:0,upload:null,uploadFile:null}}
function viewNewLoop(){
  const d=ui.draft||(ui.draft=freshDraft());
  const stepEl=(n,lbl)=>'<div class="step'+(d.step===n?' on':d.step>n?' done':'')+'"><span class="n">'+(d.step>n?'✓':n)+'</span><span>'+lbl+'</span></div>';
  let body='';
  if(d.step===1){
    const tpls=kind('loop_template').filter(t=>t.data.type===d.type&&t.data.enabled!==false);
    body='<div class="float"><span>Property address or MLS#</span><input class="big-input" type="text" id="wiz-name" data-c="wiz-name" value="'+esc(d.name)+'" placeholder="e.g. 512 Juniper St, Austin TX or 7781203" autocomplete="off"></div>'+
      '<p class="hint" style="margin:8px 0 24px">Unsure of the property address? Put in your client\'s name for now. You can always change it later.</p>'+
      '<p class="eyebrow" style="margin-bottom:8px">Transaction type</p><div class="type-pick">'+[['Listing','You represent the seller'],['Purchase','You represent the buyer'],['Lease','Rental or lease'],['Other','Anything else']].map(t=>'<button class="type-opt'+(d.type===t[0]?' on':'')+'" data-a="wiz-type" data-k="'+t[0]+'"><b>'+t[0]+'</b><span>'+t[1]+'</span></button>').join('')+'</div>'+
      '<label class="f" style="margin-top:20px">Start from a template<select id="wiz-tpl" data-c="wiz-tpl"><option value="">No template (blank loop)</option>'+tpls.map(t=>'<option value="'+t.id+'"'+(d.template===t.id?' selected':'')+'>'+esc(t.data.name)+'</option>').join('')+'</select><span class="hint">Templates preload folders, documents, people, task lists and review workflows.</span></label>';
  }else if(d.step===2){
    body='<p class="eyebrow" style="margin-bottom:10px">Choose a cover photo</p><div class="photo-pick">'+(d.upload?'<button class="photo-opt'+(d.photo==='upload'?' on':'')+'" data-a="wiz-photo" data-k="upload"><img src="'+d.upload+'" alt="Your uploaded photo"></button>':'')+SCENES.map((_,i)=>'<button class="photo-opt'+(d.photo===i?' on':'')+'" data-a="wiz-photo" data-k="'+i+'" aria-label="Illustration '+(i+1)+'">'+scene(i)+'</button>').join('')+'</div>'+
      '<label class="drop" style="margin-top:16px">'+I('camera')+'<b>Upload a property photo</b><span class="hint">JPG or PNG. Drag a file here or click to browse.</span><input type="file" accept="image/*" id="wiz-file" data-c="wiz-file"></label>';
  }else{
    const t=getR(d.template);const photo=d.photo==='upload'?d.upload:d.photo;
    body='<div class="review-card"><div class="loop-photo">'+photoHTML(photo)+'</div><dl class="kv"><dt>Loop name</dt><dd>'+esc(loopName(d.name))+'</dd><dt>Type</dt><dd>'+esc(d.type)+'</dd><dt>Status</dt><dd>'+esc(STATUSES[d.type][0])+'</dd><dt>Template</dt><dd>'+(t?esc(t.data.name):'Blank loop')+'</dd>'+(t?'<dt>Loads</dt><dd>'+t.data.folders.length+' folders, '+t.data.folders.reduce((a,f)=>a+f.docs.length,0)+' documents, '+t.data.taskLists.length+' task lists</dd>':'')+'</dl></div><p class="hint" style="margin-top:14px">You become the '+(d.type==='Purchase'?'Buying Agent':'Listing Agent')+' on this loop. Everyone on the team sees it the moment you create it.</p>';
  }
  const can=d.step!==1||d.name.trim().length>1;
  return '<div class="wrap"><div class="wizard"><h1>Add a new loop</h1><div class="steps">'+stepEl(1,'Loop name')+'<span class="ln"></span>'+stepEl(2,'Photo')+'<span class="ln"></span>'+stepEl(3,'Finish')+'</div>'+body+
    '<div class="wiz-actions">'+(d.step>1?'<button class="btn ghost" data-a="wiz-back">Back</button>':'<a class="btn ghost" href="#loops" data-a="wiz-cancel">Cancel</a>')+(d.step<3?'<button class="btn primary" data-a="wiz-next" id="wiz-next"'+(can?'':' disabled')+'>Continue</button>':'<button class="btn primary" data-a="wiz-create" id="wiz-create">Create loop</button>')+'</div></div></div>';
}
function loopName(raw){const v=raw.trim();return /^\d{5,10}$/.test(v)?'MLS# '+v:v}
async function createLoop(){
  const d=ui.draft;const t=getR(d.template);const tp=t&&t.data;
  const isMls=/^\d{5,10}$/.test(d.name.trim());
  const id=rid('loop');
  let photo=d.photo==='upload'?d.upload:d.photo;
  if(d.photo==='upload'&&D.mode==='live'&&d.uploadFile){const path='photos/'+id+'.jpg';const blob=await (await fetch(d.upload)).blob();const up=await D.upload(path,new File([blob],'photo.jpg',{type:'image/jpeg'}));if(up.ok){photo=path;signedUrlCache[path]=d.upload}}
  const data={name:loopName(d.name),address:isMls?'':d.name.trim(),mls:isMls?d.name.trim():'',type:d.type,status:STATUSES[d.type][0],photo,template:d.template||null,agent:ME.email,profile:curProfile().id,
    details:{price:'',beds:'',baths:'',sqft:'',year:'',listDate:'',contractDate:'',closeDate:'',commission:'',earnest:''},
    folders:tp?tp.folders.map(f=>({id:rid('f'),name:f.name,workflow:f.workflow||'',docs:f.docs.map(x=>({id:rid('doc'),name:x.name,required:!!x.required,status:'Draft',review:null,route:[],signed:[],signedAt:{},file:null,pages:3,updated:Date.now()}))})):[{id:rid('f'),name:'Documents',workflow:'',docs:[]}],
    people:[{id:rid('p'),pid:'m:'+ME.email,role:d.type==='Purchase'?'Buying Agent':'Listing Agent'}].concat(tp?tp.people.map(p=>({id:rid('p'),pid:p,role:person(p).role||'Other'})):[]),
    tasks:tp?tp.taskLists.flatMap(tid=>{const tl=getR(tid);return tl?tl.data.items.map(it=>({id:rid('t'),title:it.title,due:iso(Number(it.offset)||0),done:false,assignee:ME.email,list:tl.data.name})):[]}):[],
    review:null};
  const rec={id,kind:'loop',data};
  R.set(id,Object.assign({version:1,created_by:ME.email,created_at:new Date().toISOString(),updated_by:ME.email,updated_at:new Date().toISOString()},rec));
  const res=await D.insert(rec);
  if(!res.ok){R.delete(id);toast(friendlyErr(res.error));render();return}
  R.set(id,res.rec);
  await logAct('created','created loop "'+data.name+'"'+(tp?' from '+tp.name:''),{kind:'loop',id},null);
  ui.draft=null;ui.tab='documents';ui.keepTab=true;location.hash='loop-'+id;toast('Loop created');
}

/* ================= LOOP DETAIL ================= */
function viewLoop(id){
  const r=getR(id),l=r.data;
  const sts=STATUSES[l.type]||STATUSES.Other;const si=sts.indexOf(l.status);
  const docs=allDocs(l);const acts=ACT.filter(a=>a.target_id===id);
  const tabs=[['documents','Documents',docs.length],['people','People',l.people.length],['tasks','Tasks',l.tasks.filter(t=>!t.done).length],['details','View details',null],['activity','Activity log',acts.length]];
  const viewers=Object.keys(ONLINE).filter(e=>e!==ME.email&&member(e));
  const hero='<div class="loop-hero"><div class="loop-photo">'+photoHTML(l.photo)+'<label class="photo-change" title="Change photo">'+I('camera','sm')+'<input type="file" accept="image/*" data-c="loop-photo" data-id="'+id+'" id="lp-'+id+'"></label></div><div class="hero-info">'+
    '<a href="#loops" class="small back">'+I('arrow','sm')+'Back to my loops</a>'+
    '<h1>'+esc(l.name)+'</h1>'+
    '<div class="hero-facts num"><span>'+esc(l.type)+'</span>'+(l.details.price?'<span>Price <b>'+money(l.details.price)+'</b></span>':'')+(l.mls?'<span>MLS# <b>'+esc(l.mls)+'</b></span>':'')+(l.details.closeDate?'<span>Closing <b>'+fmtDay(l.details.closeDate)+'</b></span>':'')+'<span>Agent <b>'+esc(memberName(l.agent))+'</b></span></div>'+
    '<div class="status-row"><label class="eyebrow" for="loop-status">Status</label><select class="status-select" id="loop-status" data-c="loop-status" data-id="'+id+'">'+sts.map(s=>'<option'+(s===l.status?' selected':'')+'>'+s+'</option>').join('')+'</select><select class="status-select" data-c="loop-type" data-id="'+id+'" aria-label="Transaction type">'+Object.keys(STATUSES).map(t=>'<option'+(t===l.type?' selected':'')+'>'+t+'</option>').join('')+'</select>'+(()=>{const cur=loopProfile(r);const opts=profileList().filter(x=>x.id!=='team');if(!opts.some(x=>x.id===cur))opts.unshift({id:cur,name:profileName(cur)});return '<select class="status-select" data-c="loop-profile" data-id="'+id+'" aria-label="Profile this loop belongs to" title="Profile this loop belongs to">'+opts.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===cur?' selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select>'})()+'<span class="small muted">Updated by '+esc(memberName(r.updated_by))+' · '+fmtWhen(r.updated_at)+'</span></div>'+
    '<div class="stage-track" aria-hidden="true">'+sts.slice(0,4).map((s,i)=>'<i class="'+(i<=si?(si>=3?'closed':'on'):'')+'" title="'+s+'"></i>').join('')+'</div>'+
    '<div class="hero-actions"><button class="btn primary" data-a="open-share" data-id="'+id+'">'+I('send','sm')+'Share for signature</button><button class="btn" data-a="open-submit" data-id="'+id+'">'+I('review','sm')+'Submit for review</button><button class="btn" data-a="open-add-doc" data-id="'+id+'">'+I('plus','sm')+'Add document</button>'+(viewers.length?'<span class="viewing">'+viewers.slice(0,3).map(e=>ava(memberName(e),24,'on')).join('')+'<span class="small muted">online</span></span>':'')+'</div>'+
    '</div></div>';
  let banner='';
  const rv=l.review;
  if(rv&&rv.state==='submitted'){
    const wf=getR(rv.workflow);const stages=wf?wf.data.stages:[];
    banner='<div class="banner warn">'+I('review')+'<div class="grow"><b>'+esc(rv.stage)+'</b> · '+esc(wf?wf.data.name:'')+' workflow<div class="small">Folders: '+rv.folders.map(esc).join(', ')+(rv.note?' · Note: "'+esc(rv.note)+'"':'')+' · Submitted by '+esc(memberName(rv.by))+' '+fmtWhen(rv.at)+'</div></div>'+
      (canReview()?'<span class="role">Move to stage</span>'+stages.filter(s=>s.name!==rv.stage).map(s=>'<button class="btn sm'+(s.name==='Approved'?' primary':'')+'" data-a="review-stage" data-id="'+id+'" data-k="'+esc(s.name)+'">'+esc(s.name)+'</button>').join(''):'<span class="small muted">Waiting for a reviewer</span>')+'</div>';
  }else if(rv&&rv.state==='returned'){
    banner='<div class="banner bad">'+I('undo')+'<div class="grow"><b>Returned to agent</b> by '+esc(memberName(rv.by))+'<div class="small">"'+esc(rv.note)+'" · Fix the documents and resubmit.</div></div><button class="btn sm" data-a="open-submit" data-id="'+id+'">Resubmit</button></div>';
  }else if(rv&&rv.state==='done'){
    banner='<div class="banner good">'+I('check')+'<div class="grow"><b>'+esc(rv.stage)+'</b> by '+esc(memberName(rv.by))+'<div class="small">'+fmtWhen(rv.at)+'. Approved documents are not resubmitted.</div></div></div>';
  }
  let body='';
  if(ui.tab==='documents')body=loopDocs(id,l);
  if(ui.tab==='people')body=loopPeople(id,l);
  if(ui.tab==='tasks')body=loopTasks(id,l);
  if(ui.tab==='details')body=loopDetails(id,l);
  if(ui.tab==='activity')body='<div class="panel"><div class="panel-body">'+timeline(acts,false)+'</div></div>';
  return '<div class="wrap">'+hero+banner+'<nav class="tabs" aria-label="Loop sections">'+tabs.map(t=>'<a href="#loop-'+id+'" data-a="loop-tab" data-k="'+t[0]+'" class="'+(ui.tab===t[0]?'on':'')+'">'+t[1]+(t[2]!=null?'<span class="count num">'+t[2]+'</span>':'')+'</a>').join('')+'</nav>'+body+'</div>';
}
function loopDocs(id,l){
  const wfName=w=>{const r=getR(w);return r?r.data.name:''};
  const sel=ui.docSel&&ui.docSel.loop===id?ui.docSel.ids:[];
  const underReview=l.review&&l.review.state==='submitted'?l.review.folders:[];
  const bar=sel.length?'<div class="sel-bar"><b class="num">'+sel.length+' selected</b><span class="small">Shared in the order you pick next</span><button class="btn sm primary" data-a="open-share" data-id="'+id+'" data-selected="1">'+I('send','sm')+'Share</button><button class="btn sm ghost" data-a="doc-sel-clear">Clear</button></div>'
    :'<p class="dnd-hint">'+I('move','sm')+'<span>Drag a document by its handle to reorder it or move it to another folder. Drop it on another document to replace that one. Drop PDFs from your computer onto a folder, or onto a document to attach them.</span></p>';
  const folders=l.folders.map(f=>'<div class="folder" data-drop="ldoc" data-replace="1" data-folder="'+f.id+'" data-fd-folder="'+f.id+'"><div class="folder-h"><h3>'+I('folder','sm')+esc(f.name)+' <span class="muted small num">('+f.docs.length+')</span></h3>'+(underReview.includes(f.name)?'<span class="pill r-needs">Submitted for review</span>':'')+(f.workflow?'<span class="tag">'+I('workflow','sm')+esc(wfName(f.workflow))+' review</span>':'')+'<button class="btn sm ghost" data-a="open-add-doc" data-id="'+id+'" data-folder="'+f.id+'">'+I('plus','sm')+'Add document</button></div><div class="folder-docs" data-drop-list>'+
    (f.docs.length?f.docs.map(doc=>{
      const recips=doc.route.map(r=>person(r.pid).name).join(', ');
      const pending=doc.status==='Shared'?doc.route.filter(r=>r.perm!=='View Only'&&!doc.signed.includes(r.pid)):[];
      return '<div class="doc" data-drag="ldoc" data-id="'+doc.id+'" data-folder="'+f.id+'" data-fd-doc="'+doc.id+'"><span class="grip" data-drag-handle tabindex="0" role="button" aria-label="Move '+esc(doc.name)+'. Arrow keys move it up or down."'+'>'+I('grip','sm')+'</span><input type="checkbox" class="cb" data-c="doc-sel" data-loop="'+id+'" data-id="'+doc.id+'"'+(sel.includes(doc.id)?' checked':'')+' aria-label="Select '+esc(doc.name)+'"><span class="doc-ico'+(doc.file?' has-file':' placeholder')+'" title="'+(doc.file?'PDF attached':'Placeholder: drop a PDF on this row to attach it')+'">PDF</span><div style="min-width:0"><button class="doc-name'+(doc.file?'':' ph')+'" data-a="open-doc" data-id="'+id+'" data-doc="'+doc.id+'">'+esc(doc.name)+'</button><div class="doc-sub"><span class="req '+(doc.required?'y':'n')+'">'+(doc.required?'Required':'Optional')+'</span>'+docStatusPill(doc)+reviewPill(doc.review)+(doc.packet?'<span class="tag num">Packet '+doc.packet.pos+' of '+doc.packet.of+'</span>':'')+((doc.fields||[]).length?'<span>'+I('field','sm')+' '+doc.fields.length+' fields</span>':'')+(recips?'<span>· '+esc(recips)+'</span>':'')+'</div></div>'+
      '<div class="doc-actions">'+(pending.length?'<button class="btn sm" data-a="open-doc" data-id="'+id+'" data-doc="'+doc.id+'">'+I('pen','sm')+'Record signature</button>':'')+(doc.status!=='Signed'?'<button class="btn sm" data-a="open-share" data-id="'+id+'" data-doc="'+doc.id+'">'+I('send','sm')+'Share</button>':'')+'<button class="btn sm ghost" data-a="open-doc" data-id="'+id+'" data-doc="'+doc.id+'" aria-label="Open">'+I('eye','sm')+'</button></div></div>'}).join(''):'<p class="folder-empty">Drop documents here. Anything you add is private until shared.</p>')+'</div></div>').join('');
  const prov=(kind('providers')[0]||{data:{map:{}}}).data.map;
  const provHTML=PROVIDER_CATS.filter(p=>prov[p.k]&&getR(prov[p.k])).map(p=>{const c=person(prov[p.k]);return '<div class="prov-mini">'+I(p.icon)+'<b>'+esc(p.k)+'</b><span>'+esc(c.name)+'</span></div>'}).join('');
  return '<div data-loop="'+id+'">'+bar+folders+'</div><form class="add-row boxed" data-f="add-folder" data-id="'+id+'"><input type="text" id="new-folder-'+id+'" name="name" placeholder="New folder name, e.g. Disclosures" required><button class="btn" type="submit">'+I('folder','sm')+'Add folder</button></form>'+
    (provHTML?'<div class="panel" style="margin-top:18px"><div class="section"><div class="section-h"><h3>Local service providers</h3><a class="small" href="#people" data-a="people-view" data-k="providers">Manage my service providers</a></div><div class="prov-mini-grid">'+provHTML+'</div></div></div>':'');
}
function loopPeople(id,l){
  const rows=l.people.map(p=>{const c=person(p.pid);const mine=p.pid==='m:'+ME.email;return '<div class="person">'+ava(c.name)+'<div style="min-width:0"><b>'+esc(c.name)+'</b>'+(c.team?' <span class="tag">eKey team</span>':'')+'<div class="small muted">'+esc(c.company||'')+'</div><div class="small muted">'+esc(c.email||'')+(c.phone?' · '+esc(c.phone):'')+'</div></div>'+
    '<div class="person-act"><select class="status-select" data-c="person-role" data-id="'+id+'" data-p="'+p.id+'" aria-label="Role for '+esc(c.name)+'">'+ROLES.map(r=>'<option'+(r===p.role?' selected':'')+'>'+r+'</option>').join('')+'</select>'+(mine?'':'<button class="btn sm ghost" data-a="remove-person" data-id="'+id+'" data-p="'+p.id+'" aria-label="Remove '+esc(c.name)+'">'+I('trash','sm')+'</button>')+'</div></div>'}).join('');
  return '<div class="panel"><div class="panel-bar"><h2>People</h2><button class="btn sm on-bar" data-a="open-add-participant" data-id="'+id+'">'+I('plus','sm')+'Add person</button></div><div class="panel-body">'+(rows||'<p class="muted">Nobody yet.</p>')+'</div></div>';
}
function taskRow(t,ctx){
  const scope=ctx.loopId||t._ptask;
  return '<div class="task'+(t.done?' done':'')+'"><input type="checkbox" '+(t.done?'checked':'')+' data-c="task-toggle" data-scope="'+scope+'" data-id="'+t.id+'" aria-label="Mark '+esc(t.title)+' complete"><div style="min-width:0"><div class="t-title">'+esc(t.title)+'</div><div class="t-sub">'+(ctx.showLoop&&ctx.loop?'<a href="#loop-'+ctx.loopId+'">'+esc(ctx.loop.name)+'</a>':'')+(t.list&&!ctx.hideList?'<span>'+esc(t.list)+'</span>':'')+(t.assignee?'<span>· '+esc(memberName(t.assignee))+'</span>':'')+(t.done&&t.doneBy?'<span>· done by '+esc(memberName(t.doneBy))+'</span>':'')+'</div></div>'+
    '<div style="display:flex;gap:6px;align-items:center">'+dueChip(t.due,t.done)+'<button class="btn sm ghost" data-a="task-del" data-scope="'+scope+'" data-id="'+t.id+'" aria-label="Delete task">'+I('trash','sm')+'</button></div></div>';
}
function loopTasks(id,l){
  const lists=[...new Set(l.tasks.map(t=>t.list||'Added tasks'))];
  const blocks=lists.map(n=>{const tsk=l.tasks.filter(t=>(t.list||'Added tasks')===n);const dn=tsk.filter(t=>t.done).length;return '<div class="folder"><div class="folder-h"><h3>'+I('list','sm')+esc(n)+'</h3><span class="small muted num">'+dn+' of '+tsk.length+' done</span></div>'+tsk.map(t=>taskRow(t,{loopId:id,hideList:true})).join('')+'</div>'}).join('');
  return (blocks||'<div class="panel"><div class="empty"><h3>No tasks yet</h3><p>Load a task list or add your own.</p></div></div>')+
    '<form class="add-row boxed" data-f="add-loop-task" data-id="'+id+'"><input type="text" name="title" id="lt-title-'+id+'" placeholder="Add a task to this loop" required><input type="date" name="due" id="lt-due-'+id+'" aria-label="Due date"><select name="assignee" id="lt-asg-'+id+'" aria-label="Assign to">'+MEMBERS.map(m=>'<option value="'+esc(m.email)+'"'+(lc(m.email)===ME.email?' selected':'')+'>'+esc(m.display_name)+'</option>').join('')+'</select><button class="btn primary" type="submit">Add task</button></form>'+
    '<div class="add-row boxed"><select id="load-tl-'+id+'" aria-label="Task list template">'+kind('tasklist').map(t=>'<option value="'+t.id+'">'+esc(t.data.name)+' ('+t.data.items.length+')</option>').join('')+'</select><button class="btn" data-a="load-tasklist" data-id="'+id+'">'+I('list','sm')+'Load task list</button></div>';
}
function loopDetails(id,l){
  const x=l.details;
  const f=(k,lbl,type,extra)=>'<label class="f">'+lbl+'<input type="'+(type||'text')+'" id="det-'+k+'" name="'+k+'" value="'+esc(x[k]==null?'':x[k])+'"'+(extra||'')+'></label>';
  return '<form class="panel" data-f="save-details" data-id="'+id+'" data-guard><div class="panel-bar"><h2>Property & transaction details</h2><button class="btn sm on-bar" type="submit">Save details</button></div><div class="panel-body">'+
    '<p class="small muted" style="margin-bottom:16px">These values autofill every document in the loop. Saving logs exactly what changed.</p><p id="stale" class="stale" hidden>Someone just updated this loop. Save or leave the form to see their changes.</p>'+
    '<div class="form-grid"><label class="f full">Loop name<input type="text" id="det-name" name="name" value="'+esc(l.name)+'"></label><label class="f full">Property address<input type="text" id="det-address" name="address" value="'+esc(l.address)+'"></label><label class="f">MLS#<input type="text" id="det-mls" name="mls" value="'+esc(l.mls)+'"></label>'+f('price','Sale / list price (USD)','number',' min="0" step="1000"')+f('beds','Bedrooms','number',' min="0"')+f('baths','Bathrooms','number',' min="0" step="0.5"')+f('sqft','Square feet','number',' min="0"')+f('year','Year built','number',' min="1800" max="2100"')+f('listDate','Listing date','date')+f('contractDate','Contract (effective) date','date')+f('closeDate','Closing date','date')+f('earnest','Earnest money (USD)','number',' min="0"')+f('commission','Commission (%)','number',' min="0" step="0.25"')+'</div></div></form>';
}
function timeline(acts,showLoop){
  if(!acts.length)return '<p class="muted">No activity yet.</p>';
  const ic={created:'loops',signed:'pen',shared:'send',status:'tag',doc:'doc',review:'review',people:'people',task:'tasks',login:'lock',logout:'logout',member:'team',deleted:'trash',updated:'pen',details:'info',template:'templates'};
  const kc={signed:'k-sign',review:'k-review',people:'k-people',login:'k-login',logout:'k-login',member:'k-people',deleted:'k-del'};
  return '<div class="timeline">'+acts.slice(0,400).map(a=>{const l=a.target_kind==='loop'&&getR(a.target_id);const ch=(a.changes||[]).filter(c=>c.from!==c.to);
    return '<div class="ev"><span class="ic '+(kc[a.action]||'')+'">'+I(ic[a.action]||'activity','sm')+'</span><div style="min-width:0"><b>'+esc(memberName(a.actor))+'</b> '+esc(a.summary)+(showLoop&&l?'<div class="ev-loop"><a href="#loop-'+a.target_id+'">'+esc(l.data.name)+'</a></div>':'')+
      (ch.length?'<details class="changes"><summary>'+ch.length+' change'+(ch.length>1?'s':'')+'</summary><ul>'+ch.slice(0,20).map(c=>'<li><span class="path">'+esc(c.path||'item')+'</span> '+(c.from!=null?'<del>'+esc(c.from)+'</del>':'')+(c.from!=null&&c.to!=null?' → ':'')+(c.to!=null?'<ins>'+esc(c.to)+'</ins>':'')+'</li>').join('')+'</ul></details>':'')+
      '</div><time title="'+esc(fmtFull(a.at))+'">'+fmtWhen(a.at)+'</time></div>'}).join('')+'</div>';
}

/* ================= TASKS ================= */
function viewTasks(){
  const lt=myLoops().flatMap(r=>r.data.tasks.map(t=>({t,l:r.data,id:r.id})));
  const mine=kind('ptask').filter(p=>lc(p.data.owner)===ME.email);
  const V={assigned:{label:'Assigned to me',items:lt.filter(x=>lc(x.t.assignee)===ME.email&&!x.t.done)},upcoming:{label:'Upcoming',items:lt.filter(x=>!x.t.done&&(!x.t.due||daysUntil(x.t.due)>=0))},overdue:{label:'Overdue',items:lt.filter(x=>!x.t.done&&x.t.due&&daysUntil(x.t.due)<0)},completed:{label:'Completed',items:lt.filter(x=>x.t.done)},all:{label:'All tasks',items:lt}};
  const v=ui.tv;
  const nav='<nav class="sidenav" aria-label="Task views"><button class="'+(v==='personal'?'on':'')+'" data-a="tasks-view" data-k="personal">Personal tasks <span class="count num">'+mine.filter(p=>!p.data.done).length+'</span></button><div class="grp">Loop tasks</div>'+Object.keys(V).map(k=>'<button class="sub '+(v===k?'on':'')+'" data-a="tasks-view" data-k="'+k+'">'+V[k].label+' <span class="count num">'+V[k].items.length+'</span></button>').join('')+'</nav>';
  let panel;
  if(v==='personal'){
    const ps=mine.slice().sort((a,b)=>(a.data.done-b.data.done)||(a.data.due||'9').localeCompare(b.data.due||'9'));
    panel='<div class="panel"><div class="panel-bar"><h2>Personal tasks</h2><span class="small" style="color:#fff">Only you see these</span></div><form class="add-row" data-f="add-ptask"><input type="text" name="title" id="pt-title" placeholder="What do you need to do?" required><input type="date" name="due" id="pt-due" aria-label="Due date" value="'+todayIso()+'"><button class="btn primary" type="submit">'+I('plus','sm')+'Add</button></form>'+(ps.length?ps.map(p=>taskRow(Object.assign({},p.data,{id:p.id,_ptask:'ptask'}),{})).join(''):'<p class="muted" style="padding:16px">No personal tasks.</p>')+'</div>';
  }else{
    const items=(V[v]||V.assigned).items.slice().sort((a,b)=>(a.t.done-b.t.done)||(a.t.due||'9').localeCompare(b.t.due||'9'));
    panel='<div class="panel"><div class="panel-bar"><h2>'+(V[v]||V.assigned).label+'</h2><span class="small num" style="color:#fff">'+items.length+' tasks</span></div>'+(items.length?items.map(x=>taskRow(x.t,{loopId:x.id,loop:x.l,showLoop:true})).join(''):'<p class="muted" style="padding:16px">No tasks match your criteria.</p>')+'</div>';
  }
  return '<div class="wrap">'+pageHead('Tasks','<span class="prof-sub">'+esc(curProfile().name)+'</span> Stay on top of it all.')+'<div class="split">'+nav+panel+'</div></div>';
}

/* ================= PEOPLE ================= */
function viewPeople(){
  const v=ui.pv;const contacts=kind('contact');
  const nav='<nav class="sidenav" aria-label="People views"><button class="'+(v==='providers'?'on':'')+'" data-a="people-view" data-k="providers">Trusted service providers</button><button class="'+(v==='contacts'?'on':'')+'" data-a="people-view" data-k="contacts">Contacts <span class="count num">'+contacts.length+'</span></button><button class="'+(v==='team'?'on':'')+'" data-a="people-view" data-k="team">eKey team <span class="count num">'+MEMBERS.length+'</span></button></nav>';
  let panel;
  if(v==='providers'){
    const pr=kind('providers')[0];const map=pr?pr.data.map:{};
    panel='<div class="panel"><div class="panel-bar"><h2>Trusted service providers</h2></div><div class="panel-body"><p style="margin-bottom:16px;color:var(--ink-2)">Close more deals by making your trusted lenders, attorneys and other service providers immediately accessible to your clients in their loops.</p><div class="prov-grid">'+
      PROVIDER_CATS.map(p=>{const c=map[p.k]&&getR(map[p.k])&&person(map[p.k]);return '<button class="prov'+(c?' set':'')+'" data-a="open-provider" data-k="'+esc(p.k)+'">'+I(p.icon)+(c?'<b>'+esc(p.k)+'</b><span class="who-set">'+esc(c.name)+'</span>'+(c.company&&c.company!==c.name?'<span class="co">'+esc(c.company)+'</span>':'')+'<span class="co">Change</span>':'<b>Set up<br>'+esc(p.k)+'</b>')+'</button>'}).join('')+'</div></div></div>';
  }else if(v==='contacts'){
    const q=lc(ui.pq.trim());
    const list=contacts.filter(c=>!q||lc(c.data.name+' '+c.data.email+' '+c.data.role+' '+(c.data.company||'')).includes(q)).sort((a,b)=>a.data.name.localeCompare(b.data.name));
    panel='<div class="panel"><div class="panel-bar"><label class="search">'+I('search','sm')+'<input type="search" id="people-q" placeholder="Search" value="'+esc(ui.pq)+'" data-c="people-q" aria-label="Search contacts"></label><button class="btn sm on-bar dark" data-a="open-person">'+I('plus','sm')+'Add person</button></div>'+
      (list.length?'<div class="table-scroll"><table class="list"><thead><tr><th>Name</th><th>Role</th><th>Email</th><th>Phone</th><th>Company</th><th>Last change</th></tr></thead><tbody>'+list.map(c=>'<tr data-a="open-person" data-id="'+c.id+'" tabindex="0"><td><span class="who">'+ava(c.data.name)+esc(c.data.name)+'</span></td><td>'+esc(c.data.role)+'</td><td>'+esc(c.data.email)+'</td><td class="num">'+esc(c.data.phone||'')+'</td><td>'+esc(c.data.company||'')+'</td><td class="small muted">'+esc(memberName(c.updated_by))+', '+fmtWhen(c.updated_at)+'</td></tr>').join('')+'</tbody></table></div>':'<p class="muted" style="padding:16px">No contacts match.</p>')+'</div>';
  }else{
    panel=teamPanel(false);
  }
  return '<div class="wrap">'+pageHead('People','Build your network.')+'<div class="split">'+nav+panel+'</div></div>';
}
function profilesPanel(){
  const ps=kind('profile').slice().sort((a,b)=>a.data.name.localeCompare(b.data.name));const ms=MEMBERS.slice().sort((a,b)=>a.display_name.localeCompare(b.display_name));
  return '<h2 style="margin:26px 0 6px">Profiles</h2><p class="muted small" style="margin:0 0 12px">A profile is a separate set of loops, for example an agent you work for. Tick who can switch to it. Admins can open every profile, and the team profile shows every loop.</p>'+
    '<div class="panel"><div class="table-scroll"><table class="list static prof-table"><thead><tr><th>Profile</th><th>Title</th><th>Loops</th>'+ms.map(m=>'<th class="c" title="'+esc(m.email)+'">'+esc(m.display_name.split(' ')[0])+'</th>').join('')+'<th></th></tr></thead><tbody>'+
    (ps.length?ps.map(r=>{const acc=(r.data.access||[]).map(lc);return '<tr><td><span class="who">'+ava(r.data.name,28)+'<input type="text" class="inline-in" data-c="prof-name" data-id="'+r.id+'" value="'+esc(r.data.name)+'" aria-label="Profile name"></span></td><td><input type="text" class="inline-in" data-c="prof-title" data-id="'+r.id+'" value="'+esc(r.data.title||'')+'" placeholder="Agent" aria-label="Title" style="width:110px"></td><td class="num">'+loops().filter(x=>x.data.profile===r.id).length+'</td>'+
      ms.map(m=>{const ad=m.role==='admin';return '<td class="c"><input type="checkbox" class="cb" data-c="prof-access" data-id="'+r.id+'" data-email="'+esc(lc(m.email))+'"'+(ad||acc.includes(lc(m.email))?' checked':'')+(ad?' disabled title="Admins can open every profile"':'')+' aria-label="'+esc(m.display_name)+' can use '+esc(r.data.name)+'"></td>'}).join('')+
      '<td><button class="btn sm ghost" data-a="prof-del" data-id="'+r.id+'" aria-label="Remove '+esc(r.data.name)+'">'+I('trash','sm')+'</button></td></tr>'}).join(''):'<tr><td colspan="'+(ms.length+4)+'" class="muted small">No agent profiles yet. Add one below, for example Miss Harriott.</td></tr>')+
    '</tbody></table></div><form class="add-row prof-add" data-f="add-profile"><input type="text" name="name" placeholder="Profile name, e.g. Harriott Expose" required aria-label="Profile name"><input type="text" name="title" placeholder="Title, e.g. Agent" aria-label="Title" style="flex:0 1 160px"><details class="acc-pick"><summary>Who can use it</summary><div>'+ms.filter(m=>m.role!=='admin').map(m=>'<label class="chk"><input type="checkbox" class="cb" name="acc-'+esc(lc(m.email))+'"><span>'+esc(m.display_name)+'</span></label>').join('')+'<p class="small muted">Admins always can.</p></div></details><button class="btn primary" type="submit">'+I('plus','sm')+'Add profile</button></form></div>'}
function teamPanel(full){
  const online=new Set(Object.keys(ONLINE));
  const lastLogin=e=>{const a=ACT.find(x=>lc(x.actor)===lc(e)&&x.action==='login');return a?fmtWhen(a.at):'Not yet'};
  return '<div class="panel"><div class="panel-bar"><h2>eKey team logins</h2>'+(isAdmin()&&!full?'<a class="btn sm on-bar" href="#team">Manage team</a>':'')+'</div><div class="table-scroll"><table class="list static"><thead><tr><th>Name</th><th>Email</th><th>Access</th><th>Reviewer</th><th>Last sign-in</th>'+(full?'<th></th>':'')+'</tr></thead><tbody>'+
    MEMBERS.slice().sort((a,b)=>(a.role===b.role?a.display_name.localeCompare(b.display_name):a.role==='admin'?-1:1)).map(m=>{const me=lc(m.email)===ME.email;return '<tr><td><span class="who">'+ava(m.display_name,30,online.has(lc(m.email))?'on':'')+(full&&isAdmin()?'<input type="text" class="inline-in" value="'+esc(m.display_name)+'" data-c="mem-name" data-email="'+esc(m.email)+'" aria-label="Display name">':esc(m.display_name))+(me?' <span class="tag">You</span>':'')+'</span></td><td>'+esc(m.email)+'</td>'+
      '<td>'+(full&&isAdmin()&&!me?'<select class="status-select" data-c="mem-role" data-email="'+esc(m.email)+'"><option value="admin"'+(m.role==='admin'?' selected':'')+'>Admin</option><option value="member"'+(m.role==='member'?' selected':'')+'>Team member</option></select>':'<span class="pill '+(m.role==='admin'?'s-active':'s-pre')+' nodot">'+(m.role==='admin'?'Admin':'Team member')+'</span>')+'</td>'+
      '<td>'+(full&&isAdmin()?'<input type="checkbox" class="cb" data-c="mem-review" data-email="'+esc(m.email)+'"'+(m.can_review||m.role==='admin'?' checked':'')+(m.role==='admin'?' disabled':'')+' aria-label="Can review">':(m.can_review||m.role==='admin'?'Yes':'No'))+'</td><td class="small muted">'+lastLogin(m.email)+'</td>'+
      (full?'<td>'+(isAdmin()&&!me?'<button class="btn sm ghost" data-a="mem-remove" data-email="'+esc(m.email)+'" aria-label="Remove">'+I('trash','sm')+'</button>':'')+'</td>':'')+'</tr>'}).join('')+'</tbody></table></div>'+
    (full&&isAdmin()?'<form class="add-row" data-f="add-member"><input type="email" name="email" id="nm-email" placeholder="New login email" required><input type="text" name="name" id="nm-name" placeholder="Display name" required style="flex:0 1 200px"><select name="role" id="nm-role"><option value="member">Team member</option><option value="admin">Admin</option></select><button class="btn primary" type="submit">Add to team</button></form><p class="small muted" style="padding:0 16px 16px">'+(D.mode==='live'?'After adding someone here, create their login in Supabase (Authentication › Users › Add user) with the same email.':'In the live version, new people also get a login created in Supabase.')+'</p>':'')+'</div>';
}
function viewTeam(){
  if(!isAdmin())return '<div class="wrap">'+pageHead('Team','Only admins can manage the team.')+teamPanel(false)+'</div>';
  const logins=ACT.filter(a=>a.action==='login'||a.action==='logout'||a.action==='member').slice(0,60);
  return '<div class="wrap">'+pageHead('Team & logins','Who can sign in, what they can do, and every sign-in and permission change.')+teamPanel(true)+profilesPanel()+'<h2 style="margin:26px 0 12px">Sign-ins and permission changes</h2><div class="panel"><div class="panel-body">'+timeline(logins,false)+'</div></div></div>';
}

/* ================= TEMPLATES ================= */
function viewTemplates(){
  const lt=kind('loop_template'),wf=kind('workflow'),folders=kind('doc_folder');
  if(!/^(lt|df|wf):/.test(ui.tpl)&&ui.tpl!=='tasks'&&ui.tpl!=='clauses'||(/^(lt|df|wf):/.test(ui.tpl)&&!getR(ui.tpl.slice(3)))){ui.tpl=lt[0]?'lt:'+lt[0].id:(wf[0]?'wf:'+wf[0].id:'loops')}
  const v=ui.tpl;
  const ro=!isAdmin();
  const nav='<nav class="sidenav" aria-label="Template types"><div class="grp">Loops</div>'+lt.map(t=>'<button class="sub '+(v==='lt:'+t.id?'on':'')+'" data-a="tpl-view" data-k="lt:'+t.id+'">'+esc(t.data.name)+(t.data.enabled===false?' <span class="count">Off</span>':'')+'</button>').join('')+
    '<div class="grp">Documents</div>'+folders.sort((a,b)=>(b.data.system?1:0)-(a.data.system?1:0)).map(f=>'<button class="sub '+(v==='df:'+f.id?'on':'')+'" data-a="tpl-view" data-k="df:'+f.id+'" data-drop="libdoc" data-folder="'+f.id+'" data-no-line="1">'+esc(f.data.name)+' <span class="count num">'+kind('doc').filter(d=>d.data.folder===f.id).length+'</span></button>').join('')+
    '<button class="'+(v==='tasks'?'on':'')+'" data-a="tpl-view" data-k="tasks">Tasks</button><button class="'+(v==='clauses'?'on':'')+'" data-a="tpl-view" data-k="clauses">Clauses</button><div class="grp">Workflows</div>'+wf.map(w=>'<button class="sub '+(v==='wf:'+w.id?'on':'')+'" data-a="tpl-view" data-k="wf:'+w.id+'">'+esc(w.data.name)+'</button>').join('')+'</nav>';
  let panel='';
  const roNote=ro?'<div class="demo-note" style="margin:12px 16px 0">'+I('lock','sm')+'<span>Only admins can change templates. You can use them when you create a loop.</span></div>':'';
  if(v.startsWith('lt:')&&getR(v.slice(3))){
    const r=getR(v.slice(3)),t=r.data,id=r.id;
    panel='<div class="panel"><div class="panel-bar"><h2>'+esc(t.name)+' <span class="small" style="opacity:.85;font-weight:500">· '+esc(t.type)+'</span></h2>'+(ro?'':'<button class="btn sm on-bar" data-a="new-tpl">'+I('plus','sm')+'New loop template</button>')+'</div>'+roNote+
      (t.enabled===false?'<div class="banner bad" style="margin:12px 16px 0"><div class="grow">This loop template is disabled. When you are ready, enable it.</div>'+(ro?'':'<button class="btn sm" data-a="tpl-enable" data-id="'+id+'">Enable</button>')+'</div>':'')+
      '<div class="section"><div class="section-h"><h3>Folders & documents</h3></div>'+t.folders.map(f=>'<div class="tpl-folder"'+(ro?'':' data-drop="tdoc" data-tpl="'+id+'" data-f="'+f.id+'"')+'><div class="tpl-folder-h">'+I('folder','sm')+'<b>'+esc(f.name)+'</b><select class="status-select" data-c="tpl-folder-wf" data-id="'+id+'" data-f="'+f.id+'"'+(ro?' disabled':'')+' aria-label="Review workflow"><option value="">No review workflow</option>'+wf.map(w=>'<option value="'+w.id+'"'+(f.workflow===w.id?' selected':'')+'>'+esc(w.data.name)+' review</option>').join('')+'</select>'+(ro?'':'<button class="btn sm ghost" data-a="tpl-rm-folder" data-id="'+id+'" data-f="'+f.id+'" aria-label="Remove folder">'+I('trash','sm')+'</button>')+'</div>'+
        '<div data-drop-list>'+(f.docs.length?'':'<p class="folder-empty">'+(ro?'No documents.':'Drag documents here.')+'</p>')+f.docs.map(d=>'<div class="tpl-doc"'+(ro?'':' data-drag="tdoc" data-id="'+d.id+'" data-f="'+f.id+'"')+'>'+(ro?'':'<span class="grip" data-drag-handle tabindex="0" role="button" aria-label="Move '+esc(d.name)+'">'+I('grip','sm')+'</span>')+I('doc','sm')+'<span class="grow">'+esc(d.name)+'</span><button class="req-btn '+(d.required?'y':'n')+'" data-a="tpl-doc-req" data-id="'+id+'" data-f="'+f.id+'" data-d="'+d.id+'"'+(ro?' disabled':'')+'>'+(d.required?'Required':'Optional')+'</button>'+(ro?'':'<button class="btn sm ghost" data-a="tpl-rm-doc" data-id="'+id+'" data-f="'+f.id+'" data-d="'+d.id+'" aria-label="Remove">×</button>')+'</div>').join('')+'</div>'+
        (ro?'':'<select class="status-select add-sel" data-c="tpl-add-doc" data-id="'+id+'" data-f="'+f.id+'" aria-label="Add document"><option value="">+ Add document</option>'+kind('doc').map(l=>'<option>'+esc(l.data.name)+'</option>').join('')+'</select>')+'</div>').join('')+
        (ro?'':'<form class="add-row boxed" data-f="tpl-add-folder" data-id="'+id+'"><input type="text" name="name" id="tpl-folder-'+id+'" placeholder="Folder name" required><button class="btn" type="submit">Add folder</button></form>')+'</div>'+
      '<div class="section"><div class="section-h"><h3>People</h3>'+(ro?'':'<select class="status-select" data-c="tpl-add-person" data-id="'+id+'" aria-label="Add people"><option value="">+ Add people</option>'+MEMBERS.filter(m=>!t.people.includes('m:'+m.email)).map(m=>'<option value="m:'+esc(m.email)+'">'+esc(m.display_name)+' (team)</option>').join('')+kind('contact').filter(c=>!t.people.includes(c.id)).map(c=>'<option value="'+c.id+'">'+esc(c.data.name)+' ('+esc(c.data.role)+')</option>').join('')+'</select>')+'</div>'+
        (t.people.length?t.people.map(pid=>{const c=person(pid);return '<div class="person">'+ava(c.name,32)+'<div><b>'+esc(c.name)+'</b><div class="small muted">Added to every loop from this template</div></div>'+(ro?'':'<button class="btn sm ghost" data-a="tpl-rm-person" data-id="'+id+'" data-p="'+esc(pid)+'" aria-label="Remove">'+I('trash','sm')+'</button>')+'</div>'}).join(''):'<p class="small muted">Nobody is added automatically.</p>')+'</div>'+
      '<div class="section"><div class="section-h"><h3>Tasks</h3>'+(ro?'':'<select class="status-select" data-c="tpl-add-tl" data-id="'+id+'" aria-label="Add task list"><option value="">+ Add task list</option>'+kind('tasklist').filter(l=>!t.taskLists.includes(l.id)).map(l=>'<option value="'+l.id+'">'+esc(l.data.name)+'</option>').join('')+'</select>')+'</div><div class="chips">'+
        (t.taskLists.length?t.taskLists.map(tid=>{const l=getR(tid);return l?'<span class="role-chip">'+I('list','sm')+esc(l.data.name)+' · '+l.data.items.length+(ro?'':'<button data-a="tpl-rm-tl" data-id="'+id+'" data-k="'+tid+'" aria-label="Remove">×</button>')+'</span>':''}).join(''):'<span class="small muted">No task lists.</span>')+'</div></div>'+
      '<div class="section"><div class="section-h"><h3>Roles</h3>'+(ro?'':'<select class="status-select" data-c="tpl-add-role" data-id="'+id+'" aria-label="Add role"><option value="">+ Add role</option>'+ROLES.filter(x=>!t.roles.includes(x)).map(x=>'<option>'+x+'</option>').join('')+'</select>')+'</div><div class="chips">'+t.roles.map(x=>'<span class="role-chip">'+I('user','sm')+esc(x)+(ro?'':'<button data-a="tpl-rm-role" data-id="'+id+'" data-k="'+esc(x)+'" aria-label="Remove">×</button>')+'</span>').join('')+'</div></div>'+
      '<div class="section actions-row"><button class="btn primary" data-a="loop-from-tpl" data-id="'+id+'">'+I('plus','sm')+'Start a loop from this template</button>'+(ro?'':'<button class="btn" data-a="tpl-toggle" data-id="'+id+'">'+(t.enabled===false?'Enable':'Disable')+' template</button><button class="btn danger" data-a="tpl-delete" data-id="'+id+'">'+I('trash','sm')+'Delete</button>')+'</div></div>';
  }else if(v.startsWith('df:')&&getR(v.slice(3))){
    const fr=getR(v.slice(3));const list=kind('doc').filter(d=>d.data.folder===fr.id).sort((a,b)=>a.data.name.localeCompare(b.data.name));
    panel='<div class="panel"><div class="panel-bar"><h2>'+esc(fr.data.name)+'</h2>'+(ro?'':'<button class="btn sm on-bar" data-a="new-doc-folder">'+I('plus','sm')+'New folder</button>')+'</div><div class="panel-body">'+
      '<div class="tile-grid" style="margin-bottom:18px"><button class="tile" data-a="lib-add-name" data-f="'+fr.id+'">'+I('templates')+'<b>Templates</b><span>Add a document name your loops can use. Attach the PDF later.</span></button><label class="tile">'+I('upload')+'<b>Drag &amp; drop files here</b><span>or click to browse. PDFs land in this folder of the shared library.</span><input type="file" accept="application/pdf,.pdf" multiple data-c="lib-upload" data-f="'+fr.id+'" id="lib-file"></label></div>'+
      '<p class="dnd-hint">'+I('move','sm')+'<span>Drag a document onto a folder on the left to move it there.</span></p><div class="row-list">'+(list.length?list.map(x=>'<div class="row" data-drag="libdoc" data-id="'+x.id+'"><span class="grip" data-drag-handle tabindex="-1" aria-hidden="true">'+I('grip','sm')+'</span><span class="doc-ico'+(x.data.file?' has-file':'')+'">PDF</span><div class="grow"><button class="lib-name" data-a="lib-open" data-id="'+x.id+'">'+esc(x.data.name)+'</button><div class="small muted">'+esc(x.data.provider||'eKey Real Estate')+' · '+(x.data.file?'PDF attached':'No PDF yet')+(x.created_by?' · added by '+esc(memberName(x.created_by)):'')+'</div></div><button class="req-btn '+(x.data.required?'y':'n')+'" data-a="lib-req" data-id="'+x.id+'">'+(x.data.required?'Required':'Optional')+'</button>'+'<button class="btn sm ghost" data-a="lib-open" data-id="'+x.id+'" aria-label="Open '+esc(x.data.name)+'" title="Open and edit">'+I('eye','sm')+'</button>'+'<button class="btn sm" data-a="lib-to-loop" data-id="'+x.id+'">Add to a loop</button>'+(isAdmin()?'<button class="btn sm ghost" data-a="lib-del" data-id="'+x.id+'" aria-label="Delete">'+I('trash','sm')+'</button>':'')+'</div>').join(''):'<p class="muted">Nothing here yet.</p>')+'</div></div></div>';
  }else if(v==='tasks'){
    const tl=kind('tasklist');
    panel='<div class="panel"><div class="panel-bar"><h2>Task lists</h2></div>'+roNote+tl.map(r=>'<div class="section"><div class="section-h"><h3>'+esc(r.data.name)+'</h3>'+(ro?'':'<button class="btn sm ghost" data-a="tl-del" data-id="'+r.id+'" aria-label="Delete list">'+I('trash','sm')+'</button>')+'</div><div class="row-list">'+
      r.data.items.map(it=>'<div class="row"><span class="tag num">Day '+esc(it.offset)+'</span><span class="grow">'+esc(it.title)+'</span>'+(ro?'':'<button class="btn sm ghost" data-a="tl-rm-item" data-id="'+r.id+'" data-k="'+it.id+'" aria-label="Remove">×</button>')+'</div>').join('')+'</div>'+
      (ro?'':'<form class="add-row boxed" style="margin-top:8px" data-f="tl-add-item" data-id="'+r.id+'"><input type="text" name="title" id="tl-item-'+r.id+'" placeholder="Task" required><input type="number" name="offset" id="tl-off-'+r.id+'" placeholder="Days after start" min="0" style="flex:0 1 150px;width:auto" aria-label="Days after loop start"><button class="btn" type="submit">Add</button></form>')+'</div>').join('')+
      (ro?'':'<form class="add-row" data-f="tl-new"><input type="text" name="name" id="tl-new-name" placeholder="New task list name, e.g. Short sale checklist" required><button class="btn primary" type="submit">'+I('plus','sm')+'Create task list</button></form>')+'</div>';
  }else if(v==='clauses'){
    panel='<div class="panel"><div class="panel-bar"><h2>Clauses</h2></div>'+roNote+'<div class="panel-body"><div class="clause-list">'+kind('clause').map(c=>'<div class="clause"><div style="display:flex;align-items:center;gap:8px"><h3 style="margin-right:auto">'+esc(c.data.title)+'</h3><button class="btn sm" data-a="clause-copy" data-id="'+c.id+'">'+I('copy','sm')+'Copy</button>'+(ro?'':'<button class="btn sm ghost" data-a="clause-del" data-id="'+c.id+'" aria-label="Delete">'+I('trash','sm')+'</button>')+'</div><p id="clause-'+c.id+'">'+esc(c.data.body)+'</p></div>').join('')+'</div>'+
      (ro?'':'<form style="margin-top:18px;display:flex;flex-direction:column;gap:10px" data-f="clause-new" data-guard><label class="f">New clause title<input type="text" name="title" id="cl-title" required></label><label class="f">Clause text<textarea name="body" id="cl-body" required></textarea></label><div><button class="btn primary" type="submit">Save clause</button></div></form>')+'</div></div>';
  }else if(v.startsWith('wf:')&&getR(v.slice(3))){
    const r=getR(v.slice(3)),w=r.data,id=r.id;
    const notifyLabel=n=>n==='admins'?'Immediate admins':n==='reviewers'?'Reviewers':n==='agent'?'Loop agent':n==='none'?'No one':memberName(n);
    panel='<div class="panel"><div class="panel-bar"><h2>'+esc(w.name)+' workflow</h2>'+(ro?'':'<button class="btn sm on-bar" data-a="new-wf">'+I('plus','sm')+'New workflow</button>')+'</div>'+roNote+'<div class="section"><div class="section-h"><h3>Stages</h3>'+(ro?'':'<button class="link-btn" data-a="wf-add-stage" data-id="'+id+'">Add stage</button>')+'</div><p class="small muted" style="margin-bottom:12px">When someone submits a folder for review, it enters the default stage. Reviewers move it between stages, and the people you pick are notified at each one.</p>'+
      w.stages.map(s=>'<div class="wf-stage"><div class="grow"><b>'+esc(s.name)+'</b>'+(s.isDefault?' <span class="tag">Default</span>':'')+'<div class="small muted">'+(s.resubmit?'On submit, change status to "'+esc(s.resubmit)+'" · ':'')+'Notifies: '+(s.notify&&s.notify.length?s.notify.map(notifyLabel).map(esc).join(', '):'No one')+'</div></div>'+
        (ro?'':'<div class="wf-actions"><button class="btn sm ghost" data-a="wf-rename" data-id="'+id+'" data-k="'+s.id+'">Rename</button>'+(s.isDefault?'':'<button class="btn sm ghost" data-a="wf-default" data-id="'+id+'" data-k="'+s.id+'">Set as default</button>')+'<button class="btn sm ghost" data-a="wf-resubmit" data-id="'+id+'" data-k="'+s.id+'">Resubmit logic</button><button class="btn sm ghost" data-a="wf-notify" data-id="'+id+'" data-k="'+s.id+'">Notifications</button>'+(s.isDefault?'':'<button class="btn sm ghost" data-a="wf-rm-stage" data-id="'+id+'" data-k="'+s.id+'" aria-label="Remove">'+I('trash','sm')+'</button>')+'</div>')+'</div>').join('')+'</div></div>';
  }else{
    panel='<div class="panel"><div class="empty"><h3>No templates yet</h3><p>'+(isAdmin()?'Load the starter set to begin, then edit it to match your brokerage.':'Ask an admin to set up templates.')+'</p>'+(isAdmin()?'<button class="btn primary" data-a="load-starter">Load starter templates</button>':'')+'</div></div>';
  }
  return '<div class="wrap">'+pageHead('Templates','Upload files to the shared library, and set up loop templates, task lists, clauses and review workflows.')+'<div class="split">'+nav+panel+'</div></div>';
}

/* ================= REPORTS ================= */
/* ---- monthly stacked charts (Total Sales / Loops) ---- */
const RSERIES=[['done','Complete'],['uc','Under contract'],['start','Starting'],['fell','Fell through']];
function loopOutcome(r){const l=r.data;const si=stageIdx(l);const d=l.details||{};const mon=v=>v?String(v).slice(0,7):isoOf(ts(r.created_at)).slice(0,7);
  if(si===3)return{k:'done',m:mon(d.closeDate||r.updated_at)};
  if(si===2)return{k:'uc',m:mon(d.contractDate||r.created_at)};
  if(si===4){const ps=l.prevStatus||'';const pi=(STATUSES[l.type]||STATUSES.Other).indexOf(ps);if(pi===3||d.closeDate&&d.closeDate<=todayIso())return{k:'done',m:mon(d.closeDate||r.updated_at)};return{k:'fell',m:isoOf(ts(r.updated_at)).slice(0,7)}}
  return{k:'start',m:mon(r.created_at)}}
function reportMonths(tf){const now=new Date();const y=now.getFullYear(),mo=now.getMonth();const out=[];
  if(tf==='prev'){for(let i=0;i<12;i++)out.push((y-1)+'-'+String(i+1).padStart(2,'0'))}
  else if(tf==='12m'){for(let i=11;i>=0;i--){const d=new Date(y,mo-i,1);out.push(d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0'))}}
  else{for(let i=0;i<=mo;i++)out.push(y+'-'+String(i+1).padStart(2,'0'))}
  return out}
function stackChart(id,title,months,rows,fmt,fmtAxis){
  const narrow=innerWidth<640;const W=narrow?360:640,H=narrow?220:250,L=narrow?44:56,R=6,T=12,B=26;const pw=W-L-R,ph=H-T-B;
  const totals=months.map(m=>RSERIES.reduce((s,[k])=>s+(rows[m]&&rows[m][k]||0),0));const grand=totals.reduce((a,b)=>a+b,0);
  const rawMax=Math.max(1,...totals);const pow=Math.pow(10,Math.floor(Math.log10(rawMax)));const step=[1,2,2.5,5,10].map(x=>x*pow).find(x=>rawMax/x<=4)||pow*10;const max=Math.ceil(rawMax/step)*step;
  const bw=Math.min(34,pw/months.length*0.62);const gap=pw/months.length;
  let g='';for(let v=0;v<=max+1e-9;v+=step){const y=T+ph-(v/max)*ph;g+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y+'" y2="'+y+'" class="vg"/><text x="'+(L-8)+'" y="'+(y+4)+'" class="vt" text-anchor="end">'+esc(fmtAxis(v))+'</text>'}
  let bars='';months.forEach((m,i)=>{const cx=L+gap*i+gap/2;let y0=T+ph;const segs=RSERIES.filter(([k])=>rows[m]&&rows[m][k]);
    segs.forEach(([k],j)=>{const v=rows[m][k];const h=v/max*ph;const top=j===segs.length-1;const y=y0-h;const hh=Math.max(0,h-(top?0:2));
      if(top&&hh>4){const r=Math.min(4,bw/2,hh);bars+='<path class="vs s-'+k+'" d="M'+(cx-bw/2)+','+(y0)+'V'+(y+r)+'Q'+(cx-bw/2)+','+y+' '+(cx-bw/2+r)+','+y+'H'+(cx+bw/2-r)+'Q'+(cx+bw/2)+','+y+' '+(cx+bw/2)+','+(y+r)+'V'+y0+'Z"/>'}
      else bars+='<rect class="vs s-'+k+'" x="'+(cx-bw/2)+'" y="'+(top?y:y+2)+'" width="'+bw+'" height="'+Math.max(0.5,top?h:hh)+'"/>';
      y0=y});
    const lbl=new Date(m+'-01T00:00:00').toLocaleDateString(undefined,{month:narrow&&months.length>6?'narrow':'short'});
    bars+='<text x="'+cx+'" y="'+(H-8)+'" class="vt" text-anchor="middle">'+lbl+'</text>';
    const tip='<b>'+esc(new Date(m+'-01T00:00:00').toLocaleDateString(undefined,{month:'long',year:'numeric'}))+'</b>'+RSERIES.map(([k,n])=>'<span><i class="sw s-'+k+'"></i>'+n+'<em>'+esc(fmt(rows[m]&&rows[m][k]||0))+'</em></span>').join('')+'<span class="tot">Total<em>'+esc(fmt(totals[i]))+'</em></span>';
    bars+='<rect class="vhit" x="'+(L+gap*i)+'" y="'+T+'" width="'+gap+'" height="'+ph+'" data-tip="'+esc(tip)+'" tabindex="0" aria-label="'+esc(lbl+': '+fmt(totals[i]))+'"/>'});
  const legend='<div class="vlegend">'+RSERIES.map(([k,n])=>'<span><i class="sw s-'+k+'"></i>'+n+'</span>').join('')+'</div>';
  const table='<details class="vtable" data-k="'+id+'"><summary>Show as a table</summary><div class="tbl-wrap"><table><thead><tr><th>Month</th>'+RSERIES.map(([,n])=>'<th>'+n+'</th>').join('')+'<th>Total</th></tr></thead><tbody>'+months.map((m,i)=>'<tr><td>'+esc(new Date(m+'-01T00:00:00').toLocaleDateString(undefined,{month:'short',year:'numeric'}))+'</td>'+RSERIES.map(([k])=>'<td class="num">'+esc(fmt(rows[m]&&rows[m][k]||0))+'</td>').join('')+'<td class="num"><b>'+esc(fmt(totals[i]))+'</b></td></tr>').join('')+'</tbody></table></div></details>';
  return '<div class="panel vchart"><div class="section"><div class="section-h"><h3>'+title+'</h3><b class="vhero num">'+esc(fmt(grand))+'</b></div>'+legend+
    '<svg viewBox="0 0 '+W+' '+H+'" class="vsvg" role="img" aria-label="'+esc(title+', by month, stacked by outcome')+'">'+g+'<line x1="'+L+'" x2="'+(W-R)+'" y1="'+(T+ph)+'" y2="'+(T+ph)+'" class="vbase"/>'+bars+'</svg>'+table+'</div></div>'}
function viewReports(){
  const L=myLoops().map(r=>({r,l:r.data}));
  const active=L.filter(x=>stageIdx(x.l)<3);
  const uc=L.filter(x=>stageIdx(x.l)===2);
  const month=todayIso().slice(0,7);
  const closedMonth=L.filter(x=>stageIdx(x.l)===3&&(x.l.details.closeDate||'').slice(0,7)===month);
  const ucVol=uc.reduce((s,x)=>s+(Number(x.l.details.price)||0),0);
  const awaiting=L.flatMap(x=>allDocs(x.l).filter(d=>d.doc.status==='Shared').map(d=>({x,d})));
  const reviewQ=L.filter(x=>x.l.review&&x.l.review.state==='submitted');
  const overdue=L.flatMap(x=>x.l.tasks.filter(t=>!t.done&&t.due&&daysUntil(t.due)<0).map(t=>({x,t})));
  const kpi=(v,lbl,sub)=>'<div class="kpi"><b class="num">'+v+'</b><span>'+lbl+'</span>'+(sub?'<em>'+sub+'</em>':'')+'</div>';
  const statusRows=['Pre','Active','Under contract','Sold / closed','Archived'].map((n,i)=>({n,c:L.filter(x=>stageIdx(x.l)===i).length,v:L.filter(x=>stageIdx(x.l)===i).reduce((s,x)=>s+(Number(x.l.details.price)||0),0),col:['var(--grey)','var(--peach)','var(--orange)','var(--good)','var(--muted)'][i]}));
  const maxC=Math.max(1,...statusRows.map(s=>s.c));
  const byAgent={};L.forEach(x=>{const a=x.l.agent||x.r.created_by;byAgent[a]=byAgent[a]||{n:0,v:0};byAgent[a].n++;byAgent[a].v+=Number(x.l.details.price)||0});
  const agents=Object.entries(byAgent).sort((a,b)=>b[1].v-a[1].v);const maxV=Math.max(1,...agents.map(a=>a[1].v));
  const odBy={};overdue.forEach(o=>{const a=o.t.assignee||'unassigned';odBy[a]=(odBy[a]||0)+1});
  const bars=(rows,max,fmt)=>'<div class="bars">'+rows.map(r=>'<div class="bar-row"><span class="bar-l">'+esc(r.n)+'</span><span class="bar-t"><i style="width:'+Math.max(2,r.c/max*100)+'%;background:'+(r.col||'var(--orange)')+'"></i></span><span class="bar-v num">'+fmt(r)+'</span></div>').join('')+'</div>';
  const tf=ui.rtf||'ytd';const months=reportMonths(tf);const vol={},cnt={};
  L.forEach(x=>{const o=loopOutcome(x.r);if(!months.includes(o.m))return;vol[o.m]=vol[o.m]||{};cnt[o.m]=cnt[o.m]||{};vol[o.m][o.k]=(vol[o.m][o.k]||0)+(Number(x.l.details.price)||0);cnt[o.m][o.k]=(cnt[o.m][o.k]||0)+1});
  const tfLabel={ytd:'YTD','12m':'last 12 months',prev:String(new Date().getFullYear()-1)}[tf];
  return '<div class="wrap">'+pageHead('Reports','<span class="prof-sub">'+esc(curProfile().name)+'</span> Live numbers that update as your team works.','<label class="nt-range"><select data-c="rep-tf" aria-label="Time frame">'+[['ytd','Year to date'],['12m','Last 12 months'],['prev','Last year']].map(o=>'<option value="'+o[0]+'"'+(tf===o[0]?' selected':'')+'>'+o[1]+'</option>').join('')+'</select></label>')+
    '<div class="report-grid charts">'+stackChart('sales','Total Sales '+tfLabel,months,vol,v=>money(v)||'$0',moneyShort)+stackChart('loops','Loops '+tfLabel,months,cnt,v=>String(v),v=>String(Math.round(v*10)/10))+'</div>'+
    '<div class="kpis">'+kpi(active.length,'Active loops')+kpi(moneyShort(ucVol),'Under contract volume',uc.length+' loops')+kpi(closedMonth.length,'Closed this month')+kpi(awaiting.length,'Docs out for signature')+kpi(reviewQ.length,'Waiting for review')+kpi(overdue.length,'Overdue tasks')+'</div>'+
    '<div class="report-grid"><div class="panel"><div class="section"><div class="section-h"><h3>Pipeline by stage</h3></div>'+bars(statusRows,maxC,r=>r.c+(r.v?' · '+moneyShort(r.v):''))+'</div></div>'+
    '<div class="panel"><div class="section"><div class="section-h"><h3>Volume by agent</h3></div>'+(agents.length?bars(agents.map(([e,o])=>({n:memberName(e),c:o.v,v:o.v,n2:o.n})),maxV,r=>moneyShort(r.v)):'<p class="muted small">No loops yet.</p>')+'</div></div>'+
    '<div class="panel"><div class="section"><div class="section-h"><h3>Review queue</h3></div>'+(reviewQ.length?reviewQ.map(x=>'<a class="mini-row" href="#loop-'+x.r.id+'"><span class="grow">'+esc(x.l.name)+'</span>'+reviewPill(x.l.review.stage)+'<span class="small muted">'+fmtWhen(x.l.review.at)+'</span></a>').join(''):'<p class="muted small">Nothing waiting.</p>')+'</div></div>'+
    '<div class="panel"><div class="section"><div class="section-h"><h3>Overdue tasks by person</h3></div>'+(Object.keys(odBy).length?bars(Object.entries(odBy).map(([e,c])=>({n:memberName(e),c,col:'var(--bad)'})),Math.max(...Object.values(odBy)),r=>r.c):'<p class="muted small">No overdue tasks.</p>')+'</div></div>'+
    '<div class="panel wide"><div class="section"><div class="section-h"><h3>Documents out for signature</h3></div>'+(awaiting.length?awaiting.map(o=>'<a class="mini-row" href="#loop-'+o.x.r.id+'"><span class="grow"><b>'+esc(o.d.doc.name)+'</b> <span class="small muted">'+esc(o.x.l.name)+'</span></span>'+docStatusPill(o.d.doc)+'</a>').join(''):'<p class="muted small">None.</p>')+'</div></div></div></div>';
}

/* ================= ACTIVITY ================= */
function notifItems(){
  const seen=getSeen();const out=[];
  kind('notification').filter(n=>(n.data.to||[]).includes(ME.email)).forEach(n=>out.push({id:n.id,at:n.data.at,who:n.created_by,html:esc(n.data.text),loop:n.data.loop,unread:!(n.data.readBy||[]).includes(ME.email),rec:true}));
  const srLoops=new Set([...SIGNREQ.values()].map(x=>x.loop_id));const recs=out.slice();
  /* one client signing = one row: the e-sign function's activity entry and the signing-request row say the same thing */
  ACT.filter(a=>lc(a.actor)!==ME.email&&!['login','logout','presence'].includes(a.action)&&!(a.action==='sign'&&a.target_kind==='loop'&&srLoops.has(a.target_id)&&!MEMBERS.some(m=>lc(m.email)===lc(a.actor)))).slice(0,300).forEach(a=>out.push({id:'a'+a.id,at:ts(a.at),who:a.actor,html:'<b>'+esc(memberName(a.actor))+'</b> '+esc(a.summary),loop:a.target_kind==='loop'?a.target_id:null,unread:ts(a.at)>seen}));
  for(const x of SIGNREQ.values()){const l=getR(x.loop_id);if(!l)continue;const docs=(x.doc_ids||[]).map(id=>({id,d:findLoopDoc(l.data,id).d})).filter(y=>y.d);const st={waiting:'waiting for an earlier step',ready:'sent',opened:'opened',signed:'signed',declined:'declined',void:'cancelled'}[x.status]||x.status;
    const dl=docs.map(y=>'<button class="nt-doc" data-a="nt-doc" data-loop="'+x.loop_id+'" data-doc="'+y.id+'">'+esc(y.d.name)+'</button>').join(', ');
    const at=ts(x.signed_at||x.opened_at||x.created_at);const theirs=['signed','declined','opened'].includes(x.status);
    if((x.status==='signed'||x.status==='declined')&&recs.some(n=>n.loop===x.loop_id&&Math.abs(n.at-at)<10*60e3&&String(n.html).startsWith(esc(x.signer_name))))continue;
    out.push({id:'s'+x.token.slice(-10),at,who:theirs?'client: '+x.signer_name:x.created_by,
      html:x.status==='signed'?'<b>'+esc(x.signer_name)+'</b> signed '+dl:x.status==='declined'?'<b>'+esc(x.signer_name)+'</b> declined to sign '+dl+(x.decline_reason?': "'+esc(x.decline_reason)+'"':''):'<b>'+esc(memberName(x.created_by))+'</b> shared '+dl+' with <b>'+esc(x.signer_name)+'</b>'+(x.signer_email?' ('+esc(x.signer_email)+')':'')+' who needs to sign. <span class="nt-st st-'+x.status+'">Status: '+esc(st)+'</span>',
      loop:x.loop_id,unread:at>seen&&(theirs||lc(x.created_by)!==ME.email)})}
  return out.sort((a,b)=>b.at-a.at);
}
function viewNotifications(){
  const days=ui.nrange||7;const cut=days==='all'?0:Date.now()-days*DAY;let items=notifItems().filter(n=>n.at>=cut);
  const lf=ui.nloop&&getR(ui.nloop);if(lf)items=items.filter(n=>n.loop===ui.nloop);{const p=curProfile();items=items.filter(n=>!n.loop||!getR(n.loop)||inProfile(getR(n.loop),p))}
  const unread=items.filter(n=>n.unread).length;
  const row=n=>{const l=n.loop&&getR(n.loop);const nm=memberName(n.who);return '<div class="nt-row'+(n.unread?' unread':'')+'" data-a="nt-read" data-id="'+esc(n.id)+'"><span class="nt-dot" aria-hidden="true"></span>'+ava(nm,40)+
    '<div class="nt-main"><div class="nt-text">'+n.html+'</div><div class="small muted">'+fmtWhen(n.at)+'</div></div>'+(l?'<a class="nt-loop" href="#loop-'+l.id+'">'+I('loops','sm')+'<span>'+esc(l.data.address||l.data.name)+'</span></a>':'')+'</div>'};
  return '<div class="wrap">'+pageHead('Notifications','Shares, signatures, changes and messages for you and your loops.','',
    '<div class="nt-bar"><label class="nt-range"><select data-c="nt-range" aria-label="Time frame">'+[[7,'Last 7 days'],[30,'Last 30 days'],[90,'Last 90 days'],['all','All time']].map(o=>'<option value="'+o[0]+'"'+(String(days)===String(o[0])?' selected':'')+'>'+o[1]+'</option>').join('')+'</select></label>'+
    (lf?'<span class="chip">'+esc(lf.data.name)+'<button class="x-btn" data-a="nt-loop-clear" aria-label="Show all loops">×</button></span>':'')+
    '<span class="grow"></span><button class="link-btn" data-a="nt-all-read"'+(unread?'':' disabled')+'>Mark all read'+(unread?' ('+unread+')':'')+'</button></div>')+
    '<div class="panel nt-list">'+(items.length?items.map(row).join(''):'<div class="empty"><h3>Nothing new</h3><p>No notifications in this time frame.</p></div>')+'</div></div>';
}
function viewActivity(){
  let acts=ACT.slice();
  if(ui.actFilter==='logins')acts=acts.filter(a=>a.action==='login'||a.action==='logout');
  else if(ui.actFilter!=='all')acts=acts.filter(a=>a.target_id===ui.actFilter);
  if(ui.actWho!=='all')acts=acts.filter(a=>lc(a.actor)===ui.actWho);
  return '<div class="wrap">'+pageHead('Activity log','Every sign-in, view, edit, share, signature and review: who did it, what changed, and when.','<div class="filters"><select id="act-filter" data-c="act-filter" aria-label="Filter by loop"><option value="all">All activity</option><option value="logins"'+(ui.actFilter==='logins'?' selected':'')+'>Sign-ins only</option>'+loops().map(r=>'<option value="'+r.id+'"'+(ui.actFilter===r.id?' selected':'')+'>'+esc(r.data.name)+'</option>').join('')+'</select><select id="act-who" data-c="act-who" aria-label="Filter by person"><option value="all">Everyone</option>'+MEMBERS.map(m=>'<option value="'+esc(lc(m.email))+'"'+(ui.actWho===lc(m.email)?' selected':'')+'>'+esc(m.display_name)+'</option>').join('')+'</select></div>')+
    '<div class="panel"><div class="panel-body">'+timeline(acts,true)+'</div></div></div>';
}

/* ================= MODALS ================= */
function shell(title,body,foot,wide){return '<div class="scrim" data-a="modal-scrim"><div class="modal'+(wide?' wide':'')+'" role="dialog" aria-modal="true" aria-label="'+esc(title)+'"><div class="modal-h"><h2>'+esc(title)+'</h2><button class="x" data-a="modal-close" aria-label="Close">×</button></div><div class="modal-b">'+body+'</div>'+(foot?'<div class="modal-f">'+foot+'</div>':'')+'</div></div>'}
function renderModal(){
  if(DRAG.on||FIELD_DRAG){ui.dragDirty=true;return}
  const root=document.getElementById('modal-root');const m=ui.modal;const prevB=root.querySelector('.modal-b');const keepScroll=prevB&&m&&root.dataset.key===(m.type+(m.loop||'')+(m.doc||''))?prevB.scrollTop:0;
  if(!m){root.innerHTML='';document.body.style.overflow='';return}
  document.body.style.overflow='hidden';let h='';
  if(m.type==='person'){
    const c=m.id&&getR(m.id)?getR(m.id).data:{};
    const lf=(k,lbl,ph,type)=>'<label class="lf"><span>'+lbl+'</span><input type="'+(type||'text')+'" name="'+k+'" id="pf-'+k+'" placeholder="'+(ph||'Optional')+'" value="'+esc(c[k]||'')+'"></label>';
    h=shell(m.id?'Edit person':'Add Person','<form id="person-form" data-f="save-person"'+(m.id?' data-id="'+m.id+'"':'')+(m.forProvider?' data-provider="'+esc(m.forProvider)+'"':'')+(m.forLoop?' data-loop="'+m.forLoop+'"':'')+'><div class="line-form"><label class="lf full"><span>Full name</span><input type="text" name="name" id="pf-name" placeholder="Add full name" required value="'+esc(c.name||'')+'"></label>'+
      lf('email','Email','Add email','email')+'<label class="lf"><span>Role</span><select name="role" id="pf-role"><option value="">Select</option>'+ROLES.map(r=>'<option'+((c.role||m.role)===r?' selected':'')+'>'+r+'</option>').join('')+'</select></label>'+lf('phone','Phone','','tel')+lf('officePhone','Office phone','','tel')+lf('cell','Cell phone','','tel')+lf('fax','Fax number','','tel')+lf('streetNo','Street number')+lf('street','Street name')+lf('unit','Unit number')+lf('city','City')+
      '<label class="lf"><span>Country</span><select name="country" id="pf-country">'+['USA','Canada','Singapore','Philippines','Other'].map(o=>'<option'+((c.country||'USA')===o?' selected':'')+'>'+o+'</option>').join('')+'</select></label><label class="lf"><span>State/Province</span><select name="state" id="pf-state">'+STATES.map(s=>'<option value="'+s+'"'+(c.state===s?' selected':'')+'>'+(s||'Select')+'</option>').join('')+'</select></label>'+lf('zip','Zip/Postal code')+lf('company','Company name')+'</div></form>',
      '<span class="note">Contacts are shared with your eKey team.</span>'+(m.id&&isAdmin()?'<button class="btn danger" data-a="person-delete" data-id="'+m.id+'">Delete</button>':'')+'<button class="btn primary" type="submit" form="person-form">'+(m.id?'Save':'Add person')+'</button>');
  }
  if(m.type==='participant'){
    const l=getR(m.loop).data;const inL=new Set(l.people.map(p=>p.pid));const q=lc(m.q||'');
    const opts=MEMBERS.map(x=>({id:'m:'+x.email,name:x.display_name,sub:'eKey team · '+x.email})).concat(kind('contact').map(c=>({id:c.id,name:c.data.name,sub:c.data.role+(c.data.company?' · '+c.data.company:'')}))).filter(o=>!inL.has(o.id)&&(!q||lc(o.name+' '+o.sub).includes(q)));
    h=shell('Add person to loop','<label class="search" style="margin-bottom:12px">'+I('search','sm')+'<input type="search" id="part-q" placeholder="Search team and contacts" value="'+esc(m.q||'')+'" data-c="part-q"></label><div class="pick-list" style="max-height:300px;overflow:auto">'+(opts.length?opts.map(o=>'<div class="pick'+(m.sel===o.id?' on':'')+'" data-a="part-pick" data-id="'+esc(o.id)+'">'+ava(o.name,32)+'<div style="flex:1;min-width:0"><b>'+esc(o.name)+'</b><div class="small muted">'+esc(o.sub)+'</div></div>'+(m.sel===o.id?I('check'):'')+'</div>').join(''):'<p class="muted" style="padding:12px">No matches.</p>')+'</div>'+
      '<label class="f" style="margin-top:14px">Role in this loop<select id="part-role" data-c="part-role">'+ROLES.map(r=>'<option'+(m.role===r?' selected':'')+'>'+r+'</option>').join('')+'</select></label>',
      '<button class="btn ghost" data-a="part-new">'+I('plus','sm')+'Create new contact</button><button class="btn primary" data-a="part-add"'+(m.sel?'':' disabled')+'>Add to loop</button>');
  }
  if(m.type==='provider'){
    const pr=kind('providers')[0];const cur=pr&&pr.data.map[m.k];const sel=m.sel||cur;
    h=shell('Set up '+m.k,'<p class="small muted" style="margin-bottom:12px">Pick the provider your clients will see for '+esc(m.k.toLowerCase())+'.</p><div class="pick-list" style="max-height:340px;overflow:auto">'+kind('contact').map(c=>'<div class="pick'+(sel===c.id?' on':'')+'" data-a="prov-pick" data-id="'+c.id+'">'+ava(c.data.name,32)+'<div style="flex:1;min-width:0"><b>'+esc(c.data.name)+'</b><div class="small muted">'+esc(c.data.role)+(c.data.company?' · '+esc(c.data.company):'')+'</div></div>'+(sel===c.id?I('check'):'')+'</div>').join('')+'</div>',
      (cur?'<button class="btn danger" data-a="prov-clear">Remove</button>':'')+'<button class="btn ghost" data-a="prov-new">'+I('plus','sm')+'New contact</button><button class="btn primary" data-a="prov-save">Save</button>');
  }
  if(m.type==='add-doc'){
    const l=getR(m.loop).data;const fid=m.folder||(l.folders[0]&&l.folders[0].id);const folders=kind('doc_folder');const cur=m.libFolder||'all';
    const lib=kind('doc').filter(d=>cur==='all'||d.data.folder===cur).sort((a,b)=>a.data.name.localeCompare(b.data.name));
    h=shell('Choose documents to add','<label class="f" style="margin-bottom:14px">Into folder<select id="ad-folder" data-c="ad-folder">'+l.folders.map(f=>'<option value="'+f.id+'"'+(f.id===fid?' selected':'')+'>'+esc(f.name)+'</option>').join('')+'</select></label>'+
      '<div class="picker"><div class="picker-nav"><button class="'+(cur==='all'?'on':'')+'" data-a="ad-libf" data-k="all">All</button>'+folders.map(f=>'<button class="'+(cur===f.id?'on':'')+'" data-a="ad-libf" data-k="'+f.id+'">'+esc(f.data.name)+'</button>').join('')+'</div><div class="pick-list" style="max-height:300px;overflow:auto">'+(lib.length?lib.map(x=>'<div class="pick'+((m.sel||[]).includes(x.id)?' on':'')+'" data-a="ad-pick" data-k="'+x.id+'"><span class="doc-ico'+(x.data.file?' has-file':'')+'">PDF</span><b style="flex:1">'+esc(x.data.name)+'</b><span class="req '+(x.data.required?'y':'n')+'">'+(x.data.required?'Required':'Optional')+'</span>'+((m.sel||[]).includes(x.id)?I('check'):'')+'</div>').join(''):'<p class="muted" style="padding:12px">This folder is empty.</p>')+'</div></div>'+
      '<label class="drop big-drop" style="margin-top:14px">'+I('upload')+'<b>Drag &amp; drop files here</b><span class="hint">or click to browse your computer. PDF only. They go into the folder picked above.</span><input type="file" accept="application/pdf,.pdf" multiple id="ad-file" data-c="ad-file"></label>',
      '<span class="note num">'+((m.sel||[]).length)+' selected</span><button class="btn primary" data-a="ad-add"'+((m.sel||[]).length?'':' disabled')+'>Add documents</button>');
  }
  if(m.type==='share'){
    const l=getR(m.loop).data;const all=allDocs(l).filter(x=>x.doc.status!=='Signed');const byId=Object.fromEntries(all.map(x=>[x.doc.id,x]));
    m.docs=m.docs.filter(x=>byId[x]);
    const rest=all.map(x=>x.doc.id).filter(x=>!m.docs.includes(x));
    const inSteps=new Set(m.steps.flat());
    const pool=[...new Set(l.people.map(p=>p.pid))].filter(pid=>pid!=='m:'+ME.email&&!inSteps.has(pid));
    const roleOf=pid=>(l.people.find(p=>p.pid===pid)||{}).role||'';
    const grip=lbl=>'<span class="grip" data-drag-handle tabindex="0" role="button" aria-label="'+esc(lbl)+'">'+I('grip','sm')+'</span>';
    const docRow=(did,inPk,i)=>{const x=byId[did];return '<div class="dd-row'+(inPk?'':' avail')+'" data-drag="pdoc" data-id="'+did+'">'+grip('Move '+x.doc.name+'. Arrow keys change its place in the packet.')+(inPk?'<span class="ord num">'+(i+1)+'</span>':'')+'<span class="grow"><b>'+esc(x.doc.name)+'</b><span class="small muted"> · '+esc(x.folder.name)+'</span></span>'+docStatusPill(x.doc)+(inPk?'<button class="x-btn" data-a="pk-remove" data-id="'+did+'" aria-label="Take '+esc(x.doc.name)+' out of the packet">×</button>':'<button class="btn sm ghost" data-a="pk-add" data-id="'+did+'">Add</button>')+'</div>'};
    const recRow=(pid,out)=>{const c=person(pid);return '<div class="dd-row recip-row'+(out?' avail':'')+'" data-drag="recip" data-id="'+esc(pid)+'">'+grip('Move '+c.name+'. Arrow keys move them to the step above or below.')+ava(c.name,30)+'<span class="grow"><b>'+esc(c.name)+'</b><br><span class="small muted">'+esc(roleOf(pid))+'</span></span>'+(out?'<button class="btn sm ghost" data-a="rc-add" data-id="'+esc(pid)+'">Add</button>':'<select data-c="share-perm" data-id="'+esc(pid)+'" aria-label="Permission for '+esc(c.name)+'">'+PERMS.map(x=>'<option'+(m.perm[pid]===x?' selected':'')+'>'+x+'</option>').join('')+'</select><button class="x-btn" data-a="rc-remove" data-id="'+esc(pid)+'" aria-label="Take '+esc(c.name)+' out of the packet">×</button>')+'</div>'};
    const lanes=m.steps.map((st,i)=>'<div class="step-lane" data-drop="recip" data-step="'+i+'"><div class="step-lane-h"><span class="step-n">Step '+(i+1)+'</span><span>'+(i===0?'Emailed first':'Emailed after step '+i+' has signed')+(st.length>1?' · '+st.length+' sign at the same time':'')+'</span></div><div data-drop-list>'+st.map(pid=>recRow(pid)).join('')+'</div></div>').join('');
    h=shell('Share for signature','<div class="share-grid"><section><p class="eyebrow">1. Documents, in packet order</p><p class="small muted" style="margin:4px 0 10px">Drag to set the order recipients see them in.</p><div class="packet" data-drop="pdoc" data-zone="packet"><div data-drop-list>'+(m.docs.length?m.docs.map((x,i)=>docRow(x,true,i)).join(''):'<p class="dd-empty">Drag documents here</p>')+'</div></div>'+
      (rest.length?'<p class="eyebrow" style="margin:16px 0 8px">Other documents in this loop</p><div class="packet avail-list" data-drop="pdoc" data-zone="avail"><div data-drop-list>'+rest.map(x=>docRow(x,false)).join('')+'</div></div>':'')+'</section>'+
      '<section><p class="eyebrow">2. Signing order</p><p class="small muted" style="margin:4px 0 10px">Drag people by the handle. <b>Same step</b>: emailed together and sign in parallel. <b>Separate steps</b>: the next step is emailed only after everyone before has signed.</p>'+lanes+
      '<div class="step-lane new" data-drop="recip" data-step="new"><div data-drop-list></div><span class="new-lbl">'+I('plus','sm')+'Drop someone here to make step '+(m.steps.length+1)+'</span></div>'+
      '<div class="pool" data-drop="recip" data-step="out"><p class="eyebrow">Not in this packet</p><div data-drop-list>'+(pool.length?pool.map(pid=>recRow(pid,true)).join(''):'<p class="small muted">Everyone in the loop has a step.</p>')+'</div></div></section></div>'+
      '<label class="f" style="margin-top:16px">3. Message<textarea id="share-msg" data-c="share-msg">'+esc(m.msg)+'</textarea></label>',
      '<span class="note">'+(D.mode==='live'?'Next you get a private signing link for each signer, to send by email or text. PDFs only.':'In the live app, each signer gets a private signing link.')+'</span><button class="btn primary" data-a="share-send">'+I('send','sm')+'Share '+m.docs.length+' document'+(m.docs.length===1?'':'s')+'</button>',true);
  }
  if(m.type==='submit'){
    const l=getR(m.loop).data;const wfs=kind('workflow');
    const reqMissing=l.folders.filter(f=>m.folders.includes(f.id)).flatMap(f=>f.docs.filter(d=>d.required&&d.status!=='Signed'));
    h=shell('Submit for review','<p class="eyebrow" style="margin-bottom:8px">Folders</p><div class="pick-list" style="margin-bottom:16px">'+l.folders.map(f=>{const appr=f.docs.length&&f.docs.every(x=>x.review==='Approved');return '<label class="pick'+(m.folders.includes(f.id)?' on':'')+'"><input type="checkbox" class="cb" data-c="sub-folder" data-id="'+f.id+'"'+(m.folders.includes(f.id)?' checked':'')+(appr?' disabled':'')+'><span style="flex:1"><b>'+esc(f.name)+'</b> <span class="small muted num">'+f.docs.length+' docs</span></span>'+(appr?'<span class="pill r-approved">Approved</span>':'')+'</label>'}).join('')+'</div>'+
      (reqMissing.length?'<div class="banner warn" style="margin-bottom:14px"><div class="grow"><b>'+reqMissing.length+' required document'+(reqMissing.length>1?'s are':' is')+' not signed yet</b><div class="small">'+reqMissing.map(d=>esc(d.name)).join(', ')+'</div></div></div>':'')+
      '<label class="f" style="margin-bottom:14px">Workflow<select id="sub-wf" data-c="sub-wf">'+wfs.map(w=>'<option value="'+w.id+'"'+(m.wf===w.id?' selected':'')+'>'+esc(w.data.name)+'</option>').join('')+'</select></label>'+
      '<label class="f">Note for the reviewer (optional)<textarea id="sub-note" data-c="sub-note" placeholder="Anything the reviewer should know">'+esc(m.note)+'</textarea></label><p class="small muted" style="margin-top:10px">Approved documents are not resubmitted. Your note appears in the activity log.</p>',
      '<button class="btn primary" data-a="sub-send"'+(m.folders.length&&wfs.length?'':' disabled')+'>'+I('review','sm')+'Submit</button>');
  }
  if(m.type==='note'){
    h=shell(m.title,'<label class="f">'+esc(m.label)+'<textarea id="note-text" data-c="note-text" placeholder="'+esc(m.ph||'')+'">'+esc(m.text||'')+'</textarea></label>','<button class="btn primary" data-a="note-ok"'+(m.required&&!(m.text||'').trim()?' disabled':'')+'>'+esc(m.yes||'Save')+'</button>');
  }
  if(m.type==='doc'){
    const lr=getR(m.loop);if(!lr){ui.modal=null;return renderModal()}
    const l=lr.data;const found=allDocs(l).find(x=>x.doc.id===m.doc);if(!found){ui.modal=null;return renderModal()}
    const doc=found.doc;
    const fields=m.edit?(m.fields||(m.fields=clone(doc.fields||[]))):(doc.fields||[]);
    const pages=docPages(doc,l,m);
    const fileUrl=doc.file?signedUrlCache[doc.file.path]:null;
    const people=[...new Set(l.people.map(p=>p.pid))];
    const roleOf=pid=>(l.people.find(p=>p.pid===pid)||{}).role||'';
    const bar=m.edit?'<div class="fe-bar editing"><div class="fe-add"><button class="btn sm primary" data-a="fe-menu" aria-expanded="'+(m.menu?'true':'false')+'">'+I('plus','sm')+'Add field ▾</button>'+(m.menu?'<div class="fe-menu" role="menu">'+Object.keys(FT).map(k=>'<button role="menuitem" data-a="fe-pick" data-k="'+k+'">'+fieldIcon(k)+'<span>'+FT[k].label+'</span><kbd>'+FT[k].key+'</kbd></button>').join('')+'</div>':'')+'</div>'+
        '<label class="fe-who">For<select id="fe-who" data-c="fe-who">'+'<option value="">Anyone</option>'+people.map(pid=>'<option value="'+esc(pid)+'"'+(m.who===pid?' selected':'')+'>'+esc(person(pid).name)+(roleOf(pid)?' ('+esc(roleOf(pid))+')':'')+'</option>').join('')+'</select></label>'+
        (doc.file?'<button class="btn sm ghost" data-a="fe-detect"'+(m.detecting?' disabled':'')+' title="Turn the fillable boxes already in this PDF into fields">'+I('field','sm')+(m.detecting?'Looking…':'Detect form fields')+'</button>':'')+'<span class="fe-tip">'+(m.place?'<b>'+FT[m.place].label+':</b> click the page to drop it. Esc cancels.':'Pick a field, or press S, I, T, D, N, C, R, X or W, then click the page.')+'</span><button class="btn sm" data-a="fe-done">'+I('check','sm')+'Done</button></div>'
      :'<div class="fe-bar"><button class="btn sm" data-a="fe-edit">'+I('field','sm')+'Edit fields</button>'+(doc.file?'<div class="fe-add"><button class="btn sm" data-a="pf-menu" aria-expanded="'+(m.fmenu?'true':'false')+'">File ▾</button>'+(m.fmenu?'<div class="fe-menu" role="menu"><button role="menuitem" data-a="pf-download">'+I('download','sm')+'<span>Download PDF</span></button><button role="menuitem" data-a="pf-print">'+I('print','sm')+'<span>Print</span></button><button role="menuitem" data-a="pf-template">'+I('doc','sm')+'<span>Save to templates</span></button></div>':'')+'</div>':'')+'<span class="small muted num">'+fields.length+' field'+(fields.length===1?'':'s')+(fields.some(f=>canFill(f,doc))?' · type into the white boxes to fill them in':'')+'</span>'+'</div>';
    const pagesHTML=pages===null?'<div class="paper"><p class="muted">Loading PDF…</p></div>':pages==='error'?'<div class="paper"><p class="muted">This PDF could not be shown here.</p>'+(fileUrl?'<a class="btn sm" href="'+esc(fileUrl)+'" target="_blank" rel="noopener">Open it in a new tab</a>':'')+'</div>':
      '<div class="pages'+(m.edit?' editing':'')+(m.place?' placing':'')+'" id="pages">'+pages.map((pg,i)=>'<div class="page'+(pg.ratio?' pdf-page':'')+'" data-page="'+i+'"'+(pg.ratio?' style="aspect-ratio:'+pg.ratio.toFixed(4)+'"':'')+'>'+pg.html+'<div class="field-layer">'+fields.filter(f=>(f.page||0)===i).map(f=>fieldHTML(f,doc,l,m)).join('')+'</div></div>').join('')+'</div>';
    const signers=doc.route.filter(r=>r.perm!=='View Only');const pend=signers.filter(r=>!doc.signed.includes(r.pid));const minStep=pend.length?Math.min(...pend.map(r=>r.step)):99;
    const steps=[...new Set(doc.route.map(r=>r.step))].sort((a,b)=>a-b);
    const signCard=doc.route.length?'<div class="side-card"><h3>Signing order</h3>'+steps.map(st=>'<div class="sg-step"><span class="eyebrow">Step '+st+'</span>'+doc.route.filter(r=>r.step===st).map(r=>{const c=person(r.pid);const done=doc.signed.includes(r.pid);return '<div class="sg-row">'+ava(c.name,24)+'<span class="grow small"><b>'+esc(c.name)+'</b><br><span class="muted">'+esc(r.perm)+'</span></span>'+(r.perm==='View Only'?'':done?'<span class="pill d-signed nodot">Signed</span>':(doc.status==='Shared'&&r.step===minStep?'<button class="btn sm primary" data-a="sign-as" data-pid="'+esc(r.pid)+'">Record</button>':'<span class="small muted">Waiting</span>'))+'</div>'}).join('')+'</div>').join('')+'</div>':'';
    const selF=m.edit&&m.sel&&fields.find(f=>f.id===m.sel);
    const inspector=selF?'<div class="side-card insp"><h3>'+fieldIcon(selF.type)+' '+FT[selF.type].label+'</h3><label class="f">Assigned to<select id="fe-f-who" data-c="fe-f-who"><option value="">Anyone</option>'+people.map(pid=>'<option value="'+esc(pid)+'"'+(selF.who===pid?' selected':'')+'>'+esc(person(pid).name)+'</option>').join('')+'</select></label>'+
      (['text','name'].includes(selF.type)?'<label class="f">Prefilled text<input type="text" id="fe-f-val" data-c="fe-f-val" value="'+esc(selF.value||'')+'" placeholder="'+(selF.type==='name'?'Uses the person\'s name':'Optional')+'"></label>':'')+
      (['check','radio'].includes(selF.type)?'<label class="chk"><input type="checkbox" class="cb" id="fe-f-on" data-c="fe-f-on"'+(selF.value?' checked':'')+'><span class="small">Checked</span></label>':'')+
      '<label class="chk"><input type="checkbox" class="cb" id="fe-f-req" data-c="fe-f-req"'+(selF.required!==false?' checked':'')+'><span class="small">Required</span></label><p class="small muted">Drag the field to move it. Drag its bottom-right corner to resize.</p><button class="btn sm danger" data-a="fe-del">'+I('trash','sm')+'Delete field</button></div>':'';
    const side='<div class="viewer-side">'+(m.edit?(inspector||'<div class="side-card"><h3>Placing fields</h3><p class="small">1. Pick a field from <b>Add field</b> or press its key.<br>2. It follows your pointer. Click to drop it.<br>3. Drag it to move, or drag the corner to resize.</p><p class="small muted">Fields save automatically and show up for everyone.</p></div>'):
      '<div class="side-card"><h3>Status</h3>'+docStatusPill(doc)+reviewPill(doc.review)+'<span class="req '+(doc.required?'y':'n')+'">'+(doc.required?'Required':'Optional')+'</span><span class="small muted">Folder: '+esc(found.folder.name)+'</span>'+(doc.packet?'<span class="small muted num">Packet document '+doc.packet.pos+' of '+doc.packet.of+'</span>':'')+'</div>'+signCard+esignCard(m.loop,doc,m)+
      '<div class="side-card"><h3>PDF</h3>'+(doc.file?'<span class="small">'+esc(doc.file.name)+'</span>':'<span class="small muted">Placeholder. No PDF attached yet.</span>')+'<label class="btn sm" style="position:relative;overflow:hidden">'+I('upload','sm')+(doc.file?'Replace PDF':'Attach PDF')+'<input type="file" accept="application/pdf,.pdf" data-c="doc-file" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label></div>'+
      '<div class="side-card"><h3>Actions</h3>'+(doc.status!=='Signed'?'<button class="btn sm" data-a="doc-share">'+I('send','sm')+'Share</button>':'')+'<button class="btn sm" data-a="doc-req">Mark '+(doc.required?'optional':'required')+'</button><button class="btn sm danger" data-a="doc-delete">'+I('trash','sm')+'Remove from loop</button></div>')+'</div>';
    h=shell(doc.name,bar+'<div class="viewer">'+'<div class="viewer-main">'+pagesHTML+'</div>'+side+'</div>','',true);
  }
  if(m.type==='libdoc'){
    const t=docFor(m);if(!t.r){ui.modal=null;return renderModal()}
    const doc=t.doc;const fields=m.fields||(m.fields=clone(doc.fields||[]));const pages=doc.file?docPages(doc,LIB_L,m):[];
    const admin=isAdmin();
    const fmenu=m.fmenu?'<div class="fe-menu ld-menu" role="menu"><button role="menuitem" data-a="ld-save">'+I('check','sm')+'<span>Save</span><kbd>Ctrl+Shift+S</kbd></button>'+(doc.file?'<button role="menuitem" data-a="pf-print">'+I('print','sm')+'<span>Print</span></button><button role="menuitem" data-a="pf-download">'+I('download','sm')+'<span>Download</span></button>':'')+
      '<label role="menuitem" class="ld-file">'+I('upload','sm')+'<span>'+(doc.file?'Replace PDF':'Upload PDF')+'</span><input type="file" accept="application/pdf,.pdf" data-c="ld-file"></label><button role="menuitem" data-a="ld-rename">'+I('pen','sm')+'<span>Rename</span></button>'+
      (doc.file?'<button role="menuitem" data-a="fe-detect"'+(m.detecting?' disabled':'')+'>'+I('field','sm')+'<span>'+(m.detecting?'Looking…':'Detect form fields')+'</span></button>':'')+
      '<button role="menuitem" data-a="ld-clear"'+(fields.length?'':' disabled')+'>'+I('reset','sm')+'<span>Remove all fields</span></button>'+(admin?'<button role="menuitem" class="danger" data-a="ld-delete">'+I('trash','sm')+'<span>Delete from library</span></button>':'')+'</div>':'';
    const amenu=m.amenu?'<div class="fe-menu ld-menu" role="menu">'+Object.keys(FT).map(k=>'<button role="menuitem" data-a="fe-pick" data-k="'+k+'">'+fieldIcon(k)+'<span>Add '+FT[k].label.toLowerCase()+'</span><kbd>'+FT[k].key+'</kbd></button>').join('')+'</div>':'';
    const dirty=m.ops&&(m.ops.placed+m.ops.moved+m.ops.resized+m.ops.removed+m.ops.changed)>0;
    const bar='<header class="ld-bar"><button class="ld-back" data-a="ld-back" aria-label="Back to templates">'+I('arrow')+'</button><h2 class="ld-title" title="'+esc(doc.name)+'">'+esc(doc.name)+'</h2>'+
      '<div class="ld-tools"><div class="fe-add"><button class="ld-btn" data-a="ld-fmenu" aria-haspopup="menu" aria-expanded="'+(m.fmenu?'true':'false')+'">File <span aria-hidden="true">▾</span></button>'+fmenu+'</div>'+
      '<div class="fe-add"><button class="ld-btn" data-a="ld-amenu" aria-haspopup="menu" aria-expanded="'+(m.amenu?'true':'false')+'"'+(doc.file?'':' disabled')+'>Add <span aria-hidden="true">▾</span></button>'+amenu+'</div>'+
      '<button class="ld-btn" data-a="ld-save">'+(dirty?'Save':m.savedAt?'Saved':'Save')+'</button><button class="ld-btn ld-primary" data-a="ld-to-loop">Add to loop</button></div></header>';
    const selF=m.sel&&fields.find(f=>f.id===m.sel);
    const insp=selF?'<aside class="ld-insp" aria-label="Field settings"><div class="ld-insp-h">'+fieldIcon(selF.type)+'<b>'+FT[selF.type].label+'</b><button class="x-btn" data-a="ld-unsel" aria-label="Close field settings">×</button></div>'+
      (['text','name'].includes(selF.type)?'<label class="f">Prefilled text<input type="text" id="fe-f-val" data-c="fe-f-val" value="'+esc(selF.value||'')+'" placeholder="'+(selF.type==='name'?'Uses the signer\'s name':'Optional')+'"></label>':'')+
      (['check','radio'].includes(selF.type)?'<label class="chk"><input type="checkbox" class="cb" id="fe-f-on" data-c="fe-f-on"'+(selF.value?' checked':'')+'><span class="small">Checked</span></label>':'')+
      '<label class="chk"><input type="checkbox" class="cb" id="fe-f-req" data-c="fe-f-req"'+(selF.required!==false?' checked':'')+'><span class="small">Required</span></label><p class="small muted">Drag to move. Drag the corner to resize. When this form is added to a loop, you pick who signs each box.</p><button class="btn sm danger" data-a="fe-del">'+I('trash','sm')+'Delete field</button></aside>':'';
    const tip=m.place?'<b>'+FT[m.place].label+':</b> click the page to drop it. Esc cancels.':(doc.file?(fields.length?fields.length+' field'+(fields.length===1?'':'s')+' · drag to move, corner to resize':'Use Add to put signature, initial, text, date and other boxes on the form.'):'');
    let body;
    if(!doc.file)body='<div class="ld-empty">'+I('doc')+'<b>No PDF attached yet</b><span class="small muted">Upload the form to view and edit it here.</span><label class="btn primary" style="position:relative;overflow:hidden">'+I('upload','sm')+'Upload PDF<input type="file" accept="application/pdf,.pdf" data-c="ld-file" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label></div>';
    else if(pages===null)body='<div class="ld-loading"><span class="spin" aria-hidden="true"></span>Loading '+esc(doc.name)+'…</div>';
    else if(pages==='error')body='<div class="ld-empty"><b>This PDF could not be shown.</b><span class="small muted">Try File, then Replace PDF.</span></div>';
    else body='<div class="pages editing'+(m.place?' placing':'')+'" id="pages">'+pages.map((pg,i)=>'<div class="ld-pagewrap"><div class="page pdf-page" data-page="'+i+'" style="aspect-ratio:'+pg.ratio.toFixed(4)+'">'+pg.html+'<div class="field-layer">'+fields.filter(f=>(f.page||0)===i).map(f=>fieldHTML(f,doc,LIB_L,m)).join('')+'</div></div><span class="ld-pno num" aria-label="Page '+(i+1)+'">'+(i+1)+'</span></div>').join('')+'</div>';
    h='<div class="scrim full" data-a="modal-scrim" data-locked="1"><div class="modal docfull" role="dialog" aria-modal="true" aria-label="'+esc(doc.name)+'">'+bar+'<div class="modal-b ld-body">'+body+'</div>'+insp+
      '<footer class="ld-foot"><span class="ld-tip">'+tip+'</span><span class="ld-keys"><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd> save document</span></footer></div></div>';
  }
  if(m.type==='adopt'){
    const c=person(m.pid);
    h=shell('Adopt signature','<div class="adopt"><p class="small muted">You are recording that <b>'+esc(c.name)+'</b> signed. This is logged under your name, with the time.</p><div class="form-grid"><label class="f">Full name<input type="text" id="ad-name" data-c="adopt-name" value="'+esc(m.name)+'"></label><label class="f">Initials<input type="text" id="ad-init" value="'+esc(initials(m.name))+'"></label></div><div class="adopt-preview"><span class="s" id="adopt-prev">'+esc(m.name)+'</span></div><label class="chk"><input type="checkbox" class="cb" id="adopt-consent" data-c="adopt-consent"'+(m.consent?' checked':'')+'><span class="small">The signer agreed to do business electronically and adopted this as their signature.</span></label></div>',
      '<button class="btn ghost" data-a="adopt-back">Back</button><button class="btn primary" data-a="adopt-sign"'+(m.consent?'':' disabled')+'>Adopt and sign</button>');
  }
  if(m.type==='pick-loop'){
    h=shell('Add "'+m.name+'" to a loop','<div class="pick-list" style="max-height:360px;overflow:auto">'+loops().map(r=>'<div class="pick'+(m.sel===r.id?' on':'')+'" data-a="pl-pick" data-id="'+r.id+'"><b style="flex:1">'+esc(r.data.name)+'</b>'+(m.sel===r.id?I('check'):'')+'</div>').join('')+'</div>','<button class="btn primary" data-a="pl-add"'+(m.sel?'':' disabled')+'>Add</button>');
  }
  if(m.type==='prompt'){
    if(m.ro){h=shell(m.title,'<label class="f">'+esc(m.label)+'<input type="text" id="prompt-v" value="'+esc(m.value||'')+'" readonly onfocus="this.select()"></label><p class="small muted">Select the link and copy it.</p>','<button class="btn primary" data-a="modal-close">Done</button>')}else
    h=shell(m.title,'<form id="prompt-form" data-f="prompt"><label class="f">'+esc(m.label)+(m.options?'<select name="v" id="prompt-v">'+m.options.map(o=>'<option value="'+esc(o[0])+'"'+(o[0]===m.value?' selected':'')+'>'+esc(o[1])+'</option>').join('')+'</select>':'<input type="'+(m.inputType||'text')+'" name="v" id="prompt-v" value="'+esc(m.value||'')+'"'+(m.inputmode?' inputmode="'+m.inputmode+'"':'')+(m.placeholder?' placeholder="'+esc(m.placeholder)+'"':'')+' required>')+'</label>'+(m.extra||'')+'</form>','<button class="btn primary" type="submit" form="prompt-form">'+esc(m.yes||'Save')+'</button>');
  }
  if(m.type==='notify'){
    const opts=[['admins','Notify immediate admins'],['reviewers','Notify reviewers'],['agent','Notify the loop agent'],['none','No one']].concat(MEMBERS.map(x=>[lc(x.email),x.display_name]));
    h=shell('Stage notifications','<p style="margin-bottom:12px">Select who you want to be notified when the stage is changed to "'+esc(m.stageName)+'".</p><div class="pick-list" style="max-height:340px;overflow:auto">'+opts.map(o=>'<label class="pick'+(m.sel.includes(o[0])?' on':'')+'"><input type="checkbox" class="cb" data-c="nt-pick" data-k="'+esc(o[0])+'"'+(m.sel.includes(o[0])?' checked':'')+'>'+(o[0].includes('@')?ava(o[1],28):'')+'<b>'+esc(o[1])+'</b></label>').join('')+'</div>','<button class="btn primary" data-a="nt-save">Save</button>');
  }
  if(m.type==='pw'){
    const intro=m.forced?'<div class="pw-intro">'+I('lock')+'<div><b>Welcome to eKeyLoops, '+esc(ME.display_name)+'.</b><p class="small muted">You signed in with the starting password. Choose your own password to continue. Use at least 8 characters.</p></div></div>':'';
    h=shell(m.forced?'Set your own password':'Change password',intro+'<form id="pw-form" data-f="change-pw"><div class="form-grid"><label class="f full">New password<input type="password" name="pw" id="cpw1" minlength="8" required autocomplete="new-password"></label><label class="f full">Repeat new password<input type="password" name="pw2" id="cpw2" minlength="8" required autocomplete="new-password"></label></div></form>','<button class="btn primary" type="submit" form="pw-form">'+(m.forced?'Save and continue':'Update password')+'</button>');
    if(m.forced)h=h.replace('<button class="x" data-a="modal-close" aria-label="Close">×</button>','').replace('data-a="modal-scrim"','data-a="modal-scrim" data-locked="1"');
  }
  if(m.type==='links'){const l=getR(m.loop);const list=signReqsFor(m.loop,null,m.packet);
    h=shell('Send signing links','<p class="small">Each person gets their own private link. They open it on their phone or computer, agree to sign electronically, and sign. No account is needed. The signed PDF comes back to this loop with a certificate page.</p>'+(m.missing?'<p class="small" style="color:var(--bad)">'+m.missing+' document'+(m.missing>1?'s have':' has')+' no PDF attached, so '+(m.missing>1?'they were':'it was')+' left out of the links.</p>':'')+'<div class="sr-list">'+signRowsHTML(list,m.loop)+'</div><p class="small muted">Email and Text open your own mail or messages app with the link filled in, so it comes from you. People in later steps can be sent their link now; it opens once the earlier step is done.</p>','<button class="btn primary" data-a="modal-close">Done</button>')}
  if(m.type==='confirm'){h=shell(m.title,'<p>'+esc(m.text)+'</p>','<button class="btn ghost" data-a="modal-close">Cancel</button><button class="btn primary" data-a="confirm-yes">'+esc(m.yes||'Confirm')+'</button>')}
  root.innerHTML=h;root.dataset.key=m.type+(m.loop||'')+(m.doc||'');if(keepScroll){const nb=root.querySelector('.modal-b');if(nb)nb.scrollTop=keepScroll}
  if(!m._focused){m._focused=true;const f=root.querySelector('#pf-name,#part-q,#note-text,#ad-name,#prompt-v,#cpw1');if(f)setTimeout(()=>f.focus(),20)}
}

/* ================= main render ================= */
function render(){
  const app=document.getElementById('app');
  if(ui.screen==='loading'){app.innerHTML='<div class="loading">'+INFINITY+'<p>Loading eKeyLoops…</p></div>';renderModal();return}
  if(ui.screen==='error'){app.innerHTML='<div class="loading"><p><b>Could not start eKeyLoops.</b></p><p class="muted">'+esc(ui.err)+'</p><button class="btn" onclick="location.reload()">Try again</button></div>';return}
  if(ui.screen==='login'||ui.screen==='setpw'){app.innerHTML=viewLogin();ui.modal=null;renderModal();return}
  const r=route();let main='';
  if(r.name==='loops')main=viewLoops();
  else if(r.name==='new-loop')main=viewNewLoop();
  else if(r.name==='loop')main=viewLoop(r.id);
  else if(r.name==='tasks')main=viewTasks();
  else if(r.name==='people')main=viewPeople();
  else if(r.name==='templates')main=viewTemplates();
  else if(r.name==='reports')main=viewReports();
  else if(r.name==='activity')main=viewActivity();
  else if(r.name==='notifications')main=viewNotifications();
  else if(r.name==='team')main=viewTeam();
  const a=document.activeElement;const aid=a&&a.id;const pos=aid&&a.selectionStart;const open=[...document.querySelectorAll('details[open]')].map(d=>d.dataset.k);
  app.innerHTML=header(r)+'<main>'+main+'</main>';
  {const old=document.getElementById('drawer-root');if(old)old.parentNode.removeChild(old);if(r.name==='loops'&&ui.ldrawer){const d=document.createElement('div');d.id='drawer-root';d.innerHTML=filterDrawer();document.body.appendChild(d)}}
  if(aid&&!ui.modal){const el=document.getElementById(aid);if(el&&el.tagName==='INPUT'&&!['checkbox','file','date'].includes(el.type)){el.focus();try{if(pos!=null)el.setSelectionRange(pos,pos)}catch(e){}}}
  if(isDocModal(ui.modal)&&!document.querySelector('#modal-root input:focus'))renderModal();
}

/* ================= actions ================= */
function openShare(loopId,docIds){
  const l=getR(loopId).data;const avail=allDocs(l).filter(x=>x.doc.status!=='Signed').map(x=>x.doc.id);
  const docs=(docIds&&docIds.length?docIds:allDocs(l).filter(x=>x.doc.status==='Draft').map(x=>x.doc.id)).filter(x=>avail.includes(x));
  const perm={},s1=[],s2=[];const seen=new Set();
  l.people.forEach(p=>{if(p.pid==='m:'+ME.email||seen.has(p.pid))return;seen.add(p.pid);const signer=SIGNER_ROLES.includes(p.role);const coop=/Agent|Broker/.test(p.role)&&!p.pid.startsWith('m:');perm[p.pid]=coop?'Can Edit in Private':(signer?'Can Sign':'View Only');if(signer)s1.push(p.pid);else if(coop)s2.push(p.pid)});
  ui.modal={type:'share',loop:loopId,docs,perm,steps:[s1,s2].filter(x=>x.length),msg:'Hi, documents for '+l.name+' are ready for your review and signature. Thank you!'};
}
const fileToDataURL=f=>new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>res(fr.result);fr.onerror=rej;fr.readAsDataURL(f)});
function shrinkImage(url,w){return new Promise(res=>{const img=new Image();img.onload=()=>{const W=Math.min(w||900,img.width),H=Math.round(img.height*W/img.width);const c=document.createElement('canvas');c.width=W;c.height=H;c.getContext('2d').drawImage(img,0,0,W,H);try{res(c.toDataURL('image/jpeg',.8))}catch(e){res(url)}};img.onerror=()=>res(url);img.src=url})}
const LIB_L={people:[],details:{},name:'Templates',address:'',mls:''};
const isDocModal=m=>!!m&&(m.type==='doc'||m.type==='libdoc');
/* the doc being viewed: a loop doc, or a library doc shown as one (defaults filled in) */
function docFor(m){
  if(m.type==='libdoc'){const r=getR(m.lib);if(!r)return{};return{r,l:LIB_L,doc:Object.assign({id:r.id,route:[],signed:[],signedAt:{},status:'Draft',pages:1,required:false},r.data,{id:r.id}),lib:true,
    save:(fn,summary)=>mutate(r.id,x=>fn(x),{action:'doc',summary})}}
  const r=getR(m.loop);if(!r)return{};const d=findLoopDoc(r.data,m.doc).d;
  return{r,l:r.data,doc:d,save:(fn,summary)=>mutate(r.id,x=>{const t=findLoopDoc(x,m.doc).d;if(!t)return false;return fn(t)},{action:'doc',summary})}}
const findLoopDoc=(l,docId)=>{for(const f of l.folders){const d=f.docs.find(x=>x.id===docId);if(d)return{f,d}}return{}};
function stageNotify(loop,stage,text){
  const s=stage||{notify:[]};const to=[];
  (s.notify||[]).forEach(n=>{if(n==='admins')MEMBERS.filter(m=>m.role==='admin').forEach(m=>to.push(m.email));else if(n==='reviewers')MEMBERS.filter(m=>m.can_review||m.role==='admin').forEach(m=>to.push(m.email));else if(n==='agent')to.push(loop.data.agent||loop.created_by);else if(n!=='none')to.push(n)});
  notifyEmails(to,text,loop.id);
}
async function uploadPdf(file,prefix){
  if(!/\.pdf$/i.test(file.name)&&file.type!=='application/pdf'){toast(file.name+' is not a PDF.');return null}
  if(file.size>25*1024*1024){toast(file.name+' is larger than 25 MB.');return null}
  const path=prefix+'/'+Date.now().toString(36)+'-'+file.name.replace(/[^\w.\-]+/g,'_');
  const res=await D.upload(path,file);if(!res.ok){toast('Upload failed: '+friendlyErr(res.error));return null}
  return{path,name:file.name,size:file.size};
}
function confirmBox(title,text,yes,then){ui.modal={type:'confirm',title,text,yes,then};renderModal()}
function promptBox(o){ui.modal=Object.assign({type:'prompt'},o);renderModal()}

const A={
  'toggle-pop':(el,e)=>{e.preventDefault();ui.pop=ui.pop===el.dataset.pop?null:el.dataset.pop;if(ui.pop==='notif')setTimeout(setSeen,1500);render()},
  'notif-read-all':()=>{setSeen();kind('notification').filter(n=>(n.data.to||[]).includes(ME.email)&&!(n.data.readBy||[]).includes(ME.email)).forEach(n=>mutate(n.id,d=>{d.readBy=(d.readBy||[]).concat(ME.email)},false));ui.pop=null;render()},
  'notif-open':el=>{const id=el.dataset.id;if(getR(id))mutate(id,d=>{d.readBy=(d.readBy||[]).concat(ME.email)},false);ui.pop=null;const lp=el.dataset.loop;if(lp&&getR(lp)){ui.tab='activity';ui.keepTab=true;if(location.hash!=='#loop-'+lp){location.hash='loop-'+lp;return}}render()},
  'sign-out':async()=>{ui.pop=null;await logAct('logout','signed out',null,null);await D.signOut();ME=null;ui.screen='login';ui.authErr='';render()},
  'open-pw':()=>{ui.pop=null;ui.modal={type:'pw'};render()},
  'reset-demo':()=>{ui.pop=null;confirmBox('Reset preview data','This puts back the example loops, contacts and templates in every open tab of this preview.','Reset',()=>D.resetAll())},
  'confirm-yes':()=>{const m=ui.modal;ui.modal=null;renderModal();m.then&&m.then()},
  'quick-login':el=>{const f=document.getElementById('le');if(f)f.value=el.dataset.email;doLogin(el.dataset.email,'preview')},
  'auth-mode':el=>{ui.authMode=el.dataset.k;ui.authErr='';ui.authOk='';render()},
  'load-starter':async()=>{if(!isAdmin())return;toast('Loading starter templates…');const recs=starterRecords().filter(r=>!getR(r.id));for(const r of recs){R.set(r.id,Object.assign({version:1,created_by:ME.email,updated_by:ME.email,created_at:new Date().toISOString(),updated_at:new Date().toISOString()},r));const res=await D.insert(r);if(res.ok)R.set(r.id,res.rec)}await logAct('template','loaded the starter templates ('+recs.length+' items)',null,null);render();toast('Starter templates ready')},
  'loops-filter':el=>{ui.lf=el.dataset.k;render()},
  'loops-clear':()=>{ui.lf='all';ui.lq='';ui.lfx={arch:'hide',types:[],stages:[]};render()},
  'nt-read':(el,e)=>{if(e.target.closest('a,button'))return;const id=el.dataset.id;const r=getR(id);if(r&&r.kind==='notification'&&!(r.data.readBy||[]).includes(ME.email))mutate(id,d=>{d.readBy=(d.readBy||[]).concat(ME.email)},false);el.classList.remove('unread')},
  'nt-doc':el=>{ui.modal={type:'doc',loop:el.dataset.loop,doc:el.dataset.doc};renderModal()},
  'nt-loop-clear':()=>{ui.nloop=null;render()},
  'nt-all-read':()=>{setSeen();kind('notification').filter(n=>(n.data.to||[]).includes(ME.email)&&!(n.data.readBy||[]).includes(ME.email)).forEach(n=>mutate(n.id,d=>{d.readBy=(d.readBy||[]).concat(ME.email)},false));render();toast('All caught up');SND.play('pop')},
  'pop-close-nav':()=>{ui.pop=null},
  'prof-switch':el=>{const id=el.dataset.k;const p=profileList().find(x=>x.id===id);if(!p)return;const was=curProfile();ui.profile=id;try{localStorage.setItem('ekey-profile-'+ME.email,id)}catch(e){}ui.pop=null;ui.lf='all';ui.nloop=null;
    if(was.id!==id){logAct('profile','switched to the "'+p.name+'" profile',null,null);SND.play('live');toast(p.grp==='mine'?'Back to your own loops':'Now working as '+p.name)}
    const rt=route().name;if(rt==='loop'||rt==='new-loop'){location.hash='loops';return}render()},
  'prof-del':el=>{const r=getR(el.dataset.id);if(!r)return;const n=loops().filter(x=>x.data.profile===r.id).length;confirmBox('Remove profile','Remove the "'+r.data.name+'" profile?'+(n?' Its '+n+' loop'+(n>1?'s':'')+' stay in the team view, where an admin can move them to another profile.':''),'Remove',async()=>{await removeRec(r.id,'removed the "'+r.data.name+'" profile');if(ui.profile===r.id)ui.profile=null;render()})},
  'loops-dir':()=>{ui.ldir=ui.ldir==='asc'?'desc':'asc';render()},
  'lf-open':()=>{ui.ldrawer=true;render();setTimeout(()=>{const d=document.querySelector('.drawer');if(d)d.focus&&d.querySelector('button,input').focus()},30)},
  'lf-close':()=>{ui.ldrawer=false;render()},
  'lf-arch':el=>{ui.lfx.arch=el.dataset.k;render()},
  'lf-clear':()=>{ui.lfx={arch:'hide',types:[],stages:[]};ui.lf='all';render()},
  'lf-save':()=>{const fx=clone(ui.lfx);ui.ldrawer=false;render();promptBox({title:'Save filters',label:'Name this filter',value:'',placeholder:'e.g. My listings under contract',yes:'Save',then:v=>{const a=savedFilters();a.push({name:v.slice(0,40),fx});storeFilters(a);ui.ldrawer=true;render();toast('Saved filter "'+v.slice(0,40)+'"')}})},
  'lf-use':el=>{const f=savedFilters()[+el.dataset.k];if(!f)return;ui.lfx=Object.assign({arch:'hide',types:[],stages:[]},clone(f.fx));ui.lf='all';ui.ldrawer=false;render();toast('Filter: '+f.name)},
  'lf-del':el=>{const a=savedFilters();a.splice(+el.dataset.k,1);storeFilters(a);render()},
  'lview':el=>{ui.lview=el.dataset.k;render()},
  'start-loop':()=>{ui.draft=freshDraft()},
  'wiz-type':el=>{const d=ui.draft;d.type=el.dataset.k;const t=kind('loop_template').find(x=>x.data.type===d.type&&x.data.enabled!==false);d.template=t?t.id:'';render()},
  'wiz-next':()=>{const d=ui.draft;if(d.step===1&&d.name.trim().length<2)return;d.step++;render()},
  'wiz-back':()=>{ui.draft.step--;render()},
  'wiz-cancel':()=>{ui.draft=null},
  'wiz-photo':el=>{ui.draft.photo=el.dataset.k==='upload'?'upload':Number(el.dataset.k);render()},
  'wiz-create':el=>{el.disabled=true;createLoop()},
  'loop-tab':(el,e)=>{e.preventDefault();ui.tab=el.dataset.k;render()},
  'open-share':el=>{openShare(el.dataset.id,el.dataset.doc?[el.dataset.doc]:(el.dataset.selected&&ui.docSel&&ui.docSel.loop===el.dataset.id?ui.docSel.ids:null));renderModal()},
  'doc-sel-clear':()=>{ui.docSel=null;render()},
  'pk-add':el=>{ui.modal.docs.push(el.dataset.id);renderModal()},
  'pk-remove':el=>{ui.modal.docs=ui.modal.docs.filter(x=>x!==el.dataset.id);renderModal()},
  'rc-add':el=>{const m=ui.modal;if(!m.perm[el.dataset.id])m.perm[el.dataset.id]='Can Sign';m.steps.push([el.dataset.id]);renderModal()},
  'rc-remove':el=>{const m=ui.modal;m.steps=m.steps.map(x=>x.filter(p=>p!==el.dataset.id)).filter(x=>x.length);renderModal()},
  'fe-edit':()=>{const m=ui.modal;const l=getR(m.loop).data;const doc=findLoopDoc(l,m.doc).d;m.edit=true;m.fields=clone(doc.fields||[]);m.ops=newOps();m.sel=null;m.place=null;const r=doc.route.find(x=>x.perm!=='View Only');const sp=l.people.find(p=>SIGNER_ROLES.includes(p.role));m.who=r?r.pid:(sp?sp.pid:'');renderModal()},
  'fe-done':()=>{const m=ui.modal;flushFields(m);m.edit=false;m.place=null;m.sel=null;m.menu=false;removeGhost();renderModal()},
  'fe-menu':()=>{ui.modal.menu=!ui.modal.menu;renderModal()},
  'fe-detect':()=>detectFormFields(),
  'lc-price':el=>{const r=getR(el.dataset.id);promptBox({title:'Price',label:(r.data.type==='Listing'?'List price':r.data.type==='Lease'?'Monthly rent':'Purchase price')+' for '+r.data.name,value:r.data.details.price?String(r.data.details.price):'',inputmode:'decimal',placeholder:'e.g. 450000',yes:'Save',then:v=>{const n=Number(String(v).replace(/[^\d.]/g,''));if(!n){toast('Enter a number, like 450000');return}const old=r.data.details.price;mutate(r.id,d=>{d.details.price=n},{action:'details',summary:'set the price of "'+r.data.name+'" to '+money(n)+(old?' (was '+money(old)+')':'')});SND.play('pop')}})},
  'lc-closing':el=>{const r=getR(el.dataset.id);promptBox({title:'Closing date',label:'Closing date for '+r.data.name,value:r.data.details.closeDate||'',inputType:'date',yes:'Save',then:v=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(v)){toast('Pick a date');return}mutate(r.id,d=>{d.details.closeDate=v},{action:'details',summary:'set the closing date of "'+r.data.name+'" to '+fmtDay(v)});SND.play('pop')}})},
  'lc-archive':el=>{const r=getR(el.dataset.id);const sts=STATUSES[r.data.type]||STATUSES.Other;const arch=stageIdx(r.data)===4;
    if(arch){const back=r.data.prevStatus&&sts.includes(r.data.prevStatus)&&r.data.prevStatus!=='Archived'?r.data.prevStatus:sts[0];mutate(r.id,d=>{d.status=back;delete d.prevStatus},{action:'status',summary:'unarchived "'+r.data.name+'" (back to '+back+')'});toast('Unarchived')}
    else{mutate(r.id,d=>{d.prevStatus=d.status;d.status=sts[4]},{action:'status',summary:'archived "'+r.data.name+'"'});toast('Archived. Find it under Filters › Archived.');SND.play('drop')}},
  'lc-bell':el=>{ui.nloop=el.dataset.id;location.hash='notifications'},
  'pf-menu':()=>{ui.modal.fmenu=!ui.modal.fmenu;renderModal()},
  'fill-toggle':async el=>{const m=ui.modal;const r=getR(m.loop);const {d}=findLoopDoc(r.data,m.doc);const f=d&&(d.fields||[]).find(x=>x.id===el.dataset.fid);if(!f)return;
    if(f.type==='radio'&&!f.value&&f.src){const grp=f.src;await mutate(r.id,x=>{const t=findLoopDoc(x,m.doc).d;(t.fields||[]).forEach(g=>{if(g.type==='radio'&&g.src===grp)g.value=g.id===f.id})},{action:'doc',summary:'chose an option for "'+grp+'" on "'+d.name+'"'});renderModal();return}
    await setFieldValue(m.loop,m.doc,f.id,!f.value);renderModal()},
  'pf-download':async()=>{const m=ui.modal;m.fmenu=false;m.amenu=false;if(m.type==='libdoc')await flushFields(m);renderModal();const doc=docFor(m).doc;toast('Preparing the PDF…');
    try{const blob=await buildPdf(doc);const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=doc.name.replace(/[\\/:*?"<>|]+/g,'-')+'.pdf';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);toast('Downloaded '+a.download);logAct('doc','downloaded "'+doc.name+'"',m.type==='libdoc'?{kind:'doc',id:m.lib}:{kind:'loop',id:m.loop},null)}catch(e){console.warn(e);toast('Could not build the PDF: '+(e.message||e))}},
  'pf-print':async()=>{const m=ui.modal;m.fmenu=false;m.amenu=false;if(m.type==='libdoc')await flushFields(m);renderModal();const doc=docFor(m).doc;toast('Preparing to print…');
    try{const blob=await buildPdf(doc);const url=URL.createObjectURL(blob);const fr=document.createElement('iframe');fr.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0';fr.src=url;document.body.appendChild(fr);
      fr.onload=()=>{try{fr.contentWindow.focus();fr.contentWindow.print()}catch(e){window.open(url,'_blank')}setTimeout(()=>{fr.remove();URL.revokeObjectURL(url)},120000)}}catch(e){console.warn(e);toast('Could not build the PDF: '+(e.message||e))}},
  'pf-template':async()=>{const m=ui.modal;m.fmenu=false;renderModal();const doc=findLoopDoc(getR(m.loop).data,m.doc).d;const folders=kind('doc_folder');
    promptBox({title:'Save to templates',label:'Template name',value:doc.name,yes:'Save',options:null,then:async v=>{const name=String(v||'').trim()||doc.name;
      const fields=(doc.fields||[]).filter(f=>!f.flat).map(f=>Object.assign({},f,{id:rid('fld'),who:''}));
      await create('doc',{name,folder:(folders.find(f=>f.data.system)||folders[0]||{}).id||'',required:!!doc.required,provider:'eKey Real Estate',file:doc.file,fields,added:Date.now()},'saved "'+name+'" to the document library, with '+fields.length+' field'+(fields.length===1?'':'s'),'doc');
      toast('Saved "'+name+'" to Templates › Documents');ui.modal={type:'doc',loop:m.loop,doc:m.doc};renderModal()}})},
  'fe-pick':el=>{if(ui.modal)ui.modal.amenu=false;startPlacing(el.dataset.k)},
  'fe-del':()=>{deleteSelectedField()},
  'open-submit':el=>{const r=getR(el.dataset.id);const l=r.data;const fs=l.folders.filter(f=>f.docs.length&&!f.docs.every(x=>x.review==='Approved'));const wf=(fs[0]&&fs[0].workflow)||(kind('workflow')[0]||{}).id||'';ui.modal={type:'submit',loop:r.id,folders:fs.map(f=>f.id),wf,note:''};renderModal()},
  'sub-send':async()=>{const m=ui.modal;const r=getR(m.loop);const wf=getR(m.wf);if(!wf)return;const def=wf.data.stages.find(s=>s.isDefault)||wf.data.stages[0];
    const prev=r.data.review;let stageName=def.name;if(prev&&prev.state==='returned'){const ret=wf.data.stages.find(s=>s.name===prev.stage);if(ret&&ret.resubmit)stageName=ret.resubmit}
    const fnames=r.data.folders.filter(f=>m.folders.includes(f.id)).map(f=>f.name);ui.modal=null;renderModal();
    await mutate(r.id,d=>{d.folders.forEach(f=>{if(m.folders.includes(f.id))f.docs.forEach(x=>{if(x.review!=='Approved')x.review=stageName})});d.review={state:'submitted',workflow:wf.id,stage:stageName,folders:fnames,note:m.note.trim(),at:Date.now(),by:ME.email}},{action:'review',summary:'submitted '+fnames.join(', ')+' for '+wf.data.name+' review in "'+r.data.name+'"'+(m.note.trim()?': "'+m.note.trim()+'"':'')});
    stageNotify(r,wf.data.stages.find(s=>s.name===stageName),memberName(ME.email)+' submitted '+fnames.join(', ')+' for review: '+r.data.name);toast('Submitted for review')},
  'review-stage':el=>{const r=getR(el.dataset.id);const stage=el.dataset.k;const needNote=/Return/i.test(stage);
    const go=async note=>{const wf=getR(r.data.review.workflow);const st=wf&&wf.data.stages.find(s=>s.name===stage);const folders=r.data.review.folders;
      await mutate(r.id,d=>{d.folders.forEach(f=>{if(folders.includes(f.name))f.docs.forEach(x=>{if(x.review&&x.review!=='Approved'||stage!=='Approved')x.review=stage})});d.review={state:needNote?'returned':(/Approved|Closed|Failed/i.test(stage)?'done':'submitted'),workflow:d.review.workflow,stage,folders,note:note||'',at:Date.now(),by:ME.email}},{action:'review',summary:'moved '+folders.join(', ')+' to '+stage+' in "'+r.data.name+'"'+(note?': "'+note+'"':'')});
      stageNotify(r,st,memberName(ME.email)+' moved '+r.data.name+' to '+stage+(note?': '+note:''));toast(stage)};
    if(needNote){ui.modal={type:'note',title:'Return to agent',label:'Note (required)',ph:'What needs fixing?',required:true,yes:'Return',then:go};renderModal()}else go('')},
  'note-ok':()=>{const m=ui.modal;ui.modal=null;renderModal();m.then((m.text||'').trim())},
  'open-add-doc':el=>{ui.modal={type:'add-doc',loop:el.dataset.id,folder:el.dataset.folder||null,sel:[],libFolder:'all'};renderModal()},
  'ad-libf':el=>{ui.modal.libFolder=el.dataset.k;renderModal()},
  'ad-pick':el=>{const m=ui.modal;const k=el.dataset.k;m.sel=m.sel.includes(k)?m.sel.filter(x=>x!==k):m.sel.concat(k);renderModal()},
  'ad-add':async()=>{const m=ui.modal;const r=getR(m.loop);const fid=m.folder||r.data.folders[0].id;const libs=m.sel.map(getR).filter(Boolean);ui.modal=null;renderModal();ui.tab='documents';
    await mutate(r.id,d=>{const f=d.folders.find(x=>x.id===fid)||d.folders[0];libs.forEach(x=>f.docs.push({id:rid('doc'),name:x.data.name,required:!!x.data.required,status:'Draft',review:null,route:[],signed:[],signedAt:{},file:x.data.file||null,fields:(x.data.fields||[]).map(f=>Object.assign({},f,{id:rid('fld')})),pages:3,updated:Date.now()}))},{action:'doc',summary:'added '+libs.map(x=>'"'+x.data.name+'"').join(', ')+' to "'+r.data.name+'"'});toast(libs.length+' document'+(libs.length>1?'s':'')+' added')},
  'open-doc':el=>{ui.modal={type:'doc',loop:el.dataset.id,doc:el.dataset.doc};renderModal()},
  'doc-form':()=>{ui.modal.form=!ui.modal.form;renderModal()},
  'doc-share':()=>{const m=ui.modal;openShare(m.loop,[m.doc]);renderModal()},
  'doc-req':()=>{const m=ui.modal;const r=getR(m.loop);const {d}=findLoopDoc(r.data,m.doc);mutate(r.id,x=>{const t=findLoopDoc(x,m.doc).d;t.required=!t.required},{action:'doc',summary:'marked "'+d.name+'" as '+(d.required?'optional':'required')+' in "'+r.data.name+'"'}).then(()=>renderModal())},
  'doc-delete':()=>{const m=ui.modal;const r=getR(m.loop);const {d}=findLoopDoc(r.data,m.doc);confirmBox('Remove document','Remove "'+d.name+'" from this loop? The activity log keeps a record.','Remove',()=>mutate(r.id,x=>{x.folders.forEach(f=>f.docs=f.docs.filter(y=>y.id!==m.doc))},{action:'doc',summary:'removed "'+d.name+'" from "'+r.data.name+'"'}))},
  'sign-as':el=>{const m=ui.modal;ui.modal={type:'adopt',loop:m.loop,doc:m.doc,pid:el.dataset.pid,name:person(el.dataset.pid).name,consent:false};renderModal()},
  'adopt-back':()=>{const m=ui.modal;ui.modal={type:'doc',loop:m.loop,doc:m.doc};renderModal()},
  'adopt-sign':async()=>{const m=ui.modal;const r=getR(m.loop);const c=person(m.pid);const {d}=findLoopDoc(r.data,m.doc);let completed=false,next=null;
    ui.modal={type:'doc',loop:m.loop,doc:m.doc};renderModal();
    await mutate(r.id,x=>{const doc=findLoopDoc(x,m.doc).d;if(!doc.signed.includes(m.pid))doc.signed.push(m.pid);doc.signedAt=doc.signedAt||{};doc.signedAt[m.pid]={at:Date.now(),by:ME.email,name:m.name};doc.updated=Date.now();const need=doc.route.filter(q=>q.perm!=='View Only');if(need.every(q=>doc.signed.includes(q.pid))){doc.status='Signed';completed=true}else{const rest=need.filter(q=>!doc.signed.includes(q.pid));next=Math.min(...rest.map(q=>q.step))}},{action:'signed',summary:'recorded '+c.name+' signing "'+d.name+'" in "'+r.data.name+'"'});
    if(completed){notifyEmails([r.data.agent],d.name+' is fully signed in '+r.data.name,r.id);toast(d.name+' is fully signed')}else toast(c.name+' signed'+(next?'. Step '+next+' is next':''));
    const mine=signReqsFor(r.id,m.doc).filter(x=>x.pid===m.pid&&['ready','opened','waiting'].includes(x.status)&&(x.doc_ids||[]).length===1);for(const x of mine){await D.setSign(x.token,{status:'void'});D.signEvent(x.token,r.id,'recorded as signed in the app')}
    if(next)for(const x of signReqsFor(r.id,m.doc).filter(x=>x.status==='waiting'&&x.step<=next))await D.setSign(x.token,{status:'ready'});
    renderModal()},
  'share-send':async()=>{const m=ui.modal;const r=getR(m.loop);const steps=m.steps.filter(x=>x.length);const route=steps.flatMap((st,i)=>st.map(pid=>({pid,perm:m.perm[pid]||'Can Sign',step:i+1})));
    if(!m.docs.length){toast('Add at least one document to the packet');return}if(!route.length){toast('Put at least one person in a step');return}
    const byId=Object.fromEntries(allDocs(r.data).map(x=>[x.doc.id,x.doc]));const names=m.docs.map(x=>byId[x].name);const pk=rid('pk');const docs=m.docs.slice();ui.modal=null;renderModal();ui.tab='documents';ui.docSel=null;
    const stepText=steps.map((st,i)=>'step '+(i+1)+': '+st.map(pid=>person(pid).name+' ('+(m.perm[pid]||'Can Sign')+')').join(' + ')).join('; ');
    await mutate(r.id,d=>{d.packets=(d.packets||[]).concat({id:pk,name:'Packet '+((d.packets||[]).length+1),docs,route,msg:m.msg,at:Date.now(),by:ME.email});docs.forEach((x,i)=>{const doc=findLoopDoc(d,x).d;if(!doc)return;doc.status=route.some(q=>q.perm!=='View Only')?'Shared':'Draft';doc.route=route;doc.signed=[];doc.signedAt={};doc.packet={id:pk,pos:i+1,of:docs.length};doc.updated=Date.now();if(doc.review==='Approved')doc.review=null})},{action:'shared',summary:'shared a packet of '+names.length+' in "'+r.data.name+'": '+names.map((n,i)=>(i+1)+'. '+n).join(', ')+'. Order: '+stepText});
    notifyEmails(route.filter(q=>q.pid.startsWith('m:')&&q.step===1).map(q=>q.pid.slice(2)),memberName(ME.email)+' shared '+names.length+' document'+(names.length>1?'s':'')+' for you to sign in '+r.data.name,r.id);
    const withFile=docs.filter(x=>byId[x]&&byId[x].file);
    const signers=route.filter(q=>q.perm!=='View Only');
    if(D.mode==='live'||D.mode==='preview'){
      if(!withFile.length){toast('Shared. Attach the PDFs to send them for e-signature.');return}
      const first=Math.min(...signers.map(q=>q.step));
      const rows=signers.map(q=>{const c=person(q.pid);return{token:newToken(),loop_id:r.id,packet_id:pk,doc_ids:withFile,pid:q.pid,signer_name:c.name||'Signer',signer_email:c.email||null,step:q.step,status:q.step===first?'ready':'waiting'}});
      if(rows.length){const res=await D.addSign(rows);if(!res.ok){toast('Shared, but the signing links could not be created: '+friendlyErr(res.error));return}rows.forEach(x=>SIGNREQ.set(x.token,Object.assign({created_by:ME.email,created_at:new Date().toISOString()},x)));for(const x of rows)D.signEvent(x.token,r.id,'sent');
        ui.modal={type:'links',loop:r.id,packet:pk,missing:withFile.length<docs.length?docs.length-withFile.length:0};renderModal();SND.play('sent');return}
    }
    toast(steps.length>1?'Shared. Step 1 signs first':'Shared')},
  'open-add-participant':el=>{ui.modal={type:'participant',loop:el.dataset.id,sel:null,role:'Buyer',q:''};renderModal()},
  'part-pick':el=>{const m=ui.modal;m.sel=el.dataset.id;const c=person(m.sel);if(c.role&&ROLES.includes(c.role))m.role=c.role;renderModal()},
  'part-add':async()=>{const m=ui.modal;const r=getR(m.loop);const c=person(m.sel);ui.modal=null;renderModal();await mutate(r.id,d=>{d.people.push({id:rid('p'),pid:m.sel,role:m.role})},{action:'people',summary:'added '+c.name+' as '+m.role+' to "'+r.data.name+'"'});toast('Added to loop')},
  'part-new':()=>{const m=ui.modal;ui.modal={type:'person',forLoop:m.loop,role:m.role};renderModal()},
  'remove-person':el=>{const r=getR(el.dataset.id);const p=r.data.people.find(x=>x.id===el.dataset.p);const c=person(p.pid);confirmBox('Remove person','Remove '+c.name+' from this loop?','Remove',()=>mutate(r.id,d=>{d.people=d.people.filter(x=>x.id!==p.id)},{action:'people',summary:'removed '+c.name+' ('+p.role+') from "'+r.data.name+'"'}))},
  'load-tasklist':async el=>{const r=getR(el.dataset.id);const tl=getR(document.getElementById('load-tl-'+r.id).value);if(!tl)return;await mutate(r.id,d=>{tl.data.items.forEach(it=>d.tasks.push({id:rid('t'),title:it.title,due:iso(Number(it.offset)||0),done:false,assignee:ME.email,list:tl.data.name}))},{action:'task',summary:'loaded task list "'+tl.data.name+'" into "'+r.data.name+'"'});toast(tl.data.name+' loaded')},
  'task-del':el=>{const scope=el.dataset.scope,id=el.dataset.id;if(scope==='ptask'){removeRec(id,'deleted a personal task');return}const r=getR(scope);const t=r.data.tasks.find(x=>x.id===id);mutate(r.id,d=>{d.tasks=d.tasks.filter(x=>x.id!==id)},{action:'task',summary:'deleted task "'+t.title+'" from "'+r.data.name+'"'})},
  'tasks-view':el=>{ui.tv=el.dataset.k;render()},
  'people-view':(el,e)=>{ui.pv=el.dataset.k;if(el.tagName==='A'&&location.hash==='#people')e.preventDefault();render()},
  'open-person':el=>{ui.modal={type:'person',id:el.dataset.id||null};renderModal()},
  'person-delete':el=>{const id=el.dataset.id;const inUse=loops().some(r=>r.data.people.some(p=>p.pid===id));if(inUse){toast('This person is on a loop. Remove them from the loop first.');return}ui.modal=null;removeRec(id);renderModal()},
  'open-provider':el=>{ui.modal={type:'provider',k:el.dataset.k,sel:null};renderModal()},
  'prov-pick':el=>{ui.modal.sel=el.dataset.id;renderModal()},
  'prov-save':async()=>{const m=ui.modal;ui.modal=null;renderModal();if(!m.sel)return;await saveProvider(m.k,m.sel)},
  'prov-clear':async()=>{const m=ui.modal;ui.modal=null;renderModal();await saveProvider(m.k,null)},
  'prov-new':()=>{ui.modal={type:'person',forProvider:ui.modal.k};renderModal()},
  'tpl-view':el=>{ui.tpl=el.dataset.k;render()},
  'new-tpl':()=>promptBox({title:'New loop template',label:'Template name',yes:'Create',extra:'<label class="f" style="margin-top:12px">Transaction type<select name="type" id="prompt-type">'+Object.keys(STATUSES).map(t=>'<option>'+t+'</option>').join('')+'</select></label>',then:async(v,data)=>{const id=await create('loop_template',{name:v,type:data.type,enabled:false,folders:[{id:rid('f'),name:'Documents',workflow:'',docs:[]}],people:[],taskLists:[],roles:[data.type==='Purchase'?'Buying Agent':'Listing Agent']},'created loop template "'+v+'"','template');if(id){ui.tpl='lt:'+id;render()}}}),
  'tpl-enable':el=>tplMut(el.dataset.id,t=>{t.enabled=true},'enabled'),
  'tpl-toggle':el=>{const t=getR(el.dataset.id).data;tplMut(el.dataset.id,x=>{x.enabled=x.enabled===false},t.enabled===false?'enabled':'disabled')},
  'tpl-rm-folder':el=>tplMut(el.dataset.id,t=>{t.folders=t.folders.filter(f=>f.id!==el.dataset.f)},'removed a folder from'),
  'tpl-rm-doc':el=>tplMut(el.dataset.id,t=>{const f=t.folders.find(x=>x.id===el.dataset.f);f.docs=f.docs.filter(d=>d.id!==el.dataset.d)},'removed a document from'),
  'tpl-doc-req':el=>tplMut(el.dataset.id,t=>{const d=t.folders.find(x=>x.id===el.dataset.f).docs.find(x=>x.id===el.dataset.d);d.required=!d.required},'changed required documents in'),
  'tpl-rm-person':el=>tplMut(el.dataset.id,t=>{t.people=t.people.filter(p=>p!==el.dataset.p)},'removed a person from'),
  'tpl-rm-tl':el=>tplMut(el.dataset.id,t=>{t.taskLists=t.taskLists.filter(x=>x!==el.dataset.k)},'removed a task list from'),
  'tpl-rm-role':el=>tplMut(el.dataset.id,t=>{t.roles=t.roles.filter(x=>x!==el.dataset.k)},'removed role '+el.dataset.k+' from'),
  'tpl-delete':el=>{const r=getR(el.dataset.id);confirmBox('Delete template','Delete "'+r.data.name+'"? Loops already created from it keep their documents and tasks.','Delete',async()=>{await removeRec(r.id,'deleted loop template "'+r.data.name+'"');ui.tpl='loops';render()})},
  'loop-from-tpl':el=>{const t=getR(el.dataset.id).data;ui.draft=freshDraft();ui.draft.type=t.type in STATUSES?t.type:'Other';ui.draft.template=el.dataset.id;location.hash='new-loop'},
  'new-doc-folder':()=>promptBox({title:'New document folder',label:'Folder name',yes:'Create',then:async v=>{const id=await create('doc_folder',{name:v},'created document folder "'+v+'"','template');if(id){ui.tpl='df:'+id;render()}}}),
  'lib-add-name':el=>promptBox({title:'Add a document',label:'Document name',yes:'Add',extra:'<label class="chk" style="margin-top:12px"><input type="checkbox" class="cb" name="required" id="prompt-req" checked><span>Required</span></label>',then:(v,data)=>create('doc',{name:v,folder:el.dataset.f,required:!!data.required,provider:'eKey Real Estate',added:Date.now()},'added "'+v+'" to the document library','doc')}),
  'lib-req':el=>{const r=getR(el.dataset.id);mutate(r.id,d=>{d.required=!d.required},{action:'doc',summary:'marked library document "'+r.data.name+'" as '+(r.data.required?'optional':'required')})},
  'lib-del':el=>{const r=getR(el.dataset.id);confirmBox('Delete document','Delete "'+r.data.name+'" from the library? Loops that already use it keep their copy.','Delete',()=>removeRec(r.id,'deleted "'+r.data.name+'" from the document library'))},
  'lib-open':el=>{const x=getR(el.dataset.id);if(!x)return;ui.modal={type:'libdoc',lib:x.id,doc:x.id,edit:true,fields:clone(x.data.fields||[]),ops:newOps(),sel:null,place:null,who:''};renderModal()},
  'ld-back':async()=>{const m=ui.modal;await flushFields(m);removeGhost();ui.modal=null;renderModal()},
  'ld-fmenu':()=>{const m=ui.modal;m.fmenu=!m.fmenu;m.amenu=false;renderModal()},
  'ld-amenu':()=>{const m=ui.modal;m.amenu=!m.amenu;m.fmenu=false;renderModal()},
  'ld-unsel':()=>{ui.modal.sel=null;renderModal()},
  'ld-save':async()=>{const m=ui.modal;{const ae=document.activeElement;if(ae&&ae.matches&&ae.matches('#modal-root input'))ae.blur()}m.fmenu=false;const n=m.ops.placed+m.ops.moved+m.ops.resized+m.ops.removed+m.ops.changed;await flushFields(m);m.savedAt=Date.now();renderModal();toast(n?'Saved':'Everything is saved');SND.play('success')},
  'ld-to-loop':async()=>{const m=ui.modal;await flushFields(m);removeGhost();const x=getR(m.lib);ui.modal={type:'pick-loop',lib:x.id,name:x.data.name,sel:null,back:m.lib};renderModal()},
  'ld-rename':()=>{const m=ui.modal;const x=getR(m.lib);promptBox({title:'Rename document',label:'Document name',value:x.data.name,yes:'Rename',then:async v=>{const name=String(v||'').trim();if(name&&name!==x.data.name)await mutate(x.id,d=>{d.name=name},{action:'doc',summary:'renamed library document "'+x.data.name+'" to "'+name+'"'});A['lib-open']({dataset:{id:x.id}})}})},
  'ld-clear':()=>{const m=ui.modal;if(!m.fields.length)return;m.fmenu=false;const n=m.fields.length;m.fields=[];m.sel=null;m.ops.removed+=n;queueFieldSave();renderModal();toast('Removed '+n+' field'+(n===1?'':'s'))},
  'ld-delete':()=>{const m=ui.modal;const x=getR(m.lib);confirmBox('Delete document','Delete "'+x.data.name+'" from the library? Loops that already use it keep their copy.','Delete',()=>removeRec(x.id,'deleted "'+x.data.name+'" from the document library'))},
  'lib-to-loop':el=>{const x=getR(el.dataset.id);ui.modal={type:'pick-loop',lib:x.id,name:x.data.name,sel:null};renderModal()},
  'pl-pick':el=>{ui.modal.sel=el.dataset.id;renderModal()},
  'pl-add':async()=>{const m=ui.modal;const r=getR(m.sel);const x=getR(m.lib);ui.modal=m.back&&getR(m.back)?{type:'libdoc',lib:m.back,doc:m.back,edit:true,fields:clone(x.data.fields||[]),ops:newOps(),sel:null,place:null,who:''}:null;renderModal();await mutate(r.id,d=>{d.folders[0].docs.push({id:rid('doc'),name:x.data.name,required:!!x.data.required,status:'Draft',review:null,route:[],signed:[],signedAt:{},file:x.data.file||null,fields:(x.data.fields||[]).map(f=>Object.assign({},f,{id:rid('fld')})),pages:3,updated:Date.now()})},{action:'doc',summary:'added "'+x.data.name+'" to "'+r.data.name+'"'});toast('Added to '+r.data.name)},
  'open-file':async el=>{const u=await D.fileUrl(el.dataset.path);if(u){const a=document.createElement('a');a.href=u;a.target='_blank';a.rel='noopener';document.body.appendChild(a);a.click();a.remove()}else toast('Could not open the file.')},
  'tl-del':el=>{const r=getR(el.dataset.id);confirmBox('Delete task list','Delete "'+r.data.name+'"?','Delete',async()=>{await removeRec(r.id,'deleted task list "'+r.data.name+'"');kind('loop_template').filter(t=>t.data.taskLists.includes(r.id)).forEach(t=>mutate(t.id,d=>{d.taskLists=d.taskLists.filter(x=>x!==r.id)},false))})},
  'tl-rm-item':el=>{const r=getR(el.dataset.id);const it=r.data.items.find(x=>x.id===el.dataset.k);mutate(r.id,d=>{d.items=d.items.filter(x=>x.id!==el.dataset.k)},{action:'template',summary:'removed "'+it.title+'" from task list "'+r.data.name+'"'})},
  'clause-copy':el=>{const c=getR(el.dataset.id).data;const fallback=()=>{selectText('clause-'+el.dataset.id);toast('Press Ctrl+C or ⌘C to copy')};try{navigator.clipboard.writeText(c.body).then(()=>toast('Clause copied'),fallback)}catch(e){fallback()}},
  'clause-del':el=>{const r=getR(el.dataset.id);confirmBox('Delete clause','Delete "'+r.data.title+'"?','Delete',()=>removeRec(r.id,'deleted clause "'+r.data.title+'"'))},
  'new-wf':()=>promptBox({title:'New workflow',label:'Workflow name',yes:'Create',then:async v=>{const id=await create('workflow',{name:v,stages:[{id:rid('st'),name:'Needs Review',isDefault:true,resubmit:'',notify:['reviewers']},{id:rid('st'),name:'Returned to Agent',resubmit:'Needs Review',notify:['agent']},{id:rid('st'),name:'Approved',notify:['agent']}]},'created workflow "'+v+'"','template');if(id){ui.tpl='wf:'+id;render()}}}),
  'wf-add-stage':el=>promptBox({title:'Add stage',label:'Stage name',yes:'Add',then:v=>wfMut(el.dataset.id,w=>{w.stages.push({id:rid('st'),name:v,isDefault:false,resubmit:'',notify:[]})},'added stage "'+v+'" to')}),
  'wf-rename':el=>{const w=getR(el.dataset.id).data;const s=w.stages.find(x=>x.id===el.dataset.k);promptBox({title:'Rename stage',label:'Stage name',value:s.name,yes:'Rename',then:v=>wfMut(el.dataset.id,x=>{x.stages.find(y=>y.id===s.id).name=v},'renamed stage "'+s.name+'" to "'+v+'" in')})},
  'wf-default':el=>wfMut(el.dataset.id,w=>{w.stages.forEach(s=>s.isDefault=s.id===el.dataset.k)},'changed the default stage in'),
  'wf-resubmit':el=>{const w=getR(el.dataset.id).data;const s=w.stages.find(x=>x.id===el.dataset.k);promptBox({title:'Resubmit logic',label:'When an agent resubmits from "'+s.name+'", change status to',options:[['','Keep the default stage']].concat(w.stages.filter(x=>x.id!==s.id).map(x=>[x.name,x.name])),value:s.resubmit||'',yes:'Save',then:v=>wfMut(el.dataset.id,x=>{x.stages.find(y=>y.id===s.id).resubmit=v},'set resubmit logic for "'+s.name+'" in')})},
  'wf-notify':el=>{const w=getR(el.dataset.id).data;const s=w.stages.find(x=>x.id===el.dataset.k);ui.modal={type:'notify',wf:el.dataset.id,stage:s.id,stageName:s.name,sel:(s.notify||[]).slice()};renderModal()},
  'nt-save':()=>{const m=ui.modal;ui.modal=null;renderModal();wfMut(m.wf,w=>{w.stages.find(s=>s.id===m.stage).notify=m.sel},'changed notifications for "'+m.stageName+'" in')},
  'wf-rm-stage':el=>{const w=getR(el.dataset.id).data;const s=w.stages.find(x=>x.id===el.dataset.k);confirmBox('Remove stage','Remove "'+s.name+'" from this workflow?','Remove',()=>wfMut(el.dataset.id,x=>{x.stages=x.stages.filter(y=>y.id!==s.id)},'removed stage "'+s.name+'" from'))},
  'mem-remove':el=>{const e=el.dataset.email;confirmBox('Remove from team','Remove '+memberName(e)+' ('+e+')? They will lose access immediately.','Remove',async()=>{const res=await D.removeMember(e);if(!res.ok){toast(friendlyErr(res.error));return}MEMBERS=MEMBERS.filter(m=>lc(m.email)!==lc(e));await logAct('member','removed '+memberName(e)+' ('+e+') from the team',null,[{path:e,from:'team member',to:null}]);render()})},
  'snd-toggle':()=>{SND.set(!SND.on());if(SND.on())SND.play('pop');renderHeaderOnly()},
  'sl-email':async el=>{const x=SIGNREQ.get(el.dataset.t);if(!x||!x.signer_email)return;const m=signMessage(x);openExternal('mailto:'+encodeURIComponent(x.signer_email)+'?subject='+encodeURIComponent(m.subject)+'&body='+encodeURIComponent(m.body));D.signEvent(x.token,x.loop_id,'emailed');await logAct('sign','emailed a signing link to '+x.signer_name+(x.signer_email?' ('+x.signer_email+')':''),{kind:'loop',id:x.loop_id},null)},
  'sl-text':async el=>{const x=SIGNREQ.get(el.dataset.t);if(!x)return;const c=person(x.pid);const m=signMessage(x);openExternal('sms:'+(c.phone?encodeURIComponent(c.phone):'')+'?&body='+encodeURIComponent(m.subject+'. '+signLink(x.token)));D.signEvent(x.token,x.loop_id,'texted');await logAct('sign','texted a signing link to '+x.signer_name,{kind:'loop',id:x.loop_id},null)},
  'sl-copy':async el=>{const x=SIGNREQ.get(el.dataset.t);if(!x)return;try{await navigator.clipboard.writeText(signLink(x.token));toast('Signing link for '+x.signer_name+' copied')}catch(e){ui.modal={type:'prompt',title:'Copy this link',label:'Signing link for '+x.signer_name,value:signLink(x.token),ro:true};renderModal()}D.signEvent(x.token,x.loop_id,'link copied')},
  'sl-void':el=>{const x=SIGNREQ.get(el.dataset.t);if(!x)return;const back=ui.modal;confirmBox('Cancel this signing link?','The link for '+x.signer_name+' will stop working. You can share the document again to send a new one.','Cancel link',async()=>{await D.setSign(x.token,{status:'void'});x.status='void';D.signEvent(x.token,x.loop_id,'voided');await logAct('sign','cancelled the signing link for '+x.signer_name,{kind:'loop',id:x.loop_id},null);ui.modal=back;renderModal()})},
  'sl-audit':async()=>{const m=ui.modal;const toks=signReqsFor(m.loop,m.doc).map(x=>x.token);m.audit='loading';renderModal();m.audit=await D.signEvents(toks);renderModal()},
  'modal-close':()=>{if(ui.modal&&ui.modal.forced)return;closeModal()},
  'modal-scrim':(el,e)=>{if(e.target===el&&!el.dataset.locked)closeModal()}
};
function tplMut(id,fn,verb){const r=getR(id);return mutate(id,fn,{action:'template',summary:verb+' loop template "'+r.data.name+'"'})}
function wfMut(id,fn,verb){const r=getR(id);return mutate(id,fn,{action:'template',summary:verb+' the '+r.data.name+' workflow'})}
async function saveProvider(k,cid){
  let pr=kind('providers')[0];
  if(!pr){const id=await create('providers',{map:{}},false);pr=getR(id)}
  const c=cid?person(cid):null;
  await mutate(pr.id,d=>{d.map=d.map||{};if(cid)d.map[k]=cid;else delete d.map[k]},{action:'people',summary:cid?'set '+c.name+' as the trusted '+k+' provider':'removed the trusted '+k+' provider'});
}
async function saveMemberField(email,patch,summary,changes){
  const m=member(email);const next=Object.assign({},m,patch);delete next.created_at;
  const res=await D.saveMember({email:next.email,display_name:next.display_name,role:next.role,can_review:!!next.can_review});
  if(!res.ok){toast(friendlyErr(res.error));render();return}
  Object.assign(m,patch);if(lc(email)===ME.email)Object.assign(ME,patch);
  await logAct('member',summary,null,changes);render();
}
function selectText(id){const el=document.getElementById(id);if(!el)return;const r=document.createRange();r.selectNodeContents(el);const s=getSelection();s.removeAllRanges();s.addRange(r)}

function vizTip(e){const t=e.target.closest&&e.target.closest('.vhit');let tip=document.getElementById('viz-tip');
  document.querySelectorAll('.vhit.on').forEach(x=>{if(x!==t)x.classList.remove('on')});
  if(!t){if(tip)tip.hidden=true;return}
  if(!tip){tip=document.createElement('div');tip.id='viz-tip';tip.setAttribute('role','tooltip');document.body.appendChild(tip)}
  t.classList.add('on');tip.innerHTML=t.dataset.tip;tip.hidden=false;const r=t.getBoundingClientRect();const x=e.clientX||r.left+r.width/2,y=e.clientY||r.top+20;
  const tw=tip.offsetWidth,th=tip.offsetHeight;tip.style.left=Math.max(8,Math.min(innerWidth-tw-8,x+14))+'px';tip.style.top=Math.max(8,Math.min(innerHeight-th-8,y-th-12))+'px'}
let vizNarrow=innerWidth<640;window.addEventListener('resize',()=>{const n=innerWidth<640;if(n!==vizNarrow){vizNarrow=n;if(ui.screen==='app'&&route().name==='reports')render()}});
document.addEventListener('pointermove',vizTip);document.addEventListener('focusin',vizTip);document.addEventListener('scroll',()=>{const t=document.getElementById('viz-tip');if(t)t.hidden=true},true);
document.addEventListener('click',e=>{
  if(fieldClick(e))return;
  const el=e.target.closest('[data-a]');
  if(!el){if(ui.pop&&!e.target.closest('.pop')){ui.pop=null;renderHeaderOnly()}return}
  const fn=A[el.dataset.a];if(!fn)return;
  if(el.tagName==='BUTTON'&&el.type!=='submit')e.preventDefault();
  if(ui.pop&&el.dataset.a!=='toggle-pop'&&!el.closest('.pop'))ui.pop=null;
  fn(el,e);
});
document.addEventListener('keydown',e=>{
  if(ui.modal&&ui.modal.type==='libdoc'){const m=ui.modal;
    if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='s'){e.preventDefault();A['ld-save']();return}
    if(e.key==='Escape'&&(m.fmenu||m.amenu)){e.preventDefault();m.fmenu=m.amenu=false;renderModal();return}
    if(e.key==='Escape'){e.preventDefault();const ae=document.activeElement;if(ae&&ae.matches&&ae.matches('#modal-root input,#modal-root select'))ae.blur();if(m.place||m.sel){m.place=null;m.sel=null;removeGhost();renderModal()}else A['ld-back']();return}}
  if(fieldKey(e)||handleKeyMove(e))return;
  if(e.key==='Escape'){if(ui.modal&&ui.modal.forced)return;if(ui.modal)closeModal();else if(ui.pop){ui.pop=null;renderHeaderOnly()}else if(ui.ldrawer){ui.ldrawer=false;render()}}
  if(e.key==='Enter'&&e.target.matches&&e.target.matches('tr[data-a]'))A[e.target.dataset.a](e.target,e);
});

const C={
  'loops-q':el=>{ui.lq=el.value;render()},
  'loops-sort':el=>{ui.ls=el.value;render()},
  'rep-tf':el=>{ui.rtf=el.value;render()},
  'loop-profile':el=>{const r=getR(el.dataset.id);const old=loopProfile(r),nv=el.value;if(old===nv)return;mutate(r.id,d=>{d.profile=nv},{action:'profile',summary:'moved "'+r.data.name+'" from the "'+profileName(old)+'" profile to "'+profileName(nv)+'"'});toast('Moved to '+profileName(nv));SND.play('drop')},
  'prof-access':el=>{const r=getR(el.dataset.id);const e=lc(el.dataset.email);const on=el.checked;mutate(r.id,d=>{const a=(d.access||[]).map(lc).filter(x=>x!==e);if(on)a.push(e);d.access=a},{action:'profile',summary:(on?'gave ':'removed ')+memberName(e)+(on?' access to':' from')+' the "'+r.data.name+'" profile'})},
  'prof-name':el=>{const r=getR(el.dataset.id);const v=el.value.trim();if(!v||v===r.data.name)return;const old=r.data.name;mutate(r.id,d=>{d.name=v},{action:'profile',summary:'renamed profile "'+old+'" to "'+v+'"'})},
  'prof-title':el=>{const r=getR(el.dataset.id);const v=el.value.trim();mutate(r.id,d=>{d.title=v},false)},
  'nt-range':el=>{ui.nrange=el.value==='all'?'all':Number(el.value);render()},
  'lf-type':el=>{const a=ui.lfx.types;const k=el.dataset.k;ui.lfx.types=el.checked?a.concat(k):a.filter(x=>x!==k);render()},
  'lf-stage':el=>{const a=ui.lfx.stages;const k=el.dataset.k;ui.lfx.stages=el.checked?a.concat(k):a.filter(x=>x!==k);render()},
  'people-q':el=>{ui.pq=el.value;render()},
  'act-filter':el=>{ui.actFilter=el.value;render()},
  'act-who':el=>{ui.actWho=el.value;render()},
  'wiz-name':el=>{ui.draft.name=el.value;const b=document.getElementById('wiz-next');if(b)b.disabled=el.value.trim().length<2},
  'wiz-tpl':el=>{ui.draft.template=el.value},
  'wiz-file':async el=>{const f=el.files&&el.files[0];if(!f)return;ui.draft.upload=await shrinkImage(await fileToDataURL(f),900);ui.draft.uploadFile=true;ui.draft.photo='upload';render()},
  'loop-photo':async el=>{const f=el.files&&el.files[0];if(!f)return;const r=getR(el.dataset.id);const url=await shrinkImage(await fileToDataURL(f),900);let val=url;
    if(D.mode==='live'){const path='photos/'+r.id+'-'+Date.now().toString(36)+'.jpg';const blob=await (await fetch(url)).blob();const up=await D.upload(path,new File([blob],'photo.jpg',{type:'image/jpeg'}));if(!up.ok){toast('Upload failed');return}signedUrlCache[path]=url;val=path}else{val=await shrinkImage(url,640)}
    mutate(r.id,d=>{d.photo=val},{action:'updated',summary:'changed the photo of "'+r.data.name+'"'})},
  'loop-status':el=>{const r=getR(el.dataset.id);const old=r.data.status,nv=el.value;mutate(r.id,d=>{d.status=nv;if(/Under Contract|Lease Signed/.test(nv)&&!d.details.contractDate)d.details.contractDate=todayIso()},{action:'status',summary:'changed status of "'+r.data.name+'" from '+old+' to '+nv});notifyEmails([r.data.agent],memberName(ME.email)+' changed '+r.data.name+' to '+nv,r.id)},
  'loop-type':el=>{const r=getR(el.dataset.id);const old=r.data.type,nv=el.value;mutate(r.id,d=>{const i=Math.max(0,stageIdx(d));d.type=nv;d.status=(STATUSES[nv]||STATUSES.Other)[i]},{action:'status',summary:'changed transaction type of "'+r.data.name+'" from '+old+' to '+nv})},
  'person-role':el=>{const r=getR(el.dataset.id);const p=r.data.people.find(x=>x.id===el.dataset.p);const c=person(p.pid);const old=p.role,nv=el.value;mutate(r.id,d=>{d.people.find(x=>x.id===p.id).role=nv},{action:'people',summary:'changed '+c.name+'\'s role from '+old+' to '+nv+' in "'+r.data.name+'"'})},
  'task-toggle':el=>{const scope=el.dataset.scope,id=el.dataset.id,on=el.checked;
    if(scope==='ptask'){mutate(id,d=>{d.done=on},{action:'task',summary:(on?'completed':'reopened')+' a personal task'});return}
    const r=getR(scope);const t=r.data.tasks.find(x=>x.id===id);mutate(r.id,d=>{const x=d.tasks.find(y=>y.id===id);x.done=on;x.doneBy=on?ME.email:null;x.doneAt=on?Date.now():null},{action:'task',summary:(on?'completed':'reopened')+' task "'+t.title+'" in "'+r.data.name+'"'})},
  'part-q':el=>{ui.modal.q=el.value;renderModal();const i=document.getElementById('part-q');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length)}},
  'part-role':el=>{ui.modal.role=el.value},
  'ad-folder':el=>{ui.modal.folder=el.value},
  'ad-file':async el=>{const m=ui.modal;const r=getR(m.loop);const fid=m.folder||r.data.folders[0].id;const files=[...el.files];ui.modal=null;renderModal();toast('Uploading '+files.length+' file'+(files.length>1?'s':'')+'…');
    const ups=[];for(const f of files){const u=await uploadPdf(f,'loops/'+r.id);if(u)ups.push(u)}if(!ups.length)return;
    await mutate(r.id,d=>{const f=d.folders.find(x=>x.id===fid)||d.folders[0];ups.forEach(u=>f.docs.push({id:rid('doc'),name:u.name.replace(/\.pdf$/i,''),required:false,status:'Draft',review:null,route:[],signed:[],signedAt:{},file:u,pages:1,updated:Date.now()}))},{action:'doc',summary:'uploaded '+ups.map(u=>'"'+u.name+'"').join(', ')+' to "'+r.data.name+'"'});ui.tab='documents';toast(ups.length+' PDF'+(ups.length>1?'s':'')+' added')},
  'doc-file':async el=>{const m=ui.modal;const r=getR(m.loop);const f=el.files[0];if(!f)return;toast('Uploading…');const u=await uploadPdf(f,'loops/'+r.id);if(!u)return;const {d}=findLoopDoc(r.data,m.doc);await mutate(r.id,x=>{const doc=findLoopDoc(x,m.doc).d;doc.file=u;doc.updated=Date.now()},{action:'doc',summary:'attached "'+u.name+'" to "'+d.name+'" in "'+r.data.name+'"'});ui.modal.form=false;renderModal()},
  'share-perm':el=>{ui.modal.perm[el.dataset.id]=el.value},
  'doc-sel':el=>{const lp=el.dataset.loop;if(!ui.docSel||ui.docSel.loop!==lp)ui.docSel={loop:lp,ids:[]};ui.docSel.ids=el.checked?ui.docSel.ids.concat(el.dataset.id):ui.docSel.ids.filter(x=>x!==el.dataset.id);render()},
  'fe-who':el=>{ui.modal.who=el.value},
  'ld-file':async el=>{const m=ui.modal;const x=getR(m.lib);const f=el.files[0];if(!f||!x)return;m.fmenu=false;renderModal();toast('Uploading…');const u=await uploadPdf(f,'library');if(!u)return;
    const had=!!x.data.file;await mutate(x.id,d=>{d.file=u;if(had)d.fields=[]},{action:'doc',summary:(had?'replaced the PDF of':'attached a PDF to')+' library document "'+x.data.name+'"'});
    if(ui.modal===m){m.fields=had?[]:m.fields;m.ops=newOps();renderModal()}toast(had?'PDF replaced':'PDF attached');SND.play('success')},
  'fill-val':el=>{const m=ui.modal;if(m&&m.type==='doc')setFieldValue(m.loop,m.doc,el.dataset.fid,el.value)},
  'fe-f-who':el=>{const f=selField();if(!f)return;f.who=el.value;f.name=FT[f.type].label+(f.who?' for '+person(f.who).name:'');ui.modal.ops.changed++;queueFieldSave();renderModal()},
  'fe-f-val':el=>{const f=selField();if(!f)return;f.value=el.value;ui.modal.ops.changed++;queueFieldSave();renderModal()},
  'fe-f-on':el=>{const f=selField();if(!f)return;f.value=el.checked;ui.modal.ops.changed++;queueFieldSave();renderModal()},
  'fe-f-req':el=>{const f=selField();if(!f)return;f.required=el.checked;ui.modal.ops.changed++;queueFieldSave()},
  'share-msg':el=>{ui.modal.msg=el.value},
  'sub-folder':el=>{const m=ui.modal;m.folders=el.checked?m.folders.concat(el.dataset.id):m.folders.filter(x=>x!==el.dataset.id);renderModal()},
  'sub-wf':el=>{ui.modal.wf=el.value},
  'sub-note':el=>{ui.modal.note=el.value},
  'note-text':el=>{ui.modal.text=el.value;const b=document.querySelector('[data-a="note-ok"]');if(b&&ui.modal.required)b.disabled=!el.value.trim()},
  'adopt-name':el=>{ui.modal.name=el.value;const p=document.getElementById('adopt-prev');if(p)p.textContent=el.value;const i=document.getElementById('ad-init');if(i)i.value=initials(el.value)},
  'adopt-consent':el=>{ui.modal.consent=el.checked;const b=document.querySelector('[data-a="adopt-sign"]');if(b)b.disabled=!el.checked},
  'nt-pick':el=>{const m=ui.modal;const k=el.dataset.k;if(el.checked){if(k==='none')m.sel=['none'];else m.sel=m.sel.filter(x=>x!=='none').concat(k)}else m.sel=m.sel.filter(x=>x!==k);renderModal()},
  'tpl-folder-wf':el=>tplMut(el.dataset.id,t=>{t.folders.find(f=>f.id===el.dataset.f).workflow=el.value},'changed a folder\'s review workflow in'),
  'tpl-add-doc':el=>{if(!el.value)return;const lib=kind('doc').find(x=>x.data.name===el.value);tplMut(el.dataset.id,t=>{t.folders.find(f=>f.id===el.dataset.f).docs.push({id:rid('d'),name:el.value,required:lib?!!lib.data.required:false})},'added "'+el.value+'" to')},
  'tpl-add-person':el=>{if(!el.value)return;const n=person(el.value).name;tplMut(el.dataset.id,t=>{t.people.push(el.value)},'added '+n+' to')},
  'tpl-add-tl':el=>{if(!el.value)return;const n=getR(el.value).data.name;tplMut(el.dataset.id,t=>{t.taskLists.push(el.value)},'added task list "'+n+'" to')},
  'tpl-add-role':el=>{if(!el.value)return;const v=el.value;tplMut(el.dataset.id,t=>{t.roles.push(v)},'added role '+v+' to')},
  'lib-upload':async el=>{const folder=el.dataset.f;const files=[...el.files];toast('Uploading '+files.length+' file'+(files.length>1?'s':'')+'…');for(const f of files){const u=await uploadPdf(f,'library');if(u)await create('doc',{name:f.name.replace(/\.pdf$/i,''),folder,required:false,provider:'eKey Real Estate',file:u,added:Date.now()},'uploaded "'+f.name+'" to the document library','doc')}},
  'mem-role':el=>{const m=member(el.dataset.email);const old=m.role,nv=el.value;saveMemberField(m.email,{role:nv,can_review:nv==='admin'?true:m.can_review},'changed '+m.display_name+'\'s access from '+(old==='admin'?'Admin':'Team member')+' to '+(nv==='admin'?'Admin':'Team member'),[{path:m.display_name+' › access',from:old,to:nv}])},
  'mem-review':el=>{const m=member(el.dataset.email);const nv=el.checked;saveMemberField(m.email,{can_review:nv},(nv?'allowed ':'stopped ')+m.display_name+(nv?' to review loops':' from reviewing loops'),[{path:m.display_name+' › reviewer',from:String(!nv),to:String(nv)}])},
  'mem-name':el=>{const m=member(el.dataset.email);const old=m.display_name,nv=el.value.trim();if(!nv||nv===old)return;saveMemberField(m.email,{display_name:nv},'renamed '+old+' to '+nv,[{path:m.email+' › name',from:old,to:nv}])}
};
const LIVE_INPUT=new Set(['loops-q','people-q','part-q','wiz-name','share-msg','sub-note','note-text','adopt-name']);
document.addEventListener('input',e=>{const el=e.target.closest&&e.target.closest('[data-c]');if(el&&LIVE_INPUT.has(el.dataset.c))C[el.dataset.c](el,e)});
document.addEventListener('change',e=>{const el=e.target.closest&&e.target.closest('[data-c]');if(el&&!LIVE_INPUT.has(el.dataset.c)&&C[el.dataset.c])C[el.dataset.c](el,e)});
const hasFiles=e=>e.dataTransfer&&[...(e.dataTransfer.types||[])].includes('Files');
function clearFileOver(){document.querySelectorAll('.file-over,.over').forEach(x=>x.classList.remove('file-over','over','replace-target'))}
document.addEventListener('dragover',e=>{if(!e.target.closest)return;const z=e.target.closest('.drop,.tile');if(z){e.preventDefault();z.classList.add('over');return}
  if(!hasFiles(e))return;const t=e.target.closest('[data-fd-doc]')||e.target.closest('[data-fd-folder]');if(!t)return;e.preventDefault();e.dataTransfer.dropEffect='copy';
  if(!t.classList.contains('file-over')){clearFileOver();t.classList.add('file-over');if(t.dataset.fdDoc){t.classList.add('replace-target');const l=getR((t.closest('[data-loop]')||{dataset:{}}).dataset.loop);const d=l&&findLoopDoc(l.data,t.dataset.fdDoc).d;t.dataset.dropLabel=d&&d.file?'REPLACE PDF WITH':'ATTACH PDF TO PLACEHOLDER'}}});
document.addEventListener('dragleave',e=>{if(!e.target.closest)return;const z=e.target.closest('.drop,.tile,.file-over');if(z&&!z.contains(e.relatedTarget))z.classList.remove('over','file-over','replace-target')});
document.addEventListener('drop',e=>{if(!e.target.closest)return;const z=e.target.closest('.drop,.tile');if(z){e.preventDefault();z.classList.remove('over');const input=z.querySelector('input[type=file]');if(input&&e.dataTransfer.files.length){try{input.files=e.dataTransfer.files}catch(err){}input.dispatchEvent(new Event('change',{bubbles:true}))}return}
  if(!hasFiles(e))return;const t=e.target.closest('[data-fd-doc]')||e.target.closest('[data-fd-folder]');clearFileOver();if(!t)return;e.preventDefault();const wrap=t.closest('[data-loop]');if(!wrap)return;const files=[...e.dataTransfer.files];
  if(t.dataset.fdDoc)dropPdfOnDoc(wrap.dataset.loop,t.dataset.fdDoc,files[0]);else dropPdfsInFolder(wrap.dataset.loop,t.dataset.fdFolder,files)});
window.addEventListener('dragend',clearFileOver);


async function doLogin(email,pw){
  ui.authBusy=true;ui.authErr='';ui.lastEmail=email;render();
  try{const s=await D.signIn(lc(email.trim()),pw);ui.authBusy=false;await enter(s.email,true)}
  catch(e){ui.authBusy=false;ui.authErr=e.message||String(e);SND.play('error');render()}
}
const F={
  'login':(f,data)=>doLogin(data.email,data.pw||''),
  'forgot':async(f,data)=>{try{await D.resetPassword(data.email);ui.authErr='';ui.authOk='If that email is on the team, a reset link is on its way.'}catch(e){ui.authErr=e.message}render()},
  'set-pw':async(f,data)=>{if(data.pw!==data.pw2){ui.authErr='The passwords do not match.';render();return}ui.authBusy=true;render();try{await D.updatePassword(data.pw);ui.authBusy=false;ui.recovery=false;history.replaceState(null,'',location.pathname+'#loops');const s=await D.session();await enter(s.email,true);await logAct('member','set a new password',null,null)}catch(e){ui.authBusy=false;ui.authErr=e.message;render()}},
  'change-pw':async(f,data)=>{if(data.pw!==data.pw2){toast('The passwords do not match.');SND.play('error');return}try{const forced=ui.modal&&ui.modal.forced;await D.updatePassword(data.pw);ui.modal=null;renderModal();await logAct('member',forced?'set their own password (first sign-in)':'changed their password',null,null);toast(forced?'You are all set. Welcome in!':'Password updated');SND.play('success')}catch(e){toast(/different from the old/i.test(e.message)?'Pick a password different from the starting one.':e.message);SND.play('error')}},
  'add-folder':(f,data)=>{const r=getR(f.dataset.id);const n=data.name.trim();mutate(r.id,d=>{d.folders.push({id:rid('f'),name:n,workflow:(d.folders[0]||{}).workflow||'',docs:[]})},{action:'doc',summary:'created folder "'+n+'" in "'+r.data.name+'"'})},
  'add-loop-task':(f,data)=>{const r=getR(f.dataset.id);const t=data.title.trim();mutate(r.id,d=>{d.tasks.push({id:rid('t'),title:t,due:data.due||'',done:false,assignee:data.assignee||ME.email,list:'Added tasks'})},{action:'task',summary:'added task "'+t+'"'+(data.assignee&&lc(data.assignee)!==ME.email?' for '+memberName(data.assignee):'')+' in "'+r.data.name+'"'});if(data.assignee&&lc(data.assignee)!==ME.email)notifyEmails([data.assignee],memberName(ME.email)+' assigned you "'+t+'" in '+r.data.name,r.id);setTimeout(()=>{const i=document.getElementById('lt-title-'+r.id);if(i)i.focus()},50)},
  'add-ptask':(f,data)=>{create('ptask',{owner:ME.email,title:data.title.trim(),due:data.due||'',done:false},'added a personal task','task');setTimeout(()=>{const i=document.getElementById('pt-title');if(i){i.value='';i.focus()}},50)},
  'save-details':(f,data)=>{const r=getR(f.dataset.id);ui.dirty=false;document.activeElement&&document.activeElement.blur();mutate(r.id,d=>{d.name=data.name.trim()||d.name;d.address=data.address.trim();d.mls=data.mls.trim();['price','beds','baths','sqft','year','listDate','contractDate','closeDate','earnest','commission'].forEach(k=>{d.details[k]=data[k]})},(after,before)=>({action:'details',summary:'updated details of "'+after.name+'"'})).then(ok=>{if(ok)toast('Details saved')})},
  'save-person':async(f,data)=>{
    if(!data.name.trim())return;ui.modal=null;renderModal();let id=f.dataset.id;
    if(id){await mutate(id,d=>{Object.assign(d,data)},{action:'people',summary:'updated contact '+data.name});toast('Saved')}
    else{id=await create('contact',data,'added contact '+data.name+(data.role?' ('+data.role+')':''),'people');if(!id)return;toast(data.name+' added')}
    if(f.dataset.provider)await saveProvider(f.dataset.provider,id);
    if(f.dataset.loop){const r=getR(f.dataset.loop);await mutate(r.id,d=>{d.people.push({id:rid('p'),pid:id,role:data.role||'Other'})},{action:'people',summary:'added '+data.name+' as '+(data.role||'Other')+' to "'+r.data.name+'"'})}
  },
  'add-profile':async(f,data)=>{const name=(data.name||'').trim();if(!name)return;const access=MEMBERS.filter(m=>f.querySelector('[name="acc-'+lc(m.email)+'"]')&&f.querySelector('[name="acc-'+lc(m.email)+'"]').checked).map(m=>lc(m.email));
    await create('profile',{name,title:(data.title||'').trim()||'Agent',access},'created the "'+name+'" profile'+(access.length?' for '+access.map(memberName).join(', '):''),'profile');f.reset();toast('Profile "'+name+'" added. It is in the profile menu at the top.');SND.play('success')},
  'prompt':(f,data)=>{const m=ui.modal;const v=(data.v||'').trim();if(!v&&!m.options)return;ui.modal=null;renderModal();m.then(v,Object.fromEntries(new FormData(f).entries()))},
  'tpl-add-folder':(f,data)=>tplMut(f.dataset.id,t=>{t.folders.push({id:rid('f'),name:data.name.trim(),workflow:'',docs:[]})},'added folder "'+data.name.trim()+'" to'),
  'tl-add-item':(f,data)=>{const r=getR(f.dataset.id);mutate(r.id,d=>{d.items.push({id:rid('ti'),title:data.title.trim(),offset:Number(data.offset)||0});d.items.sort((a,b)=>a.offset-b.offset)},{action:'template',summary:'added "'+data.title.trim()+'" to task list "'+r.data.name+'"'})},
  'tl-new':(f,data)=>create('tasklist',{name:data.name.trim(),items:[]},'created task list "'+data.name.trim()+'"','template'),
  'clause-new':(f,data)=>{create('clause',{title:data.title.trim(),body:data.body.trim()},'added clause "'+data.title.trim()+'"','template');f.reset()},
  'add-member':async(f,data)=>{const email=lc(data.email.trim());if(member(email)){toast('Already on the team.');return}const m={email,display_name:data.name.trim(),role:data.role,can_review:data.role==='admin'};const res=await D.saveMember(m);if(!res.ok){toast(friendlyErr(res.error));return}if(!member(email))MEMBERS.push(m);await logAct('member','added '+m.display_name+' ('+email+') to the team as '+(m.role==='admin'?'Admin':'Team member'),null,[{path:email,from:null,to:m.role}]);f.reset();render()}
};
// prompt form needs extra fields (type, required) passed through
document.addEventListener('submit',e=>{const f=e.target.closest('[data-f]');if(!f)return;e.preventDefault();const data=Object.fromEntries(new FormData(f).entries());if(f.dataset.f==='prompt'){const t=document.getElementById('prompt-type');if(t)data.type=t.value;const rq=document.getElementById('prompt-req');if(rq)data.required=rq.checked?'on':''}const fn=F[f.dataset.f];if(fn){if(f.dataset.f==='prompt'){const m=ui.modal;const v=(data.v||'').trim();if(!v&&!m.options)return;ui.modal=null;renderModal();m.then(v,data)}else fn(f,data)}});

/* ================= drag and drop (mouse, pen and touch) =================
   Any element with data-drag="<type>" can be dragged. Mouse users can grab the whole row;
   touch users grab the [data-drag-handle] so the page still scrolls normally.
   Drop zones declare data-drop="<type>"; items inside [data-drop-list] set the insert position. */
const DRAG={on:false};
let FIELD_DRAG=false;
document.addEventListener('pointerdown',e=>{
  if(e.button>0||DRAG.on)return;
  const item=e.target.closest&&e.target.closest('[data-drag]');if(!item)return;
  const handle=e.target.closest('[data-drag-handle]');
  if(!handle&&(e.pointerType!=='mouse'||e.target.closest('button,a,input,select,textarea,label,.x-btn')))return;
  const sx=e.clientX,sy=e.clientY;
  if(handle)e.preventDefault();
  const move=ev=>{if(!DRAG.on){if(Math.hypot(ev.clientX-sx,ev.clientY-sy)<6)return;beginDrag(item,ev)}ev.preventDefault();dragMove(ev)};
  const up=ev=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);if(DRAG.on)endDrag(ev.type==='pointercancel')};
  window.addEventListener('pointermove',move,{passive:false});window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
});
function beginDrag(item,ev){
  const r=item.getBoundingClientRect();
  const g=item.cloneNode(true);g.classList.add('drag-ghost');g.removeAttribute('data-drag');g.style.width=r.width+'px';g.style.left=r.left+'px';g.style.top=r.top+'px';document.body.appendChild(g);
  Object.assign(DRAG,{on:true,item,type:item.dataset.drag,id:item.dataset.id,data:Object.assign({},item.dataset),ghost:g,dx:ev.clientX-r.left,dy:ev.clientY-r.top,zone:null,index:0,replace:null,line:null});
  item.classList.add('dragging');document.body.classList.add('is-dragging');DRAG.lx=ev.clientX;DRAG.ly=ev.clientY;DRAG.st=0;requestAnimationFrame(autoScroll);
  try{getSelection().removeAllRanges()}catch(e){}
}
function dragMove(ev){
  const x=ev.clientX,y=ev.clientY;DRAG.lx=x;DRAG.ly=y;
  DRAG.ghost.style.left=(x-DRAG.dx)+'px';DRAG.ghost.style.top=(y-DRAG.dy)+'px';
  removeLine();DRAG.ghost.style.display='none';const under=document.elementFromPoint(x,y);DRAG.ghost.style.display='';
  const zone=under&&under.closest('[data-drop]');const ok=zone&&zone.dataset.drop.split(' ').includes(DRAG.type)?zone:null;
  if(DRAG.zone&&DRAG.zone!==ok)DRAG.zone.classList.remove('drop-over');
  if(DRAG.replace){DRAG.replace.classList.remove('replace-target');DRAG.replace=null}
  DRAG.zone=ok;if(!ok){removeLine();return}
  ok.classList.add('drop-over');
  if(ok.dataset.noLine){removeLine();return}
  const list=ok.querySelector('[data-drop-list]')||ok;
  const items=[...list.children].filter(c=>c.hasAttribute('data-drag')&&c!==DRAG.item);
  const hit=items.find(c=>{const r=c.getBoundingClientRect();return y>=r.top&&y<=r.bottom});
  if(ok.dataset.replace&&hit){const r=hit.getBoundingClientRect();if(y>r.top+r.height*.25&&y<r.bottom-r.height*.25){hit.classList.add('replace-target');hit.dataset.dropLabel='REPLACE DOCUMENT WITH';DRAG.replace=hit;removeLine();return}}
  let idx=items.findIndex(c=>{const r=c.getBoundingClientRect();return y<r.top+r.height/2});if(idx<0)idx=items.length;
  DRAG.index=idx;
  if(!DRAG.line){DRAG.line=document.createElement('div');DRAG.line.className='drop-line';DRAG.line.innerHTML='<span>Drop here</span>'}
  const before=items[idx]||null;
  if(before)list.insertBefore(DRAG.line,before);else list.appendChild(DRAG.line);
}
function removeLine(){if(DRAG.line&&DRAG.line.parentNode)DRAG.line.remove()}
function autoScroll(t){if(!DRAG.on)return;const now=performance.now();const dt=Math.min(64,now-(DRAG.st||now));DRAG.st=now;const sp=Math.round(dt*.9);const y=DRAG.ly;const box=DRAG.item&&DRAG.item.closest('.modal-b');const edge=70;let moved=false;
  if(box){const r=box.getBoundingClientRect();const v=y<r.top+edge?-sp:y>r.bottom-edge?sp:0;if(v){const b=box.scrollTop;box.scrollTop+=v;moved=box.scrollTop!==b}}
  else{const v=y<edge+70?-sp:y>innerHeight-edge?sp:0;if(v){const b=scrollY;window.scrollBy(0,v);moved=scrollY!==b}}
  if(moved)dragMove({clientX:DRAG.lx,clientY:DRAG.ly});requestAnimationFrame(autoScroll)}
function endDrag(cancel){
  const d=Object.assign({},DRAG);
  d.ghost.remove();removeLine();d.item.classList.remove('dragging');document.body.classList.remove('is-dragging');
  if(d.zone)d.zone.classList.remove('drop-over');if(d.replace)d.replace.classList.remove('replace-target');
  Object.assign(DRAG,{on:false,item:null,ghost:null,zone:null,replace:null,line:null});
  if(!cancel&&d.zone&&DROPS[d.type]){SND.play('drop');DROPS[d.type](d,d.zone,d.index,d.replace)}
  if(ui.dragDirty){ui.dragDirty=false;render();renderModal()}
}
/* keyboard: focus a handle, then use the arrow keys */
function handleKeyMove(e){
  if(!['ArrowUp','ArrowDown'].includes(e.key))return false;
  const h=e.target.closest&&e.target.closest('[data-drag-handle]');if(!h)return false;
  const item=h.closest('[data-drag]');if(!item||!KEYMOVE[item.dataset.drag])return false;
  e.preventDefault();KEYMOVE[item.dataset.drag](item,e.key==='ArrowUp'?-1:1);
  setTimeout(()=>{const n=document.querySelector('[data-drag="'+item.dataset.drag+'"][data-id="'+CSS.escape(item.dataset.id)+'"] [data-drag-handle]');if(n)n.focus()},40);
  return true;
}
const moveIn=(arr,id,dir)=>{const i=arr.indexOf(id);const j=i+dir;if(i<0||j<0||j>=arr.length)return arr;const a=arr.slice();a.splice(i,1);a.splice(j,0,id);return a};
const KEYMOVE={
  pdoc:(item,dir)=>{const m=ui.modal;if(!m.docs.includes(item.dataset.id))return;m.docs=moveIn(m.docs,item.dataset.id,dir);renderModal()},
  recip:(item,dir)=>{const m=ui.modal;const pid=item.dataset.id;let i=m.steps.findIndex(s=>s.includes(pid));if(i<0)return;const alone=m.steps[i].length===1;
    m.steps=m.steps.map(s=>s.filter(x=>x!==pid));
    if(dir<0){if(i===0){if(alone)m.steps[0]=[pid];else m.steps.unshift([pid])}else m.steps[i-1].push(pid)}
    else{if(i===m.steps.length-1){if(alone)m.steps[i]=[pid];else m.steps.push([pid])}else m.steps[i+1].push(pid)}
    m.steps=m.steps.filter(s=>s.length);renderModal()},
  ldoc:(item,dir)=>{const lp=item.closest('[data-loop]').dataset.loop;const l=getR(lp).data;const f=l.folders.find(x=>x.id===item.dataset.folder);const i=f.docs.findIndex(x=>x.id===item.dataset.id);const fi=l.folders.indexOf(f);
    if(i+dir>=0&&i+dir<f.docs.length)return moveLoopDoc(lp,item.dataset.id,f.id,i+dir);
    const nf=l.folders[fi+dir];if(nf)moveLoopDoc(lp,item.dataset.id,nf.id,dir<0?nf.docs.length:0)},
  tdoc:(item,dir)=>{const t=getR(item.closest('[data-tpl]').dataset.tpl).data;const f=t.folders.find(x=>x.id===item.dataset.f);const i=f.docs.findIndex(x=>x.id===item.dataset.id);if(i+dir<0||i+dir>=f.docs.length)return;moveTplDoc(item.closest('[data-tpl]').dataset.tpl,item.dataset.id,f.id,i+dir)}
};
const DROPS={
  pdoc:(d,zone,index)=>{const m=ui.modal;const id=d.id;m.docs=m.docs.filter(x=>x!==id);if(zone.dataset.zone==='packet')m.docs.splice(index,0,id);renderModal()},
  recip:(d,zone,index)=>{const m=ui.modal;const pid=d.id;const st=zone.dataset.step;
    let steps=m.steps.map(s=>s.filter(x=>x!==pid));
    if(st==='new')steps.push([pid]);else if(st!=='out'){steps[+st]=steps[+st]||[];steps[+st].splice(index,0,pid)}
    if(st!=='out'&&!m.perm[pid])m.perm[pid]='Can Sign';
    m.steps=steps.filter(s=>s.length);renderModal()},
  ldoc:(d,zone,index,replaceEl)=>{const lp=zone.closest('[data-loop]').dataset.loop;
    if(replaceEl){if(replaceEl.dataset.id===d.id)return;replaceLoopDoc(lp,d.id,replaceEl.dataset.id);return}
    moveLoopDoc(lp,d.id,zone.dataset.folder,index)},
  tdoc:(d,zone,index)=>moveTplDoc(zone.dataset.tpl,d.id,zone.dataset.f,index),
  libdoc:(d,zone)=>{const r=getR(d.id);const f=getR(zone.dataset.folder);if(!r||!f||r.data.folder===f.id)return;mutate(r.id,x=>{x.folder=f.id},{action:'doc',summary:'moved library document "'+r.data.name+'" to '+f.data.name});toast('Moved to '+f.data.name)}
};
/* moving a document out of a folder that is under review takes it out of that review */
function moveLoopDoc(loopId,docId,toFolder,index){
  const r=getR(loopId);const l=r.data;const src=l.folders.find(f=>f.docs.some(x=>x.id===docId));const dst=l.folders.find(f=>f.id===toFolder);if(!src||!dst)return;
  const doc=src.docs.find(x=>x.id===docId);const oldIdx=src.docs.indexOf(doc);
  if(src.id===dst.id&&(index===oldIdx))return;
  const unsubmit=src.id!==dst.id&&l.review&&l.review.state==='submitted'&&l.review.folders.includes(src.name)&&doc.review&&doc.review!=='Approved';
  mutate(r.id,x=>{const s=x.folders.find(f=>f.id===src.id),t=x.folders.find(f=>f.id===dst.id);const i=s.docs.findIndex(q=>q.id===docId);const [mv]=s.docs.splice(i,1);if(unsubmit)mv.review=null;t.docs.splice(Math.min(index,t.docs.length),0,mv)},
    {action:'doc',summary:src.id===dst.id?'reordered "'+doc.name+'" in '+src.name+' ("'+l.name+'")':'moved "'+doc.name+'" from '+src.name+' to '+dst.name+' in "'+l.name+'"'+(unsubmit?'. It is no longer submitted for review':'')});
  toast(src.id===dst.id?'Reordered':(unsubmit?'Moved. It left a folder under review, so it is no longer submitted':'Moved to '+dst.name));
}
function replaceLoopDoc(loopId,docId,targetId){
  const r=getR(loopId);const l=r.data;const a=findLoopDoc(l,docId),b=findLoopDoc(l,targetId);if(!a.d||!b.d)return;
  confirmBox('Replace document','Replace "'+b.d.name+'" in '+b.f.name+' with "'+a.d.name+'"? "'+b.d.name+'" is removed from this loop. The activity log keeps a record.','Replace',()=>
    mutate(r.id,x=>{const sa=findLoopDoc(x,docId),sb=findLoopDoc(x,targetId);if(!sa.d||!sb.d)return false;sa.f.docs=sa.f.docs.filter(q=>q.id!==docId);const i=sb.f.docs.findIndex(q=>q.id===targetId);if(sa.f.id!==sb.f.id&&l.review&&l.review.state==='submitted'&&l.review.folders.includes(sa.f.name)&&sa.d.review!=='Approved')sa.d.review=null;sb.f.docs.splice(i,1,sa.d)},
      {action:'doc',summary:'replaced "'+b.d.name+'" with "'+a.d.name+'" in '+b.f.name+' ("'+l.name+'")'}).then(ok=>{if(ok)toast('Replaced')}));
}
function moveTplDoc(tplId,docId,toFolder,index){
  const t=getR(tplId).data;const src=t.folders.find(f=>f.docs.some(x=>x.id===docId));if(!src)return;const dname=src.docs.find(x=>x.id===docId).name;const dst=t.folders.find(f=>f.id===toFolder);
  if(src.id===toFolder&&src.docs.findIndex(x=>x.id===docId)===index)return;
  tplMut(tplId,x=>{const s=x.folders.find(f=>f.id===src.id),d=x.folders.find(f=>f.id===toFolder);const i=s.docs.findIndex(q=>q.id===docId);const [mv]=s.docs.splice(i,1);d.docs.splice(Math.min(index,d.docs.length),0,mv)},src.id===toFolder?'reordered "'+dname+'" in':'moved "'+dname+'" to '+dst.name+' in');
}
async function dropPdfOnDoc(loopId,docId,file){
  if(!file)return;const r=getR(loopId);const {d}=findLoopDoc(r.data,docId);if(!d)return;
  const go=async()=>{toast('Uploading '+file.name+'…');const u=await uploadPdf(file,'loops/'+r.id);if(!u)return;
    await mutate(r.id,x=>{const t=findLoopDoc(x,docId).d;if(!t)return false;t.file=u;t.updated=Date.now()},{action:'doc',summary:(d.file?'replaced the PDF of "':'attached "'+u.name+'" to placeholder "')+d.name+'"'+(d.file?' with "'+u.name+'"':'')+' in "'+r.data.name+'"'});toast('PDF attached to '+d.name)};
  if(d.file)confirmBox('Replace PDF','"'+d.name+'" already has a PDF ('+d.file.name+'). Replace it with '+file.name+'?','Replace',go);else go();
}
async function dropPdfsInFolder(loopId,folderId,files){
  const r=getR(loopId);if(!files.length)return;toast('Uploading '+files.length+' file'+(files.length>1?'s':'')+'…');
  const ups=[];for(const f of files){const u=await uploadPdf(f,'loops/'+r.id);if(u)ups.push(u)}if(!ups.length)return;
  const fname=(r.data.folders.find(f=>f.id===folderId)||{}).name||'';
  await mutate(r.id,d=>{const f=d.folders.find(x=>x.id===folderId)||d.folders[0];ups.forEach(u=>f.docs.push({id:rid('doc'),name:u.name.replace(/\.pdf$/i,''),required:false,status:'Draft',review:null,route:[],signed:[],signedAt:{},file:u,fields:[],pages:1,updated:Date.now()}))},{action:'doc',summary:'uploaded '+ups.map(u=>'"'+u.name+'"').join(', ')+' to '+fname+' in "'+r.data.name+'"'});
  toast(ups.length+' PDF'+(ups.length>1?'s':'')+' added to '+fname);
}
function closeModal(){const m=ui.modal;if(isDocModal(m)&&m.edit)flushFields(m);removeGhost();ui.modal=null;renderModal()}

/* ================= PDF pages and fields ================= */
const FT={
  sig:{label:'Signature',key:'S',w:230,h:50},
  init:{label:'Initial',key:'I',w:74,h:40},
  text:{label:'Text',key:'T',w:200,h:26},
  date:{label:'Date',key:'D',w:120,h:26},
  name:{label:'Name',key:'N',w:180,h:26},
  check:{label:'Checkbox',key:'C',w:22,h:22},
  radio:{label:'Radio Button',key:'R',w:22,h:22},
  strike:{label:'Strikethrough',key:'X',w:240,h:10},
  white:{label:'Whiteout',key:'W',w:200,h:26}
};
const FKEY=Object.fromEntries(Object.entries(FT).map(([k,v])=>[v.key.toLowerCase(),k]));
function fieldIcon(k){const g={sig:'<path d="M3 17c3-6 5-9 6-8s-2 7 0 7 3-5 5-5-1 4 1 4 3-2 6-2"/><path d="M3 21h18"/>',init:'<path d="M6 18V6M10 18l4-12 4 12M11.5 14h5"/>',text:'<path d="M5 6h14M12 6v13"/>',date:'<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',name:P.user,check:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>',radio:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>',strike:'<path d="M4 12h16M8 6h8M7 18h10"/>',white:'<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 12h10" stroke-dasharray="2 2"/>'}[k];return '<svg class="i sm" viewBox="0 0 24 24" aria-hidden="true">'+g+'</svg>'}
const pdfCache={};
function loadScript(src){return new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.onload=res;s.onerror=()=>rej(new Error('Could not load '+src));document.head.appendChild(s)})}
async function pdfLib(){if(!window.pdfjsLib){await loadScript('vendor/pdf.min.js');window.pdfjsLib.GlobalWorkerOptions.workerSrc='vendor/pdf.worker.min.js'}return window.pdfjsLib}
function loadPdfPages(path){
  if(pdfCache[path])return pdfCache[path].p;const entry={};pdfCache[path]=entry;
  entry.p=(async()=>{try{const url=signedUrlCache[path]||await D.fileUrl(path);if(!url)throw new Error('The file is not available.');signedUrlCache[path]=url;
    const lib=await pdfLib();const pdf=await lib.getDocument({url}).promise;const pages=[];
    for(let i=1;i<=Math.min(pdf.numPages,60);i++){const pg=await pdf.getPage(i);const vp=pg.getViewport({scale:1.6});const c=document.createElement('canvas');c.width=Math.round(vp.width);c.height=Math.round(vp.height);const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);await pg.render({canvasContext:ctx,viewport:vp}).promise;pages.push({url:c.toDataURL('image/jpeg',.9),w:c.width,h:c.height})}
    entry.pages=pages}catch(e){console.warn(e);entry.error=String(e.message||e)}})();
  return entry.p;
}
function docPages(doc,l,m){
  if(!doc.file)return [{html:paperHTML(doc,l),ratio:null}];
  const c=pdfCache[doc.file.path];
  if(!c||(!c.pages&&!c.error)){loadPdfPages(doc.file.path).then(()=>{if(isDocModal(ui.modal)&&ui.modal.doc===doc.id)renderModal()});return null}
  if(c.error)return 'error';
  return c.pages.map((p,i)=>({html:'<img class="pdf-img" src="'+p.url+'" alt="Page '+(i+1)+' of '+esc(doc.name)+'" draggable="false">',ratio:p.w/p.h}));
}
function paperHTML(doc,l){
  const x=l.details;const byRole=r=>l.people.filter(p=>p.role===r).map(p=>person(p.pid).name).join(' and ');
  const af=(v,lbl)=>v?'<span class="af">'+esc(v)+'</span>':'<span class="af empty-f">'+esc(lbl)+'</span>';
  const signerSlots=doc.route.length?doc.route.filter(r=>r.perm!=='View Only'):l.people.filter(p=>SIGNER_ROLES.includes(p.role)).map(p=>({pid:p.pid,perm:'Can Sign',step:1}));
  const sigs=signerSlots.map(r=>{const c=person(r.pid);const role=(l.people.find(p=>p.pid===r.pid)||{}).role||'';const done=doc.signed.includes(r.pid);const sAt=doc.signedAt&&doc.signedAt[r.pid];
    return '<div class="sig'+(done?' signed':'')+'"><span class="who-l">'+esc(role)+' · '+esc(c.name)+'</span>'+(done?'<span class="s">'+esc(c.name)+'</span><span class="stamp">Signed '+(sAt?fmtFull(sAt.at)+' · recorded by '+esc(memberName(sAt.by)):'electronically')+'</span>':'<span class="here">'+(doc.status==='Shared'?'Step '+r.step+' · waiting':'✕ Sign here')+'</span>')+'</div>'}).join('');
  return '<div class="paper"><h4>'+esc(doc.name)+'</h4><div class="doc-tag">PLACEHOLDER PREVIEW · ATTACH THE PDF TO REPLACE IT</div>'+
    '<p>1. PARTIES: '+af(byRole('Seller')||byRole('Landlord'),'Seller name')+' ("Seller") agrees to sell and convey to '+af(byRole('Buyer')||byRole('Tenant'),'Buyer name')+' ("Buyer") the Property described below.</p>'+
    '<p>2. PROPERTY: '+af(l.address||l.name,'Property address')+(l.mls?', MLS# '+af(l.mls,''):'')+', together with all improvements and fixtures.</p>'+
    '<p>3. SALES PRICE: The total sales price is '+af(money(x.price),'Sales price')+'. Earnest money of '+af(money(x.earnest),'Earnest money')+' will be deposited with '+af(byRole('Escrow/Title'),'Escrow / title company')+'.</p>'+
    '<p>4. CLOSING: Closing will occur on or before '+af(x.closeDate?fmtDay(x.closeDate):'','Closing date')+'. Effective date '+af(x.contractDate?fmtDay(x.contractDate):'','Effective date')+'.</p>'+
    '<p>5. BROKERS: Listing agent '+af(byRole('Listing Agent'),'Listing agent')+' for Seller; buying agent '+af(byRole('Buying Agent'),'Buying agent')+' for Buyer.</p>'+
    (sigs?'<div class="sigs">'+sigs+'</div>':'<p class="small" style="color:#9A8E84;font-family:var(--f-body)">Add a Buyer or Seller to the loop to place signature fields.</p>')+
    '<div class="verify"><span>eKeyLoops · doc '+esc(doc.id.slice(-8))+'</span><span>Page 1 of '+doc.pages+'</span></div></div>';
}
function fieldHTML(f,doc,l,m){
  const who=f.who?person(f.who):null;const signed=f.who&&doc.signed.includes(f.who);const sAt=f.who&&doc.signedAt&&doc.signedAt[f.who];
  const col=who?avaColor(who.name):'#AE9A8D';let inner='';
  if(f.type==='sig')inner=signed?'<span class="fs">'+esc(who.name)+'</span>':'<span class="fl">'+fieldIcon('sig')+'Sign'+(who?' · '+esc(who.name.split(' ')[0]):'')+'</span>';
  else if(f.type==='init')inner=signed?'<span class="fs">'+esc(initials(who.name))+'</span>':'<span class="fl">'+(who?esc(initials(who.name)):'Initial')+'</span>';
  else if(f.type==='date')inner='<span class="fv">'+(signed&&sAt?esc(fmtDay(isoOf(sAt.at))):'Date signed')+'</span>';
  else if(f.type==='name')inner='<span class="fv">'+esc(f.value||(who?who.name:'Name'))+'</span>';
  else if(f.type==='text')inner='<span class="fv'+(f.value?'':' ph')+'">'+esc(f.value||'Text')+'</span>';
  else if(f.type==='check')inner=f.value?'<span class="fv ck">✓</span>':'';
  else if(f.type==='radio')inner=f.value?'<span class="fv rd"></span>':'';
  const fill=!m.edit&&canFill(f,doc);
  if(fill&&(f.type==='text'||f.type==='name'))inner='<input class="fill-in" data-c="fill-val" data-fid="'+f.id+'" value="'+esc(f.value||'')+'" placeholder="'+esc(f.type==='name'?(who?who.name:'Name'):'Type here')+'" aria-label="'+esc((f.src||FT[f.type].label)+(who?' for '+who.name:''))+'">';
  if(fill&&(f.type==='check'||f.type==='radio'))inner='<button class="fill-tog" data-a="fill-toggle" data-fid="'+f.id+'" aria-pressed="'+(f.value?'true':'false')+'" aria-label="'+esc(f.src||FT[f.type].label)+'">'+inner+'</button>';
  const sel=m.edit&&m.sel===f.id;
  return '<div class="fld f-'+f.type+(signed?' done':'')+(sel?' sel':'')+(f.required===false?' opt':'')+(fill?' fillable':'')+(f.src?' src':'')+(f.flat?' flat':'')+'" data-fid="'+f.id+'" style="--fc:'+col+';left:'+(f.x*100)+'%;top:'+(f.y*100)+'%;width:'+(f.w*100)+'%;height:'+(f.h*100)+'%" title="'+esc(FT[f.type].label+(who?' for '+who.name:''))+'">'+inner+(m.edit?'<i class="rz" data-rz aria-hidden="true"></i>':'')+'</div>';
}
const newOps=()=>({placed:0,moved:0,resized:0,removed:0,changed:0});
// team members can type into text boxes and tick boxes that are not for a client
function canFill(f,doc){return !f.flat&&doc.status!=='Signed'&&['text','name','check','radio'].includes(f.type)&&(!f.who||String(f.who).startsWith('m:'))}
async function setFieldValue(loopId,docId,fid,val){const r=getR(loopId);if(!r)return;const {d}=findLoopDoc(r.data,docId);const f=d&&(d.fields||[]).find(x=>x.id===fid);if(!f||f.value===val)return;
  await mutate(r.id,x=>{const t=findLoopDoc(x,docId).d;const g=t&&(t.fields||[]).find(y=>y.id===fid);if(!g)return false;g.value=val;t.updated=Date.now()},{action:'doc',summary:'filled in "'+(f.src||FT[f.type].label)+'" on "'+d.name+'" in "'+r.data.name+'"'})}
async function pdfTools(){if(!window.PDFLib)await loadScript('vendor/pdf-lib.min.js');if(!window.EkeyStamp)await loadScript('pdfstamp.js');return{PDFLib:window.PDFLib,Stamp:window.EkeyStamp}}
async function fileBytes(path){const url=signedUrlCache[path]||await D.fileUrl(path);if(!url)throw new Error('The file is not available.');signedUrlCache[path]=url;const res=await fetch(url);if(!res.ok)throw new Error('Could not download the PDF.');return new Uint8Array(await res.arrayBuffer())}
async function buildPdf(doc){const {PDFLib,Stamp}=await pdfTools();const bytes=await fileBytes(doc.file.path);
  const fs=(doc.fields||[]).filter(f=>!f.flat&&(f.type==='white'||f.type==='strike'||(['text','name','check','radio'].includes(f.type)&&f.value)));
  const out=await Stamp.stamp(PDFLib,bytes,fs,{dropForm:(doc.fields||[]).some(f=>f.src)});return new Blob([out],{type:'application/pdf'})}
async function detectFormFields(){const m=ui.modal;if(!m||!m.edit)return;const doc=docFor(m).doc;if(!doc||!doc.file)return;
  m.detecting=true;renderModal();let added=0,seen=0;
  try{const lib=await pdfLib();const url=signedUrlCache[doc.file.path]||await D.fileUrl(doc.file.path);const pdf=await lib.getDocument({url}).promise;const rnd=v=>Math.round(v*10000)/10000;
    for(let i=1;i<=Math.min(pdf.numPages,60);i++){const pg=await pdf.getPage(i);const vp=pg.getViewport({scale:1});const anns=await pg.getAnnotations();
      for(const a of anns){if(a.subtype!=='Widget'||!a.fieldType||!a.rect)continue;let type=null,value='';
        if(a.fieldType==='Tx'||a.fieldType==='Ch'){type='text';value=Array.isArray(a.fieldValue)?a.fieldValue.join(', '):(a.fieldValue||'')}
        else if(a.fieldType==='Btn'){if(a.pushButton)continue;if(a.radioButton){type='radio';value=a.fieldValue!=null&&a.fieldValue===a.buttonValue}else{type='check';value=!!a.fieldValue&&a.fieldValue!=='Off'}}
        else if(a.fieldType==='Sig')type='sig';if(!type)continue;seen++;
        const [x1,y1,x2,y2]=vp.convertToViewportRectangle(a.rect);const x=Math.min(x1,x2)/vp.width,y=Math.min(y1,y2)/vp.height,w=Math.abs(x2-x1)/vp.width,h=Math.abs(y2-y1)/vp.height;
        if(w<=0||h<=0)continue;
        if(m.fields.some(f=>(f.page||0)===i-1&&Math.abs(f.x-x)<0.004&&Math.abs(f.y-y)<0.004))continue;
        m.fields.push({id:rid('fld'),type,name:a.alternativeText||a.fieldName||FT[type].label,src:a.alternativeText||a.fieldName||FT[type].label,page:i-1,x:rnd(x),y:rnd(y),w:rnd(w),h:rnd(h),who:'',required:type==='sig',value:type==='sig'?'':value});added++}}
    if(added){m.ops.placed+=added;queueFieldSave()}
    toast(added?'Found '+added+' fillable box'+(added>1?'es':'')+'. Assign signature boxes to a signer, and type into the rest.':seen?'All the form fields in this PDF are already here.':'This PDF has no fillable form fields. Add fields from the menu instead.')}
  catch(e){console.warn(e);toast('Could not read the form fields in this PDF.')}
  m.detecting=false;if(ui.modal===m)renderModal()}
const selField=()=>{const m=ui.modal;return m&&m.fields&&m.fields.find(f=>f.id===m.sel)};
function queueFieldSave(){clearTimeout(ui.fieldTimer);const m=ui.modal;ui.fieldTimer=setTimeout(()=>flushFields(m),900)}
async function flushFields(m){
  clearTimeout(ui.fieldTimer);if(!isDocModal(m)||!m.fields||!m.ops)return;
  const o=m.ops;const n=o.placed+o.moved+o.resized+o.removed+o.changed;if(!n)return;m.ops=newOps();
  const fields=clone(m.fields);const parts0=[['placed',o.placed],['moved',o.moved],['resized',o.resized],['changed',o.changed],['removed',o.removed]].filter(x=>x[1]).map(x=>x[0]+' '+x[1]);
  if(m.type==='libdoc'){const t=docFor(m);if(!t.r)return;m.savedAt=Date.now();await t.save(x=>{x.fields=fields},'edited fields on "'+t.doc.name+'" in the document library ('+parts0.join(', ')+')');if(ui.modal===m)renderModal();return}
  const r=getR(m.loop);if(!r)return;const {d}=findLoopDoc(r.data,m.doc);if(!d)return;
  const parts=[['placed',o.placed],['moved',o.moved],['resized',o.resized],['changed',o.changed],['removed',o.removed]].filter(x=>x[1]).map(x=>x[0]+' '+x[1]);
  await mutate(r.id,x=>{const t=findLoopDoc(x,m.doc).d;if(!t)return false;t.fields=fields},{action:'doc',summary:'edited fields on "'+d.name+'" ('+parts.join(', ')+') in "'+r.data.name+'"'});
}
function startPlacing(k){const m=ui.modal;if(!m||!m.edit||!FT[k])return;m.place=k;m.menu=false;m.sel=null;renderModal();ensureGhost()}
function ensureGhost(){const m=ui.modal;removeGhost();if(!m||!m.place)return;const g=document.createElement('div');g.id='fe-ghost';g.className='fld f-'+m.place+' ghost';g.innerHTML='<span class="fl">'+fieldIcon(m.place)+FT[m.place].label+'</span>';const pg=document.querySelector('#pages .page');const scale=pg?pg.getBoundingClientRect().width/900:1;g.style.width=FT[m.place].w*scale+'px';g.style.height=FT[m.place].h*scale+'px';g.style.display='none';document.body.appendChild(g)}
function removeGhost(){const g=document.getElementById('fe-ghost');if(g)g.remove()}
document.addEventListener('pointermove',e=>{const g=document.getElementById('fe-ghost');if(!g)return;const over=e.target.closest&&e.target.closest('#pages .page');g.style.display=over?'':'none';g.style.left=e.clientX+'px';g.style.top=e.clientY+'px'});
function placeField(pg,e){
  const m=ui.modal;const t=FT[m.place];const r=pg.getBoundingClientRect();
  const w=t.w/900,h=t.h/900*(r.width/r.height);
  const rnd=v=>Math.round(v*10000)/10000;const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const f={id:rid('fld'),type:m.place,name:t.label+(m.who?' for '+person(m.who).name:''),page:+pg.dataset.page,x:rnd(clamp((e.clientX-r.left)/r.width-w/2,0,1-w)),y:rnd(clamp((e.clientY-r.top)/r.height-h/2,0,1-h)),w:rnd(w),h:rnd(h),who:m.who||'',required:true,value:''};
  m.fields.push(f);m.sel=f.id;m.place=null;m.ops.placed++;removeGhost();queueFieldSave();renderModal();
}
function deleteSelectedField(){const m=ui.modal;if(!m||!m.sel)return;m.fields=m.fields.filter(f=>f.id!==m.sel);m.sel=null;m.ops.removed++;queueFieldSave();renderModal()}
function fieldClick(e){
  const m=ui.modal;if(!m||!isDocModal(m)||!m.edit)return false;
  if(m.place){const pg=e.target.closest('#pages .page');if(pg){e.preventDefault();placeField(pg,e);return true}return false}
  if(m.sel&&e.target.closest('#pages .page')&&!e.target.closest('.fld')){m.sel=null;renderModal();return true}
  return false;
}
function fieldKey(e){
  const m=ui.modal;if(!m||!isDocModal(m)||!m.edit)return false;
  if(e.target.matches&&e.target.matches('input,textarea,select'))return false;
  if(e.key==='Escape'&&(m.place||m.menu||m.sel)){e.preventDefault();m.place=null;m.menu=false;m.sel=null;removeGhost();renderModal();return true}
  if((e.key==='Delete'||e.key==='Backspace')&&m.sel){e.preventDefault();deleteSelectedField();return true}
  if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&FKEY[e.key.toLowerCase()]){e.preventDefault();startPlacing(FKEY[e.key.toLowerCase()]);return true}
  return false;
}
/* move a field by dragging it, resize from its bottom-right corner */
document.addEventListener('pointerdown',e=>{
  const m=ui.modal;if(!isDocModal(m)||!m.edit||m.place||e.button>0)return;
  const fe=e.target.closest&&e.target.closest('#pages .fld');if(!fe)return;
  const f=m.fields.find(x=>x.id===fe.dataset.fid);if(!f)return;
  e.preventDefault();
  const pg=fe.closest('.page');const r=pg.getBoundingClientRect();const rz=!!e.target.closest('[data-rz]');
  const sx=e.clientX,sy=e.clientY,o={x:f.x,y:f.y,w:f.w,h:f.h};let moved=false;
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));const rnd=v=>Math.round(v*10000)/10000;
  if(m.sel!==f.id){m.sel=f.id;document.querySelectorAll('#pages .fld.sel').forEach(x=>x.classList.remove('sel'));fe.classList.add('sel')}
  FIELD_DRAG=true;fe.classList.add('moving');
  const mv=ev=>{if(!moved&&Math.hypot(ev.clientX-sx,ev.clientY-sy)<3)return;moved=true;ev.preventDefault();
    const dx=(ev.clientX-sx)/r.width,dy=(ev.clientY-sy)/r.height;
    if(rz){f.w=rnd(clamp(o.w+dx,.012,1-f.x));f.h=rnd(clamp(o.h+dy,.006,1-f.y))}else{f.x=rnd(clamp(o.x+dx,0,1-f.w));f.y=rnd(clamp(o.y+dy,0,1-f.h))}
    fe.style.left=f.x*100+'%';fe.style.top=f.y*100+'%';fe.style.width=f.w*100+'%';fe.style.height=f.h*100+'%'};
  const up=()=>{window.removeEventListener('pointermove',mv);window.removeEventListener('pointerup',up);window.removeEventListener('pointercancel',up);FIELD_DRAG=false;fe.classList.remove('moving');
    if(moved){m.ops[rz?'resized':'moved']++;queueFieldSave()}ui.dragDirty=false;renderModal()};
  window.addEventListener('pointermove',mv,{passive:false});window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
});

/* ================= sounds (synthesised, no files) ================= */
const SND=(()=>{let ctx=null,on=true;try{on=localStorage.getItem('ekey-sound')!=='off'}catch(e){}
  const ac=()=>{if(!ctx){const C=window.AudioContext||window.webkitAudioContext;if(!C)return null;ctx=new C()}if(ctx.state==='suspended')ctx.resume();return ctx};
  ['pointerdown','keydown'].forEach(ev=>window.addEventListener(ev,()=>{try{ac()}catch(e){}},{once:true,capture:true}));
  const tone=(c,f,t0,d,type,vol,f2)=>{const o=c.createOscillator(),g=c.createGain();o.type=type||'sine';o.frequency.setValueAtTime(f,c.currentTime+t0);if(f2)o.frequency.exponentialRampToValueAtTime(f2,c.currentTime+t0+d);g.gain.setValueAtTime(0.0001,c.currentTime+t0);g.gain.exponentialRampToValueAtTime(vol||0.08,c.currentTime+t0+0.012);g.gain.exponentialRampToValueAtTime(0.0001,c.currentTime+t0+d);o.connect(g).connect(c.destination);o.start(c.currentTime+t0);o.stop(c.currentTime+t0+d+0.05)};
  const S={
    pop:c=>tone(c,660,0,0.09,'sine',0.05,990),
    drop:c=>{tone(c,320,0,0.07,'triangle',0.07,220);tone(c,520,0.03,0.06,'sine',0.03)},
    live:c=>{tone(c,880,0,0.18,'sine',0.05);tone(c,1320,0.09,0.24,'sine',0.04)},
    success:c=>{[523.25,659.25,783.99].forEach((f,i)=>tone(c,f,i*0.08,0.22,'sine',0.06))},
    welcome:c=>{[392,523.25,659.25,1046.5].forEach((f,i)=>tone(c,f,i*0.09,0.32,'sine',0.05))},
    error:c=>{tone(c,220,0,0.14,'triangle',0.07);tone(c,180,0.12,0.18,'triangle',0.06)},
    sent:c=>tone(c,500,0,0.22,'sine',0.05,1400)
  };
  return{play(n){if(!on||document.hidden&&n!=='live')return;try{const c=ac();if(c&&c.state==='running'&&S[n])S[n](c)}catch(e){}},on:()=>on,set(v){on=v;try{localStorage.setItem('ekey-sound',v?'on':'off')}catch(e){}}};
})();
/* ================= e-sign links ================= */
function newToken(){const a=new Uint8Array(32);crypto.getRandomValues(a);return 'es_'+btoa(String.fromCharCode(...a)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}
function signLink(t){return location.origin+location.pathname.replace(/index\.html$/,'').replace(/\/?$/,'/')+'sign.html#t='+t}
const SR_LABEL={waiting:['Waiting for earlier step','d-draft'],ready:['Not opened yet','d-shared'],opened:['Opened','d-shared'],signed:['Signed','d-signed'],declined:['Declined','r-returned'],void:['Cancelled','d-draft']};
function signReqsFor(loopId,docId,packetId){return [...SIGNREQ.values()].filter(x=>x.loop_id===loopId&&(!docId||(x.doc_ids||[]).includes(docId))&&(!packetId||x.packet_id===packetId)).sort((a,b)=>a.step-b.step||String(a.signer_name).localeCompare(b.signer_name))}
function esignCard(loopId,doc,m){const list=signReqsFor(loopId,doc.id);if(!list.length)return '';
  const ev=m.audit==='loading'?'<p class="small muted">Loading…</p>':Array.isArray(m.audit)?(m.audit.length?'<ol class="audit">'+m.audit.map(e=>{const x=SIGNREQ.get(e.token);return '<li><b>'+esc(x?x.signer_name:'')+'</b> '+esc(e.event)+'<br><span class="small muted">'+new Date(e.at).toLocaleString()+(e.ip?' · IP '+esc(e.ip):'')+(e.actor&&!String(e.actor).startsWith('client')?' · by '+esc(memberName(e.actor)):'')+'</span></li>'}).join('')+'</ol>':'<p class="small muted">Nothing yet.</p>'):'<button class="btn sm ghost" data-a="sl-audit">Show audit trail</button>';
  return '<div class="side-card"><h3>Client e-sign</h3><div class="sr-list compact">'+signRowsHTML(list.filter(x=>x.status!=='void'||list.length<4),loopId)+'</div>'+ev+'</div>'}
function signRowsHTML(list,loopId){
  if(!list.length)return '<p class="small muted">No signing links yet. Share this document to send one.</p>';
  return list.map(x=>{const st=SR_LABEL[x.status]||[x.status,''];const live=['ready','opened'].includes(x.status);const canSend=live||x.status==='waiting';
    return '<div class="sr-row'+(x.status==='void'?' dim':'')+'">'+ava(x.signer_name,30)+'<div class="grow" style="min-width:0"><b>'+esc(x.signer_name)+'</b> <span class="small muted">Step '+x.step+'</span><div class="small muted ell">'+esc(x.signer_email||'No email on file')+'</div><span class="pill '+st[1]+'">'+esc(st[0])+'</span>'+(x.signed_at?' <span class="small muted">'+fmtWhen(x.signed_at)+'</span>':x.opened_at?' <span class="small muted">opened '+fmtWhen(x.opened_at)+'</span>':'')+(x.decline_reason?'<div class="small" style="color:var(--bad)">"'+esc(x.decline_reason)+'"</div>':'')+'</div>'+
      (canSend?'<div class="sr-act"><button class="btn sm'+(live?' primary':'')+'" data-a="sl-email" data-t="'+esc(x.token)+'"'+(x.signer_email?'':' disabled')+' title="Opens your email app with the link filled in">'+I('send','sm')+'Email</button><button class="btn sm" data-a="sl-text" data-t="'+esc(x.token)+'">Text</button><button class="btn sm ghost" data-a="sl-copy" data-t="'+esc(x.token)+'">Copy link</button><button class="btn sm ghost" data-a="sl-void" data-t="'+esc(x.token)+'" aria-label="Cancel this link">'+I('trash','sm')+'</button></div>':'')+'</div>'}).join('');
}
function signMessage(x){const l=getR(x.loop_id);const docs=(x.doc_ids||[]).map(id=>{const f=l&&findLoopDoc(l.data,id).d;return f?f.name:''}).filter(Boolean);
  const first=String(x.signer_name||'').split(' ')[0]||'there';
  return{subject:'Please sign: '+(docs.length===1?docs[0]:docs.length+' documents')+(l?' · '+l.data.name:''),
    body:'Hi '+first+',\n\n'+ME.display_name+' at eKey Real Estate sent you '+(docs.length===1?'a document':docs.length+' documents')+' to sign'+(l?' for '+l.data.name:'')+':\n'+docs.map(d=>'  • '+d).join('\n')+'\n\nOpen this secure link to review and sign on your phone or computer. No account is needed:\n'+signLink(x.token)+'\n\nThis link is private to you and expires in 30 days.\n\nThank you,\n'+ME.display_name+'\neKey Real Estate'}}
function openExternal(href){const a=document.createElement('a');a.href=href;a.rel='noopener';document.body.appendChild(a);a.click();a.remove()}
function toast(msg,live){if(live)SND.play('live');else if(!/^(Could not|Wrong|That |The passwords|Pick a)/.test(msg))SND.play('pop');const t=document.getElementById('toast');t.innerHTML=(live?'<span class="toast-live"></span>':'')+esc(msg);t.classList.add('show');clearTimeout(toast._t);toast._t=setTimeout(()=>t.classList.remove('show'),live?4200:2800)}

boot();
})();

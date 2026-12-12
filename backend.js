/* QEZEK — Supabase adapter.
   Active only when config.js has supabaseUrl + supabaseAnonKey (on your own hosting).
   It keeps the in-memory tenant object the screens already use, loads it from Postgres,
   writes every change through (QZ.remote / QZ.sync) and listens to Realtime for other devices.
   In demo mode this file only sets QZ.ready. Nothing here pretends to be connected. */
(function(){
const QZ=window.QZ;
if(QZ.mode!=='supabase'){QZ.ready=Promise.resolve();QZ.backend=null;return}

const LIB='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';
let sb=null,cache={},members=[],current=null,role=null,channel=null;
const fire=(name,detail)=>dispatchEvent(new CustomEvent(name,{detail}));
const err=e=>{const m=(e&&(e.message||e.details))||'';if(/slot_taken|no_double_booking|exclusion|23P01/.test(m)||e&&e.code==='23P01')return new Error('taken');if(/booking_closed/.test(m))return new Error('closed');if(/new row violates row-level security|permission denied/.test(m))return new Error('read_only');if(/Failed to fetch|NetworkError|^net$/.test(m))return new Error('net');return new Error(m||'error')};
function loadLib(){return new Promise((res,rej)=>{if(window.supabase)return res();const s=document.createElement('script');s.src=LIB;s.onload=res;s.onerror=()=>rej(new Error('net'));document.head.appendChild(s)})}

/* ---------- row <-> screen model ---------- */
const S_KEYS=['open','close','step','notice','horizon','autoConfirm','cancelH','lang','templates'];
const fromTenant=r=>({...(r.settings||{}),name:r.name||'',slug:r.slug,publicId:r.public_id||'',city:r.city||'',address:r.address||'',phone:r.phone||'',desc:r.description||'',plan:r.plan,
 owner:r.owner_name||'',whatsapp:r.whatsapp||'',instagram:r.instagram||'',telegram:r.telegram||'',logo:r.logo_url||'',photos:r.photos||[],
 open:(r.settings||{}).open||'09:00',close:(r.settings||{}).close||'21:00',step:(r.settings||{}).step||30,
 templates:Object.assign({},QZ.defaultTemplates||{},(r.settings||{}).templates||{}),integrations:{whatsapp:{enabled:false},telegram:{enabled:false}}});
/* plan, statuses, subscription and access are not writable by the shop (column grants) */
const toTenant=s=>({name:s.name,slug:s.slug,city:s.city,address:s.address,phone:s.phone,description:s.desc,owner_name:s.owner,whatsapp:s.whatsapp||null,instagram:s.instagram||null,telegram:s.telegram||null,logo_url:s.logo||null,photos:s.photos||[],settings:Object.fromEntries(S_KEYS.map(k=>[k,s[k]]))});
const fromStaff=(r,links)=>({id:r.id,name:r.name,role:r.role||'',bio:r.bio||'',phone:r.phone||'',color:r.color||'#C4F36B',active:r.active!==false,photo:r.photo_url||'',schedule:r.schedule&&r.schedule.length===7?r.schedule:[0,1,2,3,4,5,6].map(i=>({on:i!==0,from:'09:00',to:'21:00',bf:'',bt:''})),off:r.days_off||[],services:links?links.filter(l=>l.staff_id===r.id).map(l=>l.service_id):(r.services||[])});
const toStaff=(tid,m)=>({id:m.id,tenant_id:tid,name:m.name,role:m.role,bio:m.bio,phone:m.phone,color:m.color,active:m.active,photo_url:m.photo||null,schedule:m.schedule,days_off:m.off||[]});
const fromService=r=>({id:r.id,name:r.name,cat:r.category||'',desc:r.description||'',dur:r.duration_min,price:r.price_kzt,online:r.online!==false});
const toService=(tid,s)=>({id:s.id,tenant_id:tid,name:s.name,category:s.cat||null,description:s.desc||null,duration_min:s.dur,price_kzt:s.price,online:s.online});
const fromClient=r=>({id:r.id,name:r.name,phone:r.phone||'',note:r.note||'',created:(r.created_at||'').slice(0,10)});
const toClient=(tid,c)=>({id:c.id,tenant_id:tid,name:c.name,phone:c.phone||null,note:c.note||null});
const fromBooking=r=>({id:r.id,code:r.code,tok:r.manage_token,tenant:r.tenant_id,clientId:r.client_id,staffId:r.staff_id,serviceId:r.service_id,date:r.date,start:r.start_min,dur:r.dur_min,price:r.price_kzt,status:r.status,source:r.source,note:r.note||'',created:Date.parse(r.created_at)||0});
const toBooking=(tid,b)=>({id:b.id,tenant_id:tid,code:b.code,manage_token:b.tok,client_id:b.clientId||null,staff_id:b.staffId,service_id:b.serviceId,date:b.date,start_min:b.start,dur_min:b.dur,price_kzt:b.price,status:b.status,source:b.source,note:b.note||null});

/* ---------- admin: load / realtime ---------- */
async function loadTenant(id){
 const q=tb=>sb.from(tb).select('*').eq('tenant_id',id);
 const [t,st,sv,ln,cl,bk,ig,ob]=await Promise.all([sb.from('tenants').select('*').eq('id',id).single(),q('staff').order('sort'),q('services').order('sort'),q('staff_services'),q('clients'),
  q('bookings').gte('date',QZ.addDays(QZ.today(),-120)),q('integrations'),q('message_outbox').order('created_at',{ascending:false}).limit(50)]);
 if(t.error)throw err(t.error);
 const settings=fromTenant(t.data);for(const r of ig.data||[])settings.integrations[r.channel]={enabled:r.enabled,...r.config};
 cache[id]={id,settings,staff:(st.data||[]).map(r=>fromStaff(r,ln.data||[])),services:(sv.data||[]).map(fromService),clients:(cl.data||[]).map(fromClient),
  bookings:(bk.data||[]).map(fromBooking),outbox:(ob.data||[]).map(r=>({id:r.id,ts:Date.parse(r.created_at),channel:r.channel,event:r.event,to:r.recipient||'',text:r.body||'',status:r.status,error:r.last_error}))};
 return cache[id];
}
function subscribe(id){
 if(channel)sb.removeChannel(channel);let timer=null;
 const reload=()=>{clearTimeout(timer);timer=setTimeout(async()=>{try{await loadTenant(id);fire('qz:data')}catch(e){}},250)};
 channel=sb.channel('tenant-'+id);
 for(const tb of ['bookings','clients','staff','services'])channel.on('postgres_changes',{event:'*',schema:'public',table:tb,filter:'tenant_id=eq.'+id},reload);
 channel.subscribe();
}
async function loadMembers(){const {data,error}=await sb.from('memberships').select('tenant_id,role,staff_id,tenants(name,slug,city,public_id)').eq('user_id',(await sb.auth.getUser()).data.user.id);if(error)throw err(error);
 members=(data||[]).map(m=>({id:m.tenant_id,role:m.role,staffId:m.staff_id,name:m.tenants?.name||'',slug:m.tenants?.slug||'',publicId:m.tenants?.public_id||'',city:m.tenants?.city||''}));return members}

/* ---------- the store the screens call (sync, backed by cache) ---------- */
const CUR='qz:sb:current';
QZ.store={
 kind:'supabase',
 registry(){return members},
 bySlug(key){return members.find(m=>m.publicId===key)||members.find(m=>m.slug===key)||null},
 slugFree(){return true},   // live check is async: QZ.api.slugFree; uniqueness is enforced by the database
 load(id){return cache[id]||null},
 save(){},                  // persistence happens in QZ.remote
 current(){let c=null;try{c=localStorage.getItem(CUR)}catch(e){}return(members.find(m=>m.id===c)||members[0]||{}).id},
 setCurrent(id){try{localStorage.setItem(CUR,id)}catch(e){}},
 create(){throw new Error('accounts are created by the superadmin (qezek-admin)')},
 reset(){throw new Error('not available with a real database')},
};

/* ---------- write-through ---------- */
QZ.remote=async(kind,t,p)=>{
 const tid=t.id;let r;
 try{
  if(kind==='booking'){
   if(p.client&&!t.clients.some(c=>c.id===p.client.id&&c._saved)){r=await sb.from('clients').upsert(toClient(tid,p.client),{onConflict:'id'});if(r.error)throw r.error;p.client._saved=true}
   r=await sb.from('bookings').upsert(toBooking(tid,p.booking),{onConflict:'id'});
  }else if(kind==='settings'){
   r=await sb.from('tenants').update(toTenant(t.settings)).eq('id',tid);
   if(!r.error){const ig=t.settings.integrations||{};for(const ch of ['whatsapp','telegram']){const {enabled,...config}=ig[ch]||{};const x=await sb.from('integrations').upsert({tenant_id:tid,channel:ch,enabled:!!enabled,config},{onConflict:'tenant_id,channel'});if(x.error)throw x.error}}
  }else if(kind==='staff'){
   r=await sb.from('staff').upsert(toStaff(tid,p.staff),{onConflict:'id'});if(r.error)throw r.error;
   await sb.from('staff_services').delete().eq('staff_id',p.staff.id);
   if(p.staff.services.length)r=await sb.from('staff_services').insert(p.staff.services.map(s=>({tenant_id:tid,staff_id:p.staff.id,service_id:s})));
  }else if(kind==='removeStaff')r=await sb.from('staff').delete().eq('id',p.id);
  else if(kind==='service'){r=await sb.from('services').upsert(toService(tid,p.service),{onConflict:'id'});if(r.error)throw r.error;
   const links=t.staff.filter(m=>m.services.includes(p.service.id)).map(m=>({tenant_id:tid,staff_id:m.id,service_id:p.service.id}));if(links.length)r=await sb.from('staff_services').upsert(links,{onConflict:'staff_id,service_id'})}
  else if(kind==='removeService')r=await sb.from('services').delete().eq('id',p.id);
  else if(kind==='client')r=await sb.from('clients').upsert(toClient(tid,p.client),{onConflict:'id'});
  if(r&&r.error)throw r.error;
 }catch(e){const x=err(e);fire('qz:remote-error',{kind,message:x.message});try{await loadTenant(tid);fire('qz:data')}catch(_){}}
};

/* ---------- public booking page ---------- */
function publicToTenant(j){
 const busy=(j.busy||[]).map(b=>({id:b.id,staffId:b.staff_id,date:b.date,start:b.start_min,dur:b.dur_min,status:'confirmed',clientId:null}));
 return{id:j.tenant.id,settings:{...fromTenant(j.tenant)},services:(j.services||[]).map(r=>fromService({...r,online:true})),staff:(j.staff||[]).map(r=>fromStaff({...r,active:true})),clients:[],bookings:busy,outbox:[],_public:true,_open:j.open!==false,_published:j.published!==false};
}
const fromPublicBooking=j=>({id:j.id,code:j.code,tok:j.manage_token,status:j.status,date:j.date,start:j.start_min,dur:j.dur_min,price:j.price_kzt,staffId:j.staff_id,serviceId:j.service_id,clientId:null});
function putBooking(t,b){const i=t.bookings.findIndex(x=>x.id===b.id);if(i<0)t.bookings.push(b);else t.bookings[i]={...t.bookings[i],...b};return t.bookings.find(x=>x.id===b.id)}
const rpc=async(fn,args)=>{await QZ.ready;const {data,error}=await sb.rpc(fn,args);if(error)throw err(error);return data};
QZ.api={
 async salon(slug){const j=await rpc('public_salon',{p_slug:slug});return j?publicToTenant(j):null},
 _mark(t){return t},
 async refresh(t){const keep=t.bookings.filter(b=>b.tok);const n=await this.salon(t.settings.publicId||t.settings.slug);if(!n)return t;keep.forEach(b=>putBooking(n,b));return n},
 async byToken(tok){const j=await rpc('public_booking_by_token',{p_token:tok});if(!j)return null;const t=await this.salon(j.salon_slug);if(!t)return null;return{t,b:putBooking(t,fromPublicBooking(j))}},
 async findByCode(t,code,phone){const j=await rpc('public_find_booking',{p_slug:t.settings.publicId||t.settings.slug,p_code:code,p_phone:phone});return j?putBooking(t,fromPublicBooking(j)):null},
 async create(t,a){const j=await rpc('public_create_booking',{p_slug:t.settings.publicId||t.settings.slug,p_service:a.serviceId,p_staff:a.staffId,p_date:a.date,p_start:a.start,p_name:a.name,p_phone:QZ.normPhone(a.phone),p_note:a.note||null});return putBooking(t,fromPublicBooking(j))},
 async cancel(t,b){const j=await rpc('public_cancel_by_token',{p_token:b.tok});return putBooking(t,fromPublicBooking(j))},
 async move(t,b,p){const j=await rpc('public_reschedule_by_token',{p_token:b.tok,p_date:p.date,p_start:p.start,p_staff:p.staffId});return putBooking(t,fromPublicBooking(j))},
 async slugFree(slug){return!!(await rpc('slug_available',{p_slug:slug}))},
};

/* ---------- shop admin account (SHOP_ADMIN) ---------- */
QZ._acc=null; // the client-booking gate is enforced by the database (booking_open)
let me=null,isSA=false;
const mapMe=j=>j&&({tenantId:j.tenant_id,num:j.num,login:j.login,role:j.role,mustChange:j.must_change,createdAt:j.created_at,firstLoginAt:j.first_login_at,lastLoginAt:j.last_login_at,
 profile:j.profile,setupStep:j.setup_step,setupCompletedAt:j.setup_completed_at,pub:j.pub,publishedAt:j.published_at,subStart:j.sub_start,subEnd:j.sub_end,access:j.access,bookingDisabled:j.booking_disabled,payments:j.payments||[],accessLog:[]});
async function loadMe(){me=mapMe(await rpc('shop_me'));return me}
const loginEmail=l=>{l=String(l).trim();return l.includes('@')?l:l.toLowerCase()+'@'+(QZ.cfg.shopLoginDomain||'shop.qezek.kz')};
QZ.account={
 async login(login,pw){await QZ.ready;const {error}=await sb.auth.signInWithPassword({email:loginEmail(login),password:pw});
  if(error)throw new Error(/fetch|network/i.test(error.message)?'net':'bad_credentials');
  await rpc('shop_touch_login');await loadMe();if(me&&me.access==='BLOCKED'){await sb.auth.signOut();me=null;throw new Error('blocked')}return me},
 session(){return me},
 logout(){me=null;if(sb)sb.auth.signOut()},
 current(){return me},
 async changePassword(pw){const {error}=await sb.auth.updateUser({password:pw});if(error)throw err(error);await rpc('shop_password_changed');return loadMe()},
 async saveStep(tid,step){await QZ.flush();await rpc('shop_save_step',{p_tenant:tid,p_step:step});return loadMe()},
 async completeSetup(t){await QZ.flush();await rpc('shop_complete_setup',{p_tenant:t.id});return loadMe()},
 async publish(t){await QZ.flush();await rpc('shop_publish',{p_tenant:t.id,p_on:true});return loadMe()},
 async unpublish(t){await rpc('shop_publish',{p_tenant:t.id,p_on:false});return loadMe()},
 /* 5.4: bookingAvailable is computed by the database */
 async onlineStatus(t){const x=await rpc('shop_online_booking',{p_tenant:t.id});if(x)x.bookingUrl=QZ.publicUrl(x.publicId);return x},
};
QZ.auth={
 async session(){await QZ.ready;const {data}=await sb.auth.getSession();return data.session},
 async signOut(){me=null;isSA=false;await sb.auth.signOut()},
 async members(tid){return rpc('list_members',{p_tenant:tid})},
 async addMember(tid,email,r,staff){return rpc('add_member',{p_tenant:tid,p_email:email,p_role:r,p_staff:staff||null})},
 async removeMember(tid,user){return rpc('remove_member',{p_tenant:tid,p_user:user})},
 role:()=>(members.find(m=>m.id===current)||{}).role||'owner',
};

/* ---------- superadmin ---------- */
const PLAN={start:'Старт',pro:'Салон',net:'Сеть'};
const accFromRows=(r,a,pays,logs)=>({tenantId:r.id,num:String(r.num).padStart(6,'0'),login:a.login||'',role:'SHOP_ADMIN',mustChange:!!a.must_change_password,createdAt:a.created_at||r.created_at,
 firstLoginAt:a.first_login_at,lastLoginAt:a.last_login_at,profile:r.profile_status,setupStep:r.setup_step,setupCompletedAt:r.setup_completed_at,pub:r.pub_status,publishedAt:r.published_at,
 subStart:r.sub_start,subEnd:r.sub_end,access:r.access_mode,bookingDisabled:r.booking_disabled,
 payments:pays.map(p=>({id:p.id,ts:p.created_at,amount:p.amount_kzt,method:p.method,months:p.months,from:p.period_from,to:p.period_to,comment:p.comment})),
 accessLog:logs.map(x=>({ts:x.created_at,field:x.field,from:x.old_value,to:x.new_value,note:x.note}))});
const invoke=async body=>{await QZ.ready;const {data,error}=await sb.functions.invoke('qezek-admin',{body});if(error)throw new Error(error.message||'qezek-admin');if(data&&data.error)throw new Error(data.error);return data};
QZ.platform={
 async superLogin(email,pw){await QZ.ready;const {error}=await sb.auth.signInWithPassword({email:String(email).trim(),password:pw});if(error)throw new Error('bad_credentials');
  isSA=!!(await rpc('is_superadmin'));if(!isSA){await sb.auth.signOut();throw new Error('forbidden')}return true},
 superSession(){return isSA},
 superLogout(){isSA=false;sb&&sb.auth.signOut()},
 async list(){await QZ.ready;const q=tb=>sb.from(tb).select('*');
  const [t,a,p,l,st,sv,ln,cn]=await Promise.all([q('tenants'),q('shop_accounts'),q('payments').order('created_at',{ascending:false}),q('access_log').order('created_at',{ascending:false}),q('staff'),q('services'),q('staff_services'),sb.rpc('sa_shop_counts')]);
  for(const x of [t,a,p,l,st,sv,ln,cn])if(x.error)throw err(x.error);
  return t.data.map(r=>({acc:accFromRows(r,a.data.find(x=>x.tenant_id===r.id)||{},p.data.filter(x=>x.tenant_id===r.id),l.data.filter(x=>x.tenant_id===r.id)),
   t:{id:r.id,settings:fromTenant(r),staff:st.data.filter(x=>x.tenant_id===r.id).map(x=>fromStaff(x,ln.data)),services:sv.data.filter(x=>x.tenant_id===r.id).map(fromService),clients:[],bookings:[],outbox:[],_bookingsCount:((cn.data||[]).find(x=>x.tenant_id===r.id)||{}).bookings||0}}))
   .sort((x,y)=>y.acc.num.localeCompare(x.acc.num))},
 async get(tid){return(await this.list()).find(x=>x.acc.tenantId===tid)||null},
 async createShop(f){const r=await invoke({action:'create_shop',...f});if(r.publicId)r.bookingUrl=QZ.publicUrl(r.publicId);return r},
 async addPayment(tid,{amount,method,months,comment}){const to=await rpc('sa_add_payment',{p_tenant:tid,p_amount:Math.round(+amount||0),p_method:method,p_months:+months||1,p_comment:comment||null});return{subEnd:to}},
 async setAccess(tid,mode,note){await rpc('sa_set_access',{p_tenant:tid,p_mode:mode,p_note:note||null})},
 async setBookingDisabled(tid,flag,note){await rpc('sa_set_booking',{p_tenant:tid,p_disabled:!!flag,p_note:note||null})},
 async resetPassword(tid){return(await invoke({action:'reset_password',tenantId:tid})).password},
 async leads(){await QZ.ready;const {data,error}=await sb.from('leads').select('*').order('created_at',{ascending:false});if(error)throw err(error);return data.map(l=>({...l,ts:l.created_at,planKey:l.plan,plan:PLAN[l.plan]||l.plan}))},
 async addLead(f){await rpc('public_create_lead',{p_salon:f.salon,p_name:f.name,p_phone:f.phone,p_city:f.city,p_plan:f.planKey,p_comment:f.comment||null});return true},
 async setLead(id,status){const {error}=await sb.from('leads').update({status}).eq('id',id);if(error)throw err(error)},
 demoAccounts(){return[]},
};
QZ.backend={
 /* admin boot: 'login' | 'empty' | 'ok' */
 async boot(){await QZ.ready;const s=await QZ.auth.session();if(!s)return'login';
  await loadMembers();await loadMe();
  if(!members.length)return'empty';
  if(me){current=me.tenantId;QZ.store.setCurrent(me.tenantId)}
  await this.open(QZ.store.current());return'ok'},
 async open(id){current=id;QZ.store.setCurrent(id);role=(members.find(m=>m.id===id)||{}).role;await loadTenant(id);subscribe(id)},
};
QZ.ready=(async()=>{await loadLib();sb=window.supabase.createClient(QZ.cfg.supabaseUrl,QZ.cfg.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true}});QZ.sb=sb;
 const {data}=await sb.auth.getSession();if(data.session){try{isSA=!!(await sb.rpc('is_superadmin')).data}catch(e){}}})();
QZ.ready.catch(()=>{});
})();

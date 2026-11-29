// ═══════════════════════════════════════════════
// js/members.js
// Members list, member detail, profile
//
// Extracted from index.html inline script (L2178–L2472).
// Original behavior preserved byte-identical — no refactor,
// no modernisation, no import/export.
//
// Load order: AFTER js/ui.js  (showSc, showModal, updateThemeBtns)
//             AFTER js/auth.js (roleLabel, isManagerOrCtrl, isController)
//             AFTER js/meal.js (mTV, toISODate, messMonthMeals)
//             AFTER js/bazar.js (not a hard dep, but safe)
//
// Implicit globals consumed (all pre-declared before this file loads):
//   config.js  → DB, CU, auth
//   utils.js   → messMonthKey, safeHTML, esc, getPreBal,
//                dateInMessMonth, getBSTDate, sanitizeInput,
//                validMobile, toast
//   core.js    → fmtDate, isOfficeMealUser
//   meal.js    → mTV, toISODate, messMonthMeals
//   auth.js    → roleLabel, isManagerOrCtrl, isController
//   ui.js      → showSc, showModal, updateThemeBtns
//   db.js      → saveDB, isOnline, noNetPopup
//   firebase   → window.firebase (CDN global)
//
// State vars formerly in config.js — now owned here:
//   currentDetailUser    (was config.js L17)
//   currentDetailMemTab  (was config.js L18)
// ═══════════════════════════════════════════════

// ── Module-level state ───────────────────────────
// These were declared in config.js. After extraction,
// config.js declarations become dead code and should be
// removed from config.js (see inline removal instructions below).
let currentDetailUser = '';
let currentDetailMemTab = 'meals';
// ✅ NEW (2026-11-22): সদস্য তালিকা কতটা নিচে স্ক্রল করা ছিল — বিস্তারিত পাতা থেকে
// ফিরলে ঠিক ওই জায়গায় ফিরিয়ে আনার জন্য। (ui.js-এর popstate-ও এটা পড়ে, তাই window-এ রাখা)
window._memListScrollY = 0;

// ✅ FIX (2026-11-22): ফোনের Back বাটনে সদস্য তালিকার অবস্থান ধরে রাখা।
// কারণ: ব্রাউজার নিজে থেকেও Back-এর পর স্ক্রল ঠিক করতে চায়, আর অ্যাপ প্রতিটি পাতা দেখানোর সময়
// আগে স্ক্রল ০ করে তারপর history-তে জমা রাখে — তাই ব্রাউজারের মনে থাকে "উপরেই ছিল" এবং
// সে আমাদের ঠিক করা অবস্থানের উপর আবার ০ বসিয়ে দেয়। তাই ব্রাউজারের নিজস্ব স্ক্রল-ঠিক-করা বন্ধ
// ('manual') করা হলো; স্ক্রল এখন শুধু অ্যাপই ঠিক করবে। (অন্য কোনো পাতার আচরণ বদলায় না,
// কারণ সেসব পাতায় আগেও সবসময় উপরেই যেত।)
if('scrollRestoration' in history){ try{ history.scrollRestoration='manual'; }catch(e){} }
window.addEventListener('popstate',function(e){
  if(!(e.state && e.state.screen==='members')) return;
  const y=window._memListScrollY||0;
  const apply=function(){
    const sc=document.getElementById('sc-members');
    if(sc && sc.classList.contains('active')) window.scrollTo(0,y);
  };
  apply();                          // সাথে সাথে
  requestAnimationFrame(apply);     // লেআউট বসার পর
  setTimeout(apply,80);             // ইতিমধ্যে অন্য কিছু ০ করে দিলে আবার ঠিক করতে
});


// ═══════════════════════════════════════════════
// MEMBER COUNT SUMMARY
// New feature — renders active member count above mem-list.
// Called at the end of loadMembers() so it auto-updates on
// every render: search, block/unblock, realtime refresh.
// ═══════════════════════════════════════════════
function _renderMemberCountBar(filteredList) {
  var el = document.getElementById('mem-count-bar');
  if (!el) return;
  var total = DB.users.filter(function(u){ return !u.blocked && !u.left; }).length; // ✅ Resigned সদস্য বাদ
  var q = (document.getElementById('mem-search') ? document.getElementById('mem-search').value : '').trim();
  if (q) {
    var shown = filteredList.filter(function(u){ return !u.blocked; }).length;
    el.textContent = '\uD83D\uDD0D ' + shown + ' \u099C\u09A8 \u09A6\u09C7\u0996\u09BE\u09A8\u09CB \u09B9\u099A\u09CD\u099B\u09C7 \u00B7 \u09AE\u09CB\u099F \u09B8\u0995\u09CD\u09B0\u09BF\u09AF\u09BC: ' + total + ' \u099C\u09A8';
  } else {
    el.textContent = '\uD83D\uDC65 \u09AE\u09CB\u099F \u09B8\u0995\u09CD\u09B0\u09BF\u09AF\u09BC \u09B8\u09A6\u09B8\u09CD\u09AF: ' + total + ' \u099C\u09A8';
  }
}


// ═══════════════════════════════════════════════
// MEMBERS
// ═══════════════════════════════════════════════
function toggleManagerView(){
  const panel=document.getElementById('mgr-list-panel');
  const btn=document.getElementById('mgr-toggle-btn');
  const isOpen=panel.style.display!=='none';
  if(isOpen){
    panel.style.display='none';
    btn.style.background='var(--card)';
    btn.style.color='var(--text)';
    btn.style.borderColor='var(--border)';
  } else {
    panel.style.display='block';
    btn.style.background='var(--primary)';
    btn.style.color='#fff';
    btn.style.borderColor='var(--primary)';
    // Render manager list
    // ⚠️ CRITICAL FIX (2026-09-11): আগে DB.managers[mmKey] সরাসরি in-memory
    // থেকে পড়া হতো, যা সেশন-শুরুর সময়ের "বর্তমান মাস" থেকে একবারই লোড
    // হয়েছিল — ফলে অন্য সময়ে সেভ করা ডেটা এখানে দেখা যেত না। এখন সবসময়
    // loadManagersForMonth() দিয়ে টাটকা পড়া হয়।
    const mmKey=messMonthKey();
    const content=document.getElementById('mgr-list-content');
    content.innerHTML='<p class="muted tc" style="padding:12px">লোড হচ্ছে...</p>';
    loadManagersForMonth(mmKey).then(mgrs=>{
      if(!mgrs.length){
        content.innerHTML='<p class="muted tc" style="padding:12px">এই মাসে কোনো ম্যানেজার নেই</p>';
        return;
      }
      const mnames=['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'];
      const [my,mm]=mmKey.split('-').map(Number);
      const nm=mm===12?1:mm+1;
      content.innerHTML=`<div style="font-size:11px;color:var(--text-light);margin-bottom:8px;font-weight:600;">👑 ${mnames[mm-1]} ১১ – ${mnames[nm-1]} ১০, ${my}</div>`
        + mgrs.map(u=>{
            const usr=DB.users.find(x=>x.u===u);
            if(!usr) return '';
            return `<div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border);">
              <div style="width:34px;height:34px;border-radius:50%;background:var(--primary);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:700;flex-shrink:0;">${usr.name[0].toUpperCase()}</div>
              <div><div style="font-weight:600;font-size:13px">${usr.name}</div><div style="font-size:11px;color:var(--text-light)">ID- ${usr.job||'—'} · রুম ${usr.room||'—'}${(usr.mob||'').trim()?' · 📞 '+usr.mob.trim():''}</div></div>
            </div>`;
          }).join('');
    });
  }
}

function loadMembers(){
  const q=(document.getElementById('mem-search')?.value||'').trim().toLowerCase();
  const mmKey=messMonthKey();

  // ── Search fix: u.job number হতে পারে — String() দিয়ে convert করো ──
  const filtered = DB.users.filter(u=>{
    if(u.left) return false; // ✅ মেস ছেড়েছেন (Resigned) — সদস্য তালিকায় দেখানো হয় না (রেকর্ড শুধু পূর্ববর্তী মাসের হিসাবের জন্য থাকে)
    if(!q) return true;
    const name  = (u.name||'').toLowerCase();
    const job   = String(u.job||'').toLowerCase();
    const room  = String(u.room||'').toLowerCase();
    const uname = (u.u||'').toLowerCase();
    return name.includes(q) || job.includes(q) || room.includes(q) || uname.includes(q);
  });

  // ── Job ID অনুযায়ী sort (ছোট → বড়, সংখ্যা হলে numeric, নইলে alphabetic) ──
  filtered.sort((a,b)=>{
    const aj=parseInt(a.job)||0, bj=parseInt(b.job)||0;
    if(aj && bj) return aj-bj;
    if(aj) return -1;
    if(bj) return 1;
    return (a.job||'').localeCompare(b.job||'');
  });

  const html = filtered.map(u=>{
    const m=messMonthMeals(u.u,mmKey);
    const _mDep=(DB.transactions||[]).filter(tx=>tx.uname===u.u&&tx.type==='deposit'&&dateInMessMonth(tx.date,mmKey)).reduce((s,tx)=>s+(tx.amount||0),0);
    const _mWith=(DB.transactions||[]).filter(tx=>tx.uname===u.u&&tx.type==='withdraw'&&dateInMessMonth(tx.date,mmKey)).reduce((s,tx)=>s+(tx.amount||0),0);
    const bal=getPreBal(u.u,mmKey)+(_mDep-_mWith);
    const typeBadge=u.type==='cook'?`<span class="badge badge-cook">বাবুর্চি</span>`:isOfficeMealUser(u)?`<span class="badge badge-office">🏢 অফিস মিল</span>`:u.type==='outside'?`<span class="badge badge-outside">আউটসাইড</span>`:''
    const blockBadge=u.blocked?'<span class="badge badge-blocked">ব্লকড</span>':'';
    const ctrlBadge=isController(u)?'<span class="badge badge-ctrl">Controller</span>':'';
    const mgrBadge=(DB.managers[messMonthKey()]||[]).includes(u.u)?'<span class="badge badge-mgr">Manager</span>':'';
    // ── ID label — bold ও উজ্জ্বল ──
    const idLabel = u.job
      ? `<span style="font-weight:700;color:var(--primary);font-size:12px">ID ${esc(u.job)}</span>`
      : '';
    const roomLabel = u.room ? `<span style="color:var(--text-light);font-size:11px">রুম ${esc(u.room)}</span>` : '';
    return`<div class="mem-item" data-uname="${esc(u.u)}" style="cursor:pointer">
      <div class="mem-av ${u.blocked?'blocked':''}">${esc(u.name[0])}</div>
      <div style="flex:1">
        <div class="mem-name">${esc(u.name)}${ctrlBadge}${mgrBadge}${typeBadge}${blockBadge}</div>
        <div class="mem-meta" style="display:flex;gap:8px;align-items:center;margin-top:2px">${idLabel}${roomLabel}</div>
      </div>
      <div class="mem-right">
        <div class="mem-meals">${m.toFixed(2)} মিল</div>
        <div class="${bal>=0?'mem-bal-pos':'mem-bal-neg'}">${bal>=0?'+':''}৳${Math.abs(bal).toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:2})}</div>
      </div>
    </div>`;
  }).join('')||'<p class="muted tc">কোনো সদস্য পাওয়া যায়নি</p>';
  document.getElementById('mem-list').innerHTML = safeHTML(html);
  // onclick safeHTML এ strip হয় — event delegation দিয়ে click handle করো
  document.getElementById('mem-list').onclick = function(e){
    const item = e.target.closest('[data-uname]');
    if(item) openMemberDetail(item.getAttribute('data-uname'));
  };

  // ── Member count summary bar — auto-updates on every render ──
  _renderMemberCountBar(filtered);
}

// ═══════════════════════════════════════════════
// MEMBER DETAIL
// ═══════════════════════════════════════════════
function openMemberDetail(uname){
  // ✅ NEW: শুধু তালিকা পাতা সক্রিয় থাকলেই অবস্থান মনে রাখো। (ব্লক/আনব্লকের পর এই
  // ফাংশন বিস্তারিত পাতা থেকেই আবার ডাকা হয় — তখন যেন আগের সঠিক অবস্থান মুছে না যায়।)
  const _scMem=document.getElementById('sc-members');
  if(_scMem && _scMem.classList.contains('active')){
    window._memListScrollY = window.pageYOffset || document.documentElement.scrollTop || 0;
  }
  currentDetailUser=uname;
  const u=DB.users.find(x=>x.u===uname); if(!u) return;
  document.getElementById('memdet-title').textContent=u.name;
  document.getElementById('memdet-sub').textContent=`রুম ${u.room||'-'} · ${u.job||'-'}`+(u.left?' · মেস ছেড়েছেন (Resigned)':'');
  // Info card
  const _dmmKey=messMonthKey();
  const _dDep=(DB.transactions||[]).filter(tx=>tx.uname===u.u&&tx.type==='deposit'&&dateInMessMonth(tx.date,_dmmKey)).reduce((s,tx)=>s+(tx.amount||0),0);
  const _dWith=(DB.transactions||[]).filter(tx=>tx.uname===u.u&&tx.type==='withdraw'&&dateInMessMonth(tx.date,_dmmKey)).reduce((s,tx)=>s+(tx.amount||0),0);
  const bal=getPreBal(u.u,_dmmKey)+(_dDep-_dWith);
  // ✅ NEW (2026-09-12): ফোন নাম্বার দেখানো — u.u (যেমন "u_01700000000")
  // আসলে internal ID, ফোন নাম্বার না। আসল নাম্বার u.mob-এ থাকে। কিছু
  // বিশেষ (office) অ্যাকাউন্টে mob ফাঁকা/খালি স্পেস থাকে — .trim() দিয়ে
  // চেক করে সেক্ষেত্রে কিছু দেখানো হয় না, ভাঙা "📞" দেখাবে না।
  const _mob=(u.mob||'').trim();
  const _phoneRow = _mob
    ? `<div data-action="call" data-uname="${esc(u.u)}" style="display:inline-flex;align-items:center;gap:6px;margin-top:8px;padding:6px 14px;border-radius:20px;background:var(--bg);cursor:pointer">
        <span style="font-size:15px">📞</span><span style="font-size:14px;font-weight:600;color:var(--primary)">${esc(_mob)}</span>
      </div>`
    : '';
  document.getElementById('memdet-info').innerHTML = safeHTML(`
    <div class="prof-av" style="width:60px;height:60px;font-size:24px">${esc(u.name[0])}</div>
    <div style="font-size:18px;font-weight:700">${esc(u.name)}</div>
    <div style="font-size:13px;color:var(--text-light);margin-top:4px">${esc(roleLabel(u.role,u))} · ${isOfficeMealUser(u)?'🏢 অফিস':u.type==='inside'?'ইনসাইড':'আউটসাইড'}</div>
    ${_phoneRow}
    <div style="margin-top:8px;font-size:22px;font-weight:700;color:${bal>=0?'var(--success)':'var(--danger)'}">${bal>=0?'+':''}৳${Math.abs(bal).toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:2})}</div>
    <div style="font-size:12px;color:var(--text-light)">${bal>=0?'জমা আছে':'বকেয়া আছে'}</div>
  `);
  // ✅ NEW (2026-09-12): কল-চিপে ট্যাপ করলে ডিভাইসের ডায়ালার খুলবে।
  // safeHTML()/DOMPurify-এর ALLOWED_ATTR-এ href নেই (নিরাপত্তার জন্যই বাদ
  // — নিচে mem-list-এর ক্লিকেও এই একই কারণে raw onclick attribute-এর
  // বদলে data-attribute + event delegation ব্যবহার হয়েছে), তাই এখানেও
  // <a href="tel:..."> না করে সেই একই প্যাটার্ন অনুসরণ করা হলো।
  document.getElementById('memdet-info').onclick = function(e){
    const item = e.target.closest('[data-action="call"]');
    if(!item) return;
    const mu = DB.users.find(x=>x.u===item.getAttribute('data-uname'));
    if(mu && (mu.mob||'').trim()) window.location.href = 'tel:'+mu.mob.trim();
  };
  // Manager actions
  const mgrDiv=document.getElementById('memdet-mgr-actions');
  if(isManagerOrCtrl()&&uname!==CU.u){
    mgrDiv.style.display='block';
    const btn=document.getElementById('memdet-block-btn');
    btn.textContent=u.blocked?'✅ আনব্লক করুন':'🚫 ব্লক করুন';
    btn.className='btn '+(u.blocked?'btn-primary':'btn-danger');
  } else { mgrDiv.style.display='none'; }
  memdetTab('meals');
  showSc('memdetail');
}
// ✅ NEW (2026-11-22): "← সদস্য তালিকা" বাটন — তালিকায় ফিরে আগের স্ক্রল অবস্থানে যাবে।
// (আগে sec('members') ডাকা হতো, যা সবসময় পাতার একদম উপরে নিয়ে যেত।)
function backToMembers(){
  const y=window._memListScrollY||0;
  loadMembers(); showSc('members');
  window.scrollTo(0,y);
  requestAnimationFrame(()=>window.scrollTo(0,y)); // লেআউট বসার পর আবার একবার, নিশ্চিত হতে
}
function memdetTab(tab){
  currentDetailMemTab=tab;
  document.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'));
  const u=DB.users.find(x=>x.u===currentDetailUser); if(!u) return;
  const mmKey=messMonthKey();
  if(tab==='meals'){
    document.querySelectorAll('.tab-btn')[0].classList.add('active');
    document.getElementById('memdet-meals-card').style.display='block';
    document.getElementById('memdet-txn-card').style.display='none';
    const days=[];
    const now=getBSTDate();
    // ✅ CHANGE (2026-11-28): আগে ছিল গত ৭ দিন (আজ সহ পেছনের)। এখন আজ সহ সামনের ৭ দিন (আজ + পরের ৬ দিন)।
    // ভবিষ্যতের দিনের মিল DB.meals-এ আগে থেকেই লোড থাকে (পরের মেস মাসেরও) — এন্ট্রি না থাকলে 'off' দেখায়।
    for(let i=0;i<7;i++){ const d=new Date(now); d.setDate(d.getDate()+i); days.push(toISODate(d)); }
    let html=`<div class="sec-title">🍽️ আগামী ৭ দিনের মিল (আজ সহ)</div>`;
    html+=`<div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
      <tr style="background:var(--bg)"><th style="padding:6px;text-align:left">তারিখ</th><th>সকাল</th><th>দুপুর</th><th>রাত</th><th>মোট</th></tr>`;
    let grandTotal=0;
    days.forEach(d=>{
      const m=DB.meals[u.u+'_'+d]||{b:{t:'off',q:1},l:{t:'off',q:1},d:{t:'off',q:1}};
      const b=mTV('b',m.b,d,u.type),l=mTV('l',m.l,d,u.type),dv=mTV('d',m.d,d,u.type); grandTotal+=b+l+dv;
      const fc=(v,slot_m)=>{
        if(v<=0) return `<td style="text-align:center;color:var(--text-light);font-size:11px">off</td>`;
        const lbl=slot_m.t+(( slot_m.q||1)>1?(slot_m.q||1):'');
        const color=slot_m.t==='P'?'var(--success)':'var(--info)';
        return `<td style="text-align:center;color:${color};font-weight:700;font-size:12px">${lbl}<br><small style="font-weight:400">${v.toFixed(2)}</small></td>`;
      };
      html+=`<tr style="border-top:1px solid var(--border)"><td style="padding:6px">${d.slice(8)+'/'+d.slice(5,7)}</td>${fc(b,m.b)}${fc(l,m.l)}${fc(dv,m.d)}<td style="text-align:center;font-weight:700;color:var(--primary)">${(b+l+dv).toFixed(2)}</td></tr>`;
    });
    html+=`</table></div>`;
    const monthTotal=messMonthMeals(u.u,mmKey);
    html+=`<div class="divider"></div><div class="rep-row"><span>এই মেস মাসে মোট</span><span class="rep-val">${monthTotal.toFixed(2)} মিল</span></div>`;
    document.getElementById('memdet-meals-card').innerHTML = safeHTML(html);
  } else {
    document.querySelectorAll('.tab-btn')[1].classList.add('active');
    document.getElementById('memdet-meals-card').style.display='none';
    document.getElementById('memdet-txn-card').style.display='block';
    const txs=DB.transactions.filter(t=>t.uname===u.u).slice().reverse();
    let html=`<div class="sec-title">💵 লেনদেনের ইতিহাস</div>`;
    if(!txs.length){ html+='<p class="muted tc">কোনো লেনদেন নেই</p>'; }
    else{ html+=txs.map(tx=>`<div class="tx-item"><div class="tx-icon">${tx.type==='deposit'?'📥':'📤'}</div><div class="tx-info"><div class="tx-name">${tx.type==='deposit'?'জমা':'উত্তোলন'}</div><div class="tx-meta">${fmtDate(tx.date)}${tx.note?' · '+esc(tx.note):''}</div></div><div class="${tx.type==='deposit'?'tx-amt-pos':'tx-amt-neg'}">${tx.type==='deposit'?'+':'−'}৳${tx.amount.toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:2})}</div></div>`).join(''); }
    document.getElementById('memdet-txn-card').innerHTML = safeHTML(html);
  }
}
function toggleBlockMember(){
  // ✅ FIX: isOnline() চেক যোগ করা হয়েছে
  // Bug: অফলাইনে block করলে saveGlobal()+saveUsers() শুধু local memory পরিবর্তন করে।
  // Firebase-এ যায় না। Online হলে পুরনো data overwrite করে undo হয়ে যাওয়ার risk।
  if(!isOnline()){ noNetPopup(); return; }
  const u=DB.users.find(x=>x.u===currentDetailUser); if(!u) return;
  const action=u.blocked?'আনব্লক':'ব্লক';
  showModal(`${action} করুন`,`${u.name} কে ${action} করবেন?`,()=>{
    u.blocked=!u.blocked;
    // ⚠️ RACE FIX: saveGlobal()+saveUsers() (পুরো users[] blob overwrite)
    // বাদ — updateUserRecord() transaction দিয়ে Firebase-এর fresh array-তে
    // শুধু এই একজনের blocked field বসায় (rec.blocked=u.blocked — assignment,
    // fresh কপিতে আবার টগল নয় — তাই ডাবল-ফ্লিপ হওয়ার সুযোগ নেই)। এখন এই
    // ব্লক/আনব্লক-এর ঠিক ওই মুহূর্তে অন্য কোনো সদস্যের প্রোফাইল সেভ চললেও
    // একে অপরের পরিবর্তন হারায় না। saveGlobal() বাদ — এই function cfg/
    // siteNote/notice/shortfall কিছুই ছোঁয় না।
    updateUserRecord(u.u, rec=>{ rec.blocked=u.blocked; return rec; });
    // ✅ users/{uid}/blocked sync — না হলে login-এ block কাজ করে না
    const doBlockSync = uid => {
      firebase.database().ref('users/'+uid+'/blocked').set(u.blocked||null).catch(()=>{});
    };
    if(u.uid){ doBlockSync(u.uid); }
    else {
      firebase.database().ref('users').once('value', snap=>{
        snap.forEach(child=>{ const d=child.val(); if(d&&d.u===u.u) doBlockSync(child.key); });
      }).catch(()=>{});
    }
    openMemberDetail(currentDetailUser);
    toast(`✅ ${u.name} কে ${action} করা হয়েছে!`);
  });
}

// ═══════════════════════════════════════════════
// PROFILE
// ═══════════════════════════════════════════════
function loadProfile(){
  if(!CU) return;
  const cu=DB.users.find(x=>x.u===CU.u)||CU;
  updateThemeBtns();

  // Avatar + name + role
  document.getElementById('pf-av').textContent=cu.name[0].toUpperCase();
  document.getElementById('pf-name').textContent=cu.name;
  document.getElementById('pf-role').textContent=roleLabel(cu.role,cu);

  // View mode fields
  document.getElementById('pf-view-name').textContent=cu.name||'-';
  document.getElementById('pf-view-id').textContent=cu.job||'-';
  document.getElementById('pf-view-mob').textContent=cu.mob||'-';
  document.getElementById('pf-view-room').textContent=cu.room||'-';
  // Email with verification badge — always use Firebase Auth live status
  const email=cu.email||'';
  const fbCurrentUser = auth.currentUser;
  const emailVerified = fbCurrentUser ? fbCurrentUser.emailVerified : (CU.emailVerified||false);
  document.getElementById('pf-view-email').innerHTML=email
    ? esc(email)+(emailVerified?' <span style="font-size:10px;background:#d1fae5;color:#065f46;border-radius:4px;padding:1px 5px">✓ যাচাই</span>':' <span style="font-size:10px;background:#fef3c7;color:#92400e;border-radius:4px;padding:1px 5px">⚠ অযাচাই</span>')
    : '-';
  document.getElementById('pf-view-addr').textContent=cu.address||'-';

  // Edit mode pre-fill
  document.getElementById('pf-edit-name').value=cu.name||'';
  document.getElementById('pf-edit-job').value=cu.job||'';
  document.getElementById('pf-edit-id').value=cu.u||'';
  document.getElementById('pf-edit-mob').value=cu.mob||'';
  document.getElementById('pf-edit-room').value=cu.room||'';
  document.getElementById('pf-edit-email').value=cu.email||'';
  document.getElementById('pf-edit-addr').value=cu.address||'';

  // TX history
  const txs=DB.transactions.filter(t=>t.uname===cu.u).slice().reverse();
  document.getElementById('pf-tx-list').innerHTML = safeHTML(
    txs.length
      ? txs.slice(0,15).map(tx=>`<div class="tx-item"><div class="tx-icon">${tx.type==='deposit'?'📥':'📤'}</div><div class="tx-info"><div class="tx-name">${tx.type==='deposit'?'জমা':'উত্তোলন'}</div><div class="tx-meta">${fmtDate(tx.date)}${tx.note?' · '+esc(tx.note):''}</div></div><div class="${tx.type==='deposit'?'tx-amt-pos':'tx-amt-neg'}">${tx.type==='deposit'?'+':'−'}৳${tx.amount.toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:2})}</div></div>`).join('')
      : '<p class="muted tc">কোনো লেনদেন নেই</p>'
  );
}

function pfEditMode(on){
  document.getElementById('pf-view-card').style.display=on?'none':'block';
  document.getElementById('pf-edit-card').style.display=on?'block':'none';
}

function saveProfile(){
  if(!isOnline()){ noNetPopup(); return; }
  const cu=DB.users.find(x=>x.u===CU.u); if(!cu) return;
  const _origUname=cu.u; // ⚠️ RACE FIX: এই ফাংশনের শুরুর (edit-এর আগের) uname — নিচে updateUserRecord()-এর lookup key হিসেবে দরকার, ID change হলেও cu.u বদলে যাবে
  const newName=sanitizeInput(document.getElementById('pf-edit-name').value);
  const newId=sanitizeInput(document.getElementById('pf-edit-id').value).toLowerCase();
  const newMob=sanitizeInput(document.getElementById('pf-edit-mob').value);
  const newEmail=sanitizeInput(document.getElementById('pf-edit-email').value).toLowerCase();
  const newAddr=sanitizeInput(document.getElementById('pf-edit-addr').value);

  if(!newName||newName.length<2){ toast('❌ নাম কমপক্ষে ২ অক্ষর হতে হবে!'); return; }
  if(newId && newId.length<3){ toast('❌ ID কমপক্ষে ৩ অক্ষর হতে হবে!'); return; }
  if(newId && newId !== cu.u && DB.users.find(x=>x.u===newId)){ toast('❌ এই ID ইতিমধ্যে ব্যবহৃত!'); return; }
  if(newMob && !validMobile(newMob)){ toast('❌ সঠিক মোবাইল নম্বর দিন! (01XXXXXXXXX)'); return; }
  if(newEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)){ toast('❌ সঠিক ইমেইল দিন!'); return; }

  // Check if email changed — reset verification
  if(newEmail && newEmail !== (cu.email||'')) cu.emailVerified=false;

  // ID change — update all references
  if(newId && newId !== cu.u){
    const oldId=cu.u;
    // ── Transactions: uname rename ──
    DB.transactions.forEach(t=>{ if(t.uname===oldId){ t.uname=newId; saveTxItem(t); } });
    // ── Meals: key format = "userId_YYYY-MM-DD" — Object.values() ভুল ছিল ──
    // ✅ FIX: Object.keys() দিয়ে prefix match করো
    // ✅ FIX 2: প্রতিটি meal entry সঠিক মাসের bucket-এ save করো
    // Bug: saveMealEntry(newKey, ...) এ মাসের parameter ছিল না —
    // সব meal currentMonthRef-এ যেত, historical meals ভুল bucket-এ পড়ত।
    const _mealKeys=Object.keys(DB.meals||{});
    _mealKeys.forEach(key=>{
      if(key.startsWith(oldId+'_')){
        const dateStr = key.slice(oldId.length+1); // YYYY-MM-DD অংশ
        const mealMmKey = messMonthKey(new Date(dateStr)); // সঠিক মেস মাস
        const newKey=newId+'_'+dateStr;
        DB.meals[newKey]=DB.meals[key];
        delete DB.meals[key];
        // ✅ সঠিক bucket-এ নতুন key save
        saveMealEntry(newKey, DB.meals[newKey], mealMmKey);
        // ✅ সঠিক bucket থেকে পুরনো key delete
        const oldBucketRef = (mealMmKey !== currentMonthKey && monthsRef)
          ? monthsRef.child(mealMmKey)
          : currentMonthRef;
        if(oldBucketRef) oldBucketRef.child('meals').child(key).remove().catch(()=>{});
      }
    });
    cu.u=newId; CU.u=newId;
  }

  cu.name=newName; CU.name=newName;
  const newJob=sanitizeInput(document.getElementById('pf-edit-job').value);
  if(newJob) { cu.job=newJob; CU.job=newJob; }
  if(newMob) cu.mob=newMob;
  cu.email=newEmail||cu.email||'';
  cu.address=newAddr||cu.address||'';

  // ⚠️ RACE FIX: saveGlobal()+saveUsers() (২০০ জনের পুরো users[] blob
  // overwrite) বাদ। এই ফাংশন যেকোনো একজন সদস্য নিজে চালাতে পারে — একই
  // মুহূর্তে অন্য কেউ প্রোফাইল সেভ করলে (বা কোনো Manager কাউকে ব্লক/এডিট
  // করলে) আগে যার write পরে পৌঁছাত সে অন্যজনের পরিবর্তন সম্পূর্ণ মুছে
  // দিত। এখন transaction দিয়ে শুধু *এই* সদস্যের name/job/mob/email/
  // address/emailVerified/u — এই নির্দিষ্ট field-গুলোই বদলায় (room/role/
  // blocked/uid-এর মতো অন্য field যেগুলো এই ফাংশন ছোঁয়ইনি, সেগুলো fresh
  // সার্ভার-কপিতে যা আছে তাই থেকে যায় — কারো concurrent ব্লক/রোল-পরিবর্তন
  // ভুলবশত revert হয় না)। lookup সবসময় _origUname (edit-এর আগের id)
  // দিয়ে হয়, ID change হলেও সঠিক রেকর্ড খুঁজে পায়। ✅ room এখন শুধু
  // admin/controller edit-member প্যানেল থেকেই বদলানো যাবে — নিজের
  // profile থেকে room self-edit বন্ধ করা হয়েছে।
  updateUserRecord(_origUname, rec=>{
    rec.u=cu.u; rec.name=cu.name; rec.job=cu.job; rec.mob=cu.mob;
    rec.email=cu.email; rec.address=cu.address;
    rec.emailVerified=cu.emailVerified;
    return rec;
  });
  // ✅ FIX: saveDB() বাদ — users = global data। ID change হলে
  // উপরেই transactions/meals individually save হয়েছে।

  // ✅ users/{uid} path-ও update করো — না হলে refresh-এ পুরনো data ফিরে আসে
  if(CU.uid){
    firebase.database().ref('users/'+CU.uid).update({
      name:    cu.name,
      mobile:  cu.mob||'',
      jobId:   cu.job||'',
      address: cu.address||'',
    }).catch(e=>console.warn('Profile uid sync error:',e));
  }

  pfEditMode(false);
  loadProfile();
  toast('✅ প্রোফাইল আপডেট হয়েছে!');
}

// ═══════════════════════════════════════════════
// js/admin.js
// Admin panel, month handover, daily PDF generation,
// bill screen, mess manager screen
//
// Extracted: 2026-05-19
// Source: index.html inline block L2186–L3353
//
// Load order: AFTER ui.js  BEFORE bazar.js
// Depends on (all global, loaded before this file):
//   config.js  → DB, CU, admBuf, MONTH_FIELDS, monthsRef, currentMonthKey
//   utils.js   → esc(), safeHTML(), messMonthKey(), messMonthLabel(),
//                getMessMonth(), getBSTDate(), nextCycleKey(), tod(),
//                mk(), sanitizeInput(), validName(), validMobile()
//   db.js      → isOnline(), noNetPopup()
//   core.js    → getOfficeMealRate(), getOfficeMealUsers(),
//                isActiveInMonth(), isOfficeMealUser(),
//                dateInMessMonth(), homeViewDate
//   meal.js    → calcMealRate(), calcMemberOtherShares(), messMonthMeals(),
//                getShortfallMeals(), getPreBal(), invalidateMealRateCache(),
//                invalidateMealIndex(), mTV()
//   db.js      → saveDB(), saveGlobal(), saveMonth(), noNetPopup(),
//                _withMonthData(), _getCached(), _cacheMonth()
//   meal.js    → mTV(), hlPQO(), applyMessCycleBounds()
//   auth.js    → isController(), isManagerOrCtrl()
//   ui.js      → closeAdmPopup(), tog(), showModal(), closeModal(),
//                showSc(), goHome()
// Calls into (async/user-triggered only):
//   index.html HELPERS → toast()   (runtime-only, never at parse time)
//
// Parse-time side effects: NONE — all code is inside function bodies
// ═══════════════════════════════════════════════


// ═══════════════════════════════════════════════
// ADMIN
// ═══════════════════════════════════════════════
function initAdmin(){
  // Controller-only items: show/hide based on role
  const ctrl=isController();
  document.querySelectorAll('.ctrl-only').forEach(el=>{ el.style.display=ctrl?'flex':'none'; });
  const sub=document.getElementById('admin-panel-sub');
  if(sub) sub.textContent=ctrl?'পরিচালনা কেন্দ্র (Controller)':'পরিচালনা কেন্দ্র (Manager)';
  // Controller হলে pending approval badge আপডেট করো
  if(ctrl){
    firebase.database().ref('pendingApprovals').once('value').then(snap=>{
      const data=snap.val()||{};
      const cnt=Object.values(data).filter(v=>v&&v.status==='pending').length;
      _updateApprovalBadge(cnt);
    }).catch(()=>{});
  }

  _fillAdmMemberSelects(['mgr-sel']);
  memPickClear('adm', true); memPickClear('edit', true); memPickClear('del', true); // সার্চ-সিলেক্ট রিসেট (আগে dropdown রিসেট হতো)
  // Populate mgr-month with mess month options
  const mgrMonSel=document.getElementById('mgr-month');
  if(mgrMonSel){
    mgrMonSel.innerHTML='';
    const now2=getBSTDate();
    const mnames2=['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'];
    const currentKey=messMonthKey();
    for(let i=-1;i<12;i++){
      const d=new Date(now2.getFullYear(),now2.getMonth()-i+1,15);
      const key=messMonthKey(d);
      const {y,m}=getMessMonth(d);
      const nm=(m+1)%12, ny=m===11?y+1:y;
      const opt=document.createElement('option');
      opt.value=key;
      opt.textContent=`${mnames2[m]} ১১ – ${mnames2[nm]} ১০, ${y}`;
      if(key===currentKey) opt.selected=true;
      mgrMonSel.appendChild(opt);
    }
    // ✅ FIX: মাস dropdown বদলালে আগে ম্যানেজার তথ্য রিফ্রেশ হতো না — এখন হবে
    mgrMonSel.onchange = renderManagerInfo;
  }
  // ✅ UPGRADE: মিল আপডেট পেজের মতো ডিফল্ট আগামীকাল দেখাবে (আজকের তারিখ নয়)
  document.getElementById('adm-dt').value=nextDay(tod());
  applyMessCycleBounds('adm-dt', null, true); // extendToNext — পরের মেস মাসও যেন সিলেক্ট করা যায়
  appendDayToBNLabel('adm-dt');
  _reconcileManagerRoles();
  _cleanOrphanManagerRefs();
  renderManagerInfo();
  renderControllerList();
  initSiteNoteCard();
  // Populate cycle delete dropdown — শুধু handoverDone মাস দেখাও
  const cycSel=document.getElementById('del-cycle-sel');
  if(cycSel){
    const mnames=['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'];
    const currentKey = messMonthKey();
    // শুধু handoverDone মাস — current মাস বাদ (current মাস delete করা নিরাপদ না)
    const deletable = [...(DB.handoverDone||[])].sort().reverse();
    cycSel.innerHTML='<option value="">-- চক্র নির্বাচন --</option>';
    deletable.forEach(key=>{
      const {y,m}=getMessMonth(new Date(key+'-15'));
      const nm=(m+1)%12;
      cycSel.innerHTML+=`<option value="${key}">${mnames[m]} ১১ – ${mnames[nm]} ১০, ${y}</option>`;
    });
    if(!deletable.length){
      cycSel.innerHTML='<option value="">হস্তান্তর করা কোনো মাস নেই</option>';
    }
    cycSel.onchange=function(){
      const prev=document.getElementById('del-cycle-preview');
      if(!this.value){ prev.style.display='none'; return; }
      prev.innerHTML=`⚠️ এই চক্রের সব meal, বাজার ও অন্যান্য ডেটা Firebase থেকে স্থায়ীভাবে মুছে যাবে।`;
      prev.style.display='block';
    };
  }
}

function deleteMessCycle(){
  if(!isOnline()){ noNetPopup(); return; }
  const key=document.getElementById('del-cycle-sel').value;
  if(!key){ toast('❌ চক্র নির্বাচন করুন!'); return; }
  const mnames=['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'];
  const {y,m}=getMessMonth(new Date(key+'-15'));
  const nm=(m+1)%12, ny=m===11?y+1:y;
  const label=`${mnames[m]} ১১ – ${mnames[nm]} ১০, ${y}`;
  const isCurrent = key === messMonthKey();

  showModal('⚠️ চক্র ডিলিট',`"${label}" চক্রের সব ডেটা মুছে ফেলবেন?\n\nসদস্য তালিকা ও ব্যালেন্স অপরিবর্তিত থাকবে।`,()=>{
    if(isCurrent){
      // Current month: DB fields clear করো + save
      DB.meals={}; DB.bazar=[]; DB.others=[]; DB.cookBills=[];
      DB.transactions=[]; DB.mealRates={}; DB.officeMealRates={};
      DB.officeMealNotes=[]; DB.managers={};
      saveMonth();
    } else {
      // পুরনো মাস: Firebase-এর month node সরাসরি delete করো
      const monthNode = firebase.database().ref('messData/months/'+key);
      monthNode.remove().then(()=>{
        // prevBalances এ এই মাসের entry সরাও (গত মাস থেকে যে carry এসেছিল)
        // nextKey এর prevBalance ছোঁয়া যাবে না — ওটা পরের মাসের opening balance
        if(DB.prevBalances && DB.prevBalances[key]){
          delete DB.prevBalances[key];
          saveHandover(); // ✅ controller-only Firebase path
        }
        // handoverDone থেকে এই মাস সরাও
        if(DB.handoverDone){
          DB.handoverDone = DB.handoverDone.filter(h=>h!==key);
          saveHandover(); // ✅ controller-only Firebase path
        }
        toast(`✅ "${label}" চক্রের ডেটা মুছে ফেলা হয়েছে!`);
        initAdmin();
      }).catch(e=>{ toast('❌ মুছতে সমস্যা হয়েছে!'); console.error(e); });
      return;
    }
    toast(`✅ "${label}" চক্রের ডেটা মুছে ফেলা হয়েছে!`);
    initAdmin();
  });
}

// ══════════════════════════════════════════════════
// মাস হস্তান্তর — MONTH HANDOVER
// ══════════════════════════════════════════════════
function _calcHandoverData(mmKey){
  const {othersAll,cookBillsAll,pm,cookFoodCost,feastEntries}=calcMealRate(mmKey);
  const ofRate=getOfficeMealRate(mmKey);
  // ✅ শুধু সেই মাসে active ছিল এমন users — নতুন member আগের মাসের carry-forward-এ যাবে না
  return DB.users.filter(u=>u.type!=='cook' && isActiveInMonth(u, mmKey)).map(u=>{
    const isOff=isOfficeMealUser(u);
    const appliedRate=isOff?(ofRate||pm):pm;
    const myMeals=messMonthMeals(u.u,mmKey);
    const myShortfall=getShortfallMeals(u.u,mmKey);
    const myNetMeals=myMeals+myShortfall;
    const mealBill=myNetMeals*appliedRate;
    const {othersShare,cookFoodShare}=isOff
      ?{othersShare:0,cookFoodShare:0}
      :calcMemberOtherShares(u,mmKey,othersAll,cookBillsAll,cookFoodCost,myNetMeals);
    // ফিস্ট মিল: office সদস্যও ঢোকে (others/cookFood-এর মতো isOff skip নেই) —
    // নাহলে হস্তান্তরের সময় ফিস্টের টাকা carry-forward balance-এ বাদ পড়ে যেত
    const feastShare=getMemberFeastShare(u, feastEntries);
    const totalBill=mealBill+othersShare+cookFoodShare+feastShare;
    const prevBal=getPreBal(u.u, mmKey);
    const monthDep=(DB.transactions||[])
      .filter(tx=>tx.uname===u.u&&tx.type==='deposit'&&dateInMessMonth(tx.date,mmKey))
      .reduce((s,tx)=>s+(tx.amount||0),0);
    const monthWith=(DB.transactions||[])
      .filter(tx=>tx.uname===u.u&&tx.type==='withdraw'&&dateInMessMonth(tx.date,mmKey))
      .reduce((s,tx)=>s+(tx.amount||0),0);
    const depositBal=monthDep-monthWith;
    const totalBal=prevBal+depositBal;
    const netBal=Math.round((totalBal-totalBill)*100)/100;
    return {u, netBal};
  });
}
function initHandoverCard(){
  const sel=document.getElementById('handover-month-sel');
  if(!sel) return;
  // চলমান মাস ও গত মাস — ২টাই যথেষ্ট
  const mnames=['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'];
  const currentKey=messMonthKey();
  sel.innerHTML='';
  for(let i=0;i<=1;i++){
    const now=getBSTDate();
    const d=new Date(now.getFullYear(),now.getMonth()-i,15);
    const key=messMonthKey(d);
    const {y,m}=getMessMonth(d);
    const nm=(m+1)%12;
    const opt=document.createElement('option');
    opt.value=key;
    opt.textContent=`${mnames[m]} ১১ – ${mnames[nm]} ১০, ${y}`;
    if(i===1) opt.selected=true;   // default = গত মাস
    sel.appendChild(opt);
  }
}
function doMonthHandover(){
  if(!isOnline()){ noNetPopup(); return; }
  if(!isManagerOrCtrl()){ toast('❌ অনুমতি নেই!'); return; }
  const sel=document.getElementById('handover-month-sel');
  const mmKey=sel?sel.value:messMonthKey();
  if(!mmKey){ toast('❌ মাস নির্বাচন করুন!'); return; }
  // ── handover lock: একই মাসে দ্বিতীয়বার করা যাবে না ──
  const doneKeys=DB.handoverDone||[];
  if(doneKeys.includes(mmKey)){
    toast('⚠️ এই মাসের হস্তান্তর আগেই সম্পন্ন হয়েছে! আবার করা যাবে না।');
    return;
  }
  const mnames=['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'];
  const {y,m}=getMessMonth(new Date(mmKey+'-15'));
  const nm=(m+1)%12;
  const label=`${mnames[m]} ১১ – ${mnames[nm]} ১০, ${y}`;
  showModal('🔄 মাস হস্তান্তর নিশ্চিত করুন',
    `"${label}" মাসের নেট ব্যালেন্স সকল সদস্যের পূর্ববর্তী ব্যালেন্স হিসেবে সেট হবে। এটি নিশ্চিত করবেন?`,
    ()=>{
      closeModal();

      // ── Step 2: rows পেলে prevBalances সেট ও saveGlobal ──
      // saveDB() না, saveGlobal() — month data ছোঁব না
      // ✅ FIX BUG-12: beforeCount async load শুরুর আগে capture করো।
      // আগে: beforeCount _applyHandover-এর ভেতরে ছিল — async load-এর পরে capture হত,
      // তাই load চলাকালীন user list পরিবর্তন detect করতে পারত না।
      const beforeCount = DB.users.length;
      const _applyHandover = (rows) => {
        // ✅ FIX BUG-12: guard check prevBalances modify করার আগে।
        // আগে: prevBalances modify → তারপর guard check → return করলেও data আধা-modified থাকত।
        if(DB.users.length !== beforeCount){
          toast('❌ ত্রুটি: user list পরিবর্তন হয়ে গেছে! Handover বাতিল।');
          return;
        }
        const nextKey = nextCycleKey(mmKey);
        if(!DB.prevBalances) DB.prevBalances = {};
        if(!DB.prevBalances[nextKey]) DB.prevBalances[nextKey] = {};
        rows.forEach(({u, netBal}) => { DB.prevBalances[nextKey][u.u] = netBal; });
        if(!DB.handoverDone) DB.handoverDone = [];
        DB.handoverDone.push(mmKey);
        saveHandover(); // ✅ controller-only Firebase path — saveGlobal() বাদ
        toast(`✅ "${label}" মাসের হস্তান্তর সম্পন্ন!`);
      };

      // ── Step 1: historical data দিয়ে calculate, তারপর DB restore করো ──
      // ✅ FIX (হ্যান্ডওভার crash + সব ডাটা 0): bazar/others/transactions/
      // officeMealNotes/cookBills — এই ফিল্ডগুলো Firebase-এ item.id
      // (genId() = বড় সংখ্যা) দিয়ে key করা OBJECT আকারে থাকে, array আকারে
      // না (saveBazarItem/saveTxItem ইত্যাদি .child(id).set() দিয়ে সেভ করে)।
      // আগে এখানে সরাসরি DB[f]=hist[f] বসানো হতো, ফলে DB.bazar/others/
      // transactions একটা plain object হয়ে যেত। এরপর _calcHandoverData()
      // → calcMealRate()-এ DB.bazar.filter(...) চালাতে গিয়ে "filter is not
      // a function" TypeError থ্রো হতো — সেটাই "ডেটাবেস load ব্যর্থ" টোস্টের
      // আসল কারণ। db.js-এর loadDB() ঠিক এই কারণেই একই ফিল্ডগুলোতে
      // _ensureArr() ব্যবহার করে — এখানেও এখন সেটাই করা হলো।
      const _HIST_ARR_FIELDS = ['bazar','others','transactions','officeMealNotes','cookBills','feastMeals'];
      const _calcWithHist = (hist) => {
        const saved = {};
        MONTH_FIELDS.forEach(f => { saved[f] = DB[f]; });
        MONTH_FIELDS.forEach(f => {
          const v = hist[f] || (f==='meals'||f==='managers'||f==='mealRates'||f==='officeMealRates' ? {} : []);
          DB[f] = _HIST_ARR_FIELDS.includes(f) ? _ensureArr(v).sort((a,b)=>(a.id||0)-(b.id||0)) : v;
        });
        invalidateMealIndex(); invalidateMealRateCache();
        // ✅ FIX (লক রিসেট না করলে ডাটা ফেরত আসত না): _calcHandoverData()
        // এর ভেতরে (উপরের bug ছাড়াও, ভবিষ্যতে অন্য যেকোনো কারণে) exception
        // থ্রো করলে আগে নিচের DB restore লাইন কখনো চলত না — DB চিরস্থায়ীভাবে
        // ঐতিহাসিক/আধা-swap অবস্থায় আটকে থাকত, তাই মেসের সব হিসাব 0 দেখাত,
        // যতক্ষণ না loadDB() আবার পুরো ডেটা টেনে ঠিক করে দিত (যা "লক রিসেট"
        // এর পরের কোনো full reload/refresh-এ ঘটছিল)। try/finally দিয়ে এখন
        // restore সবসময় guaranteed — error হলেও DB ঠিক জায়গায় ফিরবে, শুধু
        // এই handover-টা বাতিল হয়ে toast দেখাবে, ডাটা নষ্ট হবে না।
        let rows;
        try{
          rows = _calcHandoverData(mmKey);   // ঐতিহাসিক data দিয়ে সঠিক হিসাব
        } finally {
          // *** DB restore — saveGlobal-এর আগে অবশ্যই, error হলেও ***
          MONTH_FIELDS.forEach(f => { DB[f] = saved[f]; });
          invalidateMealIndex(); invalidateMealRateCache();
        }
        _applyHandover(rows);
      };

      // ✅ FIX BUG-04: Current month-এও Firebase থেকে fresh data নাও।
      // আগে: local DB দিয়ে সরাসরি calculate করত।
      // সমস্যা: অন্য browser-এ কেউ একই সময়ে bazar/transaction যোগ করলে
      // local DB সেটা জানত না → handover calculation-এ miss → পরের মাসের prevBalance ভুল।
      if(mmKey === currentMonthKey){
        toast('⏳ সর্বশেষ ডেটা লোড হচ্ছে...');
        monthsRef.child(mmKey).once('value').then(snap=>{
          const hist=snap.val()||{};
          _calcWithHist(hist);
        }).catch(e=>{
          toast('❌ ডেটা লোড ব্যর্থ! আবার চেষ্টা করুন।');
          console.error('Handover current month load error:', e);
        });
        return;
      }

      // Past month — cache চেক করো
      const cached = _getCached(mmKey);
      // ✅ Handover-এ সবসময় fresh Firebase data — stale cache দিয়ে হিসাব নয়
      if(cached && false){ _calcWithHist(cached); return; } // disabled intentionally

      // Firebase থেকে লোড করো
      toast('⏳ ডেটা লোড হচ্ছে...');
      monthsRef.child(mmKey).once('value').then(snap => {
        const hist = snap.val() || {};
        _cacheMonth(mmKey, hist);
        _calcWithHist(hist);
      }).catch(e => {
        toast('❌ ডেটা লোড ব্যর্থ! আবার চেষ্টা করুন।');
        console.error('Handover load error:', e);
      });
    });
}
function resetHandoverLock(){
  if(!isManagerOrCtrl()){ toast('❌ অনুমতি নেই!'); return; }
  const sel=document.getElementById('handover-month-sel');
  const mmKey=sel?sel.value:messMonthKey();
  showModal('🔓 লক রিসেট নিশ্চিত করুন',
    'এই মাসের হস্তান্তর লক রিসেট হবে। তারপর আবার সঠিক হিসাবে হস্তান্তর করতে পারবেন। নিশ্চিত?',
    ()=>{
      closeModal();
      if(!DB.handoverDone) DB.handoverDone=[];
      DB.handoverDone=DB.handoverDone.filter(k=>k!==mmKey);
      // পরের মাসের prevBalances মুছো
      const nextKey=nextCycleKey(mmKey);
      if(DB.prevBalances&&DB.prevBalances[nextKey]) delete DB.prevBalances[nextKey];
      // ✅ FIX: saveGlobal() → saveHandover()
      // Bug: GLOBAL_FIELDS = ['users','cfg','siteNote','notice','shortfall'] —
      // handoverDone এবং prevBalances এতে নেই!
      // saveGlobal() এই দুটো field লিখতই পারে না।
      // ফলে reset করলে DB মেমরিতে পরিবর্তন হতো কিন্তু Firebase-এ কিছু সেভ হতো না।
      // পেজ refresh করলে পুরনো lock ফিরে আসত।
      saveHandover(); // controller-only path → handoverDone + prevBalances সেভ হবে
      toast('✅ লক রিসেট হয়েছে। এখন সঠিক মাস হস্তান্তর করুন।');
    });
}
// ✅ FIX: চলতি মাসের ম্যানেজার লিস্টে নেই এমন কারো role এখনো 'manager' থেকে
// গেলে (আগের মাসে সেট হয়েছিল, কখনো বাদ দেওয়া হয়নি) সেটা 'member'-এ ফিরিয়ে
// দাও — নাহলে stale manager-level অ্যাক্সেস থেকে যায় (badge ছাড়াও)।
// ⚠️ CRITICAL FIX (2026-09-11): এই ফাংশন roles/{uid}-এ (আসল, Firebase-rules
// চেক-করা পারমিশন রেকর্ড) লেখার চেষ্টা করে setRoleAtomic() দিয়ে — আর
// database rules অনুযায়ী ওই path-এ লেখার অনুমতি শুধুই Controller-এর, Manager
// নয়। কিন্তু Admin স্ক্রিন Manager আর Controller — দুজনেই খুলতে পারেন, আর
// আগে এই ফাংশন স্ক্রিন খোলা মাত্রই স্বয়ংক্রিয়ভাবে চলত, কে খুলেছেন তা না
// দেখেই। ফলে কোনো Manager-এর সেশনে এটা চললে: সদস্য-তালিকায় "Member" বসানো
// অংশ (updateUserRecord — শুধু লগইন থাকলেই চলে) সফল হতো, কিন্তু roles/{uid}
// বদলানোর অংশ (syncRole → setRoleAtomic, Controller ছাড়া রিজেক্ট হয়) সাইলেন্টলি
// ব্যর্থ হতো। ফলাফল: সদস্য-তালিকায় "Member", অথচ আসল এক্সেস "Manager"ই
// থেকে যেত — কারো অজান্তে, কোনো error না দেখিয়ে। এখন শুধু Controller
// সেশনেই চলবে, যাতে এই লেখা কখনো আধা-আধি না থামে।
function _reconcileManagerRoles(){
  if(!isController()) return;
  const curKey = messMonthKey();
  loadManagersForMonth(curKey).then(curMgrs=>{
    let changed=false;
    const toDemote=[], toPromote=[];
    DB.users.forEach(u=>{
      if(u.left) return; // ✅ Resigned সদস্যের role আর বদলানো/তৈরি করা হবে না
      if(u.role==='manager' && !curMgrs.includes(u.u)){
        toDemote.push(u.u); changed=true;
      }
      // Controller থেকে বাদ দেওয়ার পরও role field মাঝেমধ্যে 'controller'
      // আটকে থেকে যেতে পারে (DB.controllers থেকে বাদ গেলেও)। মিলিয়ে দেখে
      // ঠিক করে দিচ্ছি — নাহলে ভুল Controller ব্যাজ দেখায়।
      else if(u.role==='controller' && !(DB.controllers&&DB.controllers.includes(u.u))){
        toDemote.push(u.u); changed=true;
      }
      // ✅ FIX (2026-09-11): promote pass — ভবিষ্যতের কোনো মাসের জন্য আগে
      // থেকে নির্বাচিত ম্যানেজার, সেই মাস আসলেই শুরু হওয়ার পর, এখানে এসে
      // আসল role পান (দেখুন setManager()-এর নতুন তারিখ-চেক)।
      else if(u.role!=='manager' && u.role!=='controller' && curMgrs.includes(u.u)){
        toPromote.push(u.u); changed=true;
      }
    });
    // ⚠️ RACE FIX: আগে এখানেই সরাসরি u.role='member' বসিয়ে সবশেষে একবার
    // saveUsers() (পুরো users[] blob) ডাকা হতো — এই reconcile pass একসাথে
    // একাধিক সদস্যের role বদলাতে পারে বলে ঝুঁকিটা আরও বেশি ছিল। এখন প্রতিটা
    // demote/promote-worthy uname আলাদা transaction দিয়ে বদলায় — অন্য কারো
    // concurrent প্রোফাইল/role পরিবর্তন হারায় না।
    if(changed){
      toDemote.forEach(uname=>{
        syncRole(uname,'member');
        updateUserRecord(uname, rec=>{ rec.role='member'; return rec; });
      });
      toPromote.forEach(uname=>{
        syncRole(uname,'manager');
        updateUserRecord(uname, rec=>{ rec.role='manager'; return rec; });
      });
    }
    // ✅ NEW (2026-09-11): উপরের পাস দুটো শুধু *এই মুহূর্তে* যা করার দরকার
    // তা করে। কিন্তু আগে কোনো Manager-triggered ডিমোট আধা-আধি থেমে যাওয়ার
    // ফলে থেকে যাওয়া পুরনো mismatch (তালিকায় Member, roles/{uid}-এ এখনো
    // Manager) খুঁজে বের করে ঠিক করার জন্য আলাদা পাস দরকার — এটা এখন
    // Controller সেশনেই চলছে বলে সবসময় নিরাপদে চলবে।
    _selfHealHiddenPermissions();
  });
}
// ✅ NEW (2026-09-11): সদস্য-তালিকায় (users[].role) যা দেখাচ্ছে, আর
// roles/{uid}-এ (আসল, Firebase rules-চেক-করা পারমিশন) যা লেখা আছে — এই
// দুটো সবসময় এক থাকার কথা। কিন্তু Manager-triggered কোনো ডিমোট আগে আধা-আধি
// থেমে গেলে এই দুটো আলাদা হয়ে যেতে পারত (কাইয়ুম/ইসরাফিল/Test Only-এর
// ক্ষেত্রে ঠিক যা হয়েছিল)। এই ফাংশন সেই ফারাক খুঁজে নিজে থেকেই মিলিয়ে
// দেয়। শুধু _reconcileManagerRoles()-এর ভেতর থেকে, অর্থাৎ শুধু Controller
// সেশনেই ডাকা হয় — তাই লেখাটা সবসময় সফল হবে। Controller স্ট্যাটাস এখানে
// কখনো ছোঁয়া হয় না (hidden!=='controller' && visible!=='controller' চেক) —
// শুধু manager/member ফারাক ঠিক হয়; Controller যোগ/বাদ আলাদা, বেশি
// সংবেদনশীল পথেই (addController/removeController) থাকে।
function _selfHealHiddenPermissions(){
  firebase.database().ref('roles').once('value').then(snap=>{
    const rolesData = snap.val()||{};
    DB.users.forEach(u=>{
      if(!u.uid) return;
      const hidden = rolesData[u.uid] && rolesData[u.uid].role;
      const visible = u.role || 'member';
      if(hidden && hidden!==visible && visible!=='controller' && hidden!=='controller'){
        console.warn('[self-heal] permission mismatch for',u.name,': hidden='+hidden+', visible='+visible,'→ fixing to',visible);
        setRoleAtomic(u.uid, visible).catch(e=>console.error('[self-heal] failed for',u.u,e));
      }
    });
  }).catch(e=>console.error('[self-heal] roles fetch failed:',e));
}
// ✅ FIX (হালকা সংস্করণ): আগের ভার্সন পুরো months tree পড়ত (মিল/বাজার/
// লেনদেন সহ সব ইতিহাস) — ডাউনলোড খরচ অনাবশ্যক বাড়ত। এখন শুধু প্রতি মাসের
// ছোট্ট "managers" অংশটুকু আলাদাভাবে পড়া হয় (কয়েক বাইট), আর গত ১২ মাসের
// মধ্যেই সীমাবদ্ধ, এবং প্রতি সেশনে মাত্র একবার চলে (বারবার Admin প্যানেলে
// ঢুকলেও দ্বিতীয়বার চলবে না)। কাউকে ডিলিট (fully removed) না করলে কারো
// রেফারেন্স মোছে না — চলমান/বর্তমান কোনো ম্যানেজার এতে কখনো সরানো হয় না।
let _orphanMgrCleanDone=false;
function _cleanOrphanManagerRefs(){
  if(_orphanMgrCleanDone) return;
  _orphanMgrCleanDone=true;
  if(typeof monthsRef==='undefined'||!monthsRef) return;
  const base=messMonthKey(); let [y,m]=base.split('-').map(Number);
  for(let i=0;i<12;i++){
    const mk2=y+'-'+String(m).padStart(2,'0');
    monthsRef.child(mk2).child('managers').child(mk2).once('value').then(snap=>{
      const arr=snap.val();
      if(!Array.isArray(arr)) return;
      const cleaned=arr.filter(u=>DB.users.some(x=>x.u===u));
      if(cleaned.length!==arr.length){
        monthsRef.child(mk2).child('managers').child(mk2).set(cleaned).catch(()=>{});
      }
    }).catch(()=>{});
    m--; if(m<1){ m=12; y--; }
  }
}
// ⚠️ CRITICAL FIX (2026-09-11): আগে DB.managers[m] সরাসরি in-memory থেকে
// পড়া হতো, যেটা সেশন-শুরুর সময়ের "বর্তমান মাস" থেকে একবারই লোড হয়েছিল —
// অন্য মাসের/অন্য সময়ে সেভ করা ডেটা এখানে দেখাই যেত না, এমনকি সেই ডেটা
// Firebase-এ ঠিকই থাকলেও ("এই মাসে কোনো ম্যানেজার নেই" ভুলভাবে দেখাত)।
// এখন সবসময় loadManagersForMonth() দিয়ে সরাসরি Firebase থেকে টাটকা পড়া
// হয় — দেখানোর ঠিক আগে।
function renderManagerInfo(){
  const m=document.getElementById('mgr-month').value||messMonthKey();
  const el=document.getElementById('mgr-current');
  if(!el) return;
  el.innerHTML='<p class="muted" style="margin:0">লোড হচ্ছে...</p>';
  loadManagersForMonth(m).then(()=>_renderManagerInfoNow(m));
}
function _renderManagerInfoNow(m){
  const mgrs=DB.managers[m]||[];
  const el=document.getElementById('mgr-current');
  if(!el) return;
  if(!mgrs.length){ el.innerHTML='<p class="muted" style="margin:0">এই মাসে কোনো ম্যানেজার নেই</p>'; return; }
  el.innerHTML = safeHTML(mgrs.map(u=>{
    const usr=DB.users.find(x=>x.u===u);
    if(!usr) return '';
    return`<div class="ctrl-edit-row">
      <div style="flex:1">
        <div style="font-size:13px;font-weight:600">👑 ${esc(usr.name)}</div>
        <div style="font-size:11px;color:var(--text-light);margin-top:2px">
          <span class="ctrl-id-badge">ID: ${esc(u)}</span>
          &nbsp; রুম ${esc(usr.room||'-')}
        </div>
      </div>
    </div>`;
  }).join(''));
  const sel=document.getElementById('mgr-remove');
  if(sel){
    sel.innerHTML='<option value="">-- ম্যানেজার নির্বাচন --</option>';
    mgrs.forEach(u=>{ const usr=DB.users.find(x=>x.u===u); if(usr) sel.innerHTML+=`<option value="${esc(u)}">${esc(usr.name)} (ID: ${esc(u)})</option>`; });
  }
}
// ✅ SHARED HELPER — uid থাকলে সরাসরি, না থাকলে Firebase-এ খুঁজে role update করো
// ⚠️ CRITICAL FIX (2026-08-11): roles/{uid} আর users/{uid}/role আগে Promise.all
// দিয়ে ট্র্যাক হতো ঠিকই, কিন্তু সেটা তবু দুইটা *আলাদা* .set() অপারেশন ছিল —
// একটা সফল হয়ে আরেকটা ব্যর্থ হওয়া তখনও সম্ভব ছিল (Promise.all শুধু দুটোর
// ফলাফল একসাথে জানায়, ইতিমধ্যে সফল হওয়া write-টা undo করে না)। ঠিক এভাবেই
// Rashedul/রফিকুল/Helal-এর roles/{uid} 'manager' রয়ে গেছে যদিও users[].role
// অনেক আগেই 'member' দেখাচ্ছিল। এখন db.js-এর setRoleAtomic() — single
// multi-path .update() — ব্যবহার করছি, যেটা Firebase-এ প্রকৃতপক্ষে atomic
// (দুটো path-ই একসাথে সফল হবে নয়তো দুটোই ব্যর্থ হবে, আংশিক অবস্থা তৈরি হবে না)।
function syncRole(uname, role){
  const u = DB.users.find(x=>x.u===uname);
  const doUpdate = uid => {
    setRoleAtomic(uid, role).catch(e=>{
      console.error('syncRole failed for',uname,'→',role,':',e);
      toast('❌ '+(u?.name||uname)+' এর role পরিবর্তন সম্পূর্ণ হয়নি! আবার চেষ্টা করুন — নাহলে আগের role-এর write-অধিকার তার কাছেই থেকে যাবে।');
    });
  };
  if(u?.uid){
    doUpdate(u.uid);
  } else {
    firebase.database().ref('users').once('value', snap=>{
      let found=false;
      snap.forEach(child=>{
        const d=child.val();
        if(d&&(d.u===uname||d.mobile===uname||child.key===uname)){ found=true; doUpdate(child.key); }
      });
      if(!found){ console.warn('syncRole: uid not found for',uname); toast('❌ '+uname+' এর জন্য uid পাওয়া যায়নি — role sync ব্যর্থ!'); }
    }).catch(e=>{ console.error('syncRole lookup failed:',e); toast('❌ role sync ব্যর্থ (uid lookup): '+(e.message||e)); });
  }
}

function setManager(){
  if(!isOnline()){ noNetPopup(); return; }
  // ✅ NEW (2026-09-11): এই বাটন এমনিতেই UI-তে ctrl-only, কিন্তু কোড-লেভেলেও
  // একই চেক রাখলাম — যাতে কখনো কোনোভাবে Manager এই ফাংশন পর্যন্ত পৌঁছে
  // গেলেও role sync আধা-আধি না থামে (দেখুন roles/{uid} rules — Controller
  // ছাড়া লেখা যায় না)।
  if(!isController()){ toast('❌ শুধু Controller ম্যানেজার নির্ধারণ করতে পারবেন!'); return; }
  const month=document.getElementById('mgr-month').value, uname=document.getElementById('mgr-sel').value;
  if(!month||!uname){ toast('❌ মাস ও সদস্য নির্বাচন করুন!'); return; }
  if(!DB.managers[month]) DB.managers[month]=[];
  if(DB.managers[month].length>=10){ toast('❌ সর্বোচ্চ ১০ জন ম্যানেজার রাখা যাবে!'); return; }
  if(!DB.managers[month].includes(uname)) DB.managers[month].push(uname);
  const u=DB.users.find(x=>x.u===uname);
  // ⚠️ CRITICAL FIX (2026-09-11): আগে যেই মাসের জন্যই নির্বাচন করা হোক
  // (এমনকি ভবিষ্যতের কোনো মাস), role='manager' *এখনই* সেট হয়ে যেত — সেই
  // মাস আসলেই শুরু হয়েছে কিনা তা একবারও চেক না করে। ফলে ভবিষ্যতের মাসের
  // জন্য কাউকে আগে থেকে বেছে রাখলে তার এক্সেস মাস শুরুর অনেক আগেই চালু
  // হয়ে যেত। এখন শুধু "চলতি মাস"-এর জন্য নির্বাচন করলেই এখনই sync হয়;
  // ভবিষ্যতের মাসের জন্য নির্বাচন করলে শুধু তালিকায় যোগ হয় — সেই মাস
  // শুরু হওয়ার পর, Controller পরের বার Admin স্ক্রিন খুললে,
  // _reconcileManagerRoles()-এর promote pass আসল role চালু করবে।
  const isCurrentMonth = (month === messMonthKey());
  // ✅ FIX (2026-08): আগে শুধু u.role==='member' হলেই sync হতো — local
  // কপি কোনো কারণে stale/ভুল দেখালে (যেমন আগে থেকেই 'manager' মনে হচ্ছে
  // কিন্তু roles/{uid} আসলে 'member') sync-ই স্কিপ হয়ে যেত, array-তে যোগ
  // হওয়া সত্ত্বেও। এখন controller ছাড়া সবার জন্য প্রতিবার sync হবে —
  // idempotent, ক্ষতি নেই, কিন্তু drift permanently আটকে যাওয়া বন্ধ হলো।
  if(isCurrentMonth && u && u.role!=='controller'){
    syncRole(uname,'manager');
    // ⚠️ RACE FIX: saveUsers() (পুরো users[] blob overwrite) বাদ — শুধু এই
    // uname-এর role field-টাই transaction দিয়ে বদলানো হয়, অন্য কারো
    // concurrent প্রোফাইল/ভূমিকা পরিবর্তন হারায় না। বিস্তারিত: db.js
    // updateUserRecord()।
    updateUserRecord(uname, rec=>{ rec.role='manager'; return rec; });
  }
  // ⚠️ CRITICAL FIX (2026-09-11): আগে পুরো DB.managers (সব মাস একসাথে)
  // currentMonthRef-এ (সেশন-শুরুর সময়ের "বর্তমান মাস", যা বদলে যেতে পারে)
  // সেভ হতো — এখন শুধু *এই* মাসের নিজের তালিকা, তারই নিজের নামের নোডে
  // সেভ হচ্ছে (months/{month}/managers/{month}) — ঠিক যেখানে
  // _cleanOrphanManagerRefs()/_purgeManagerRefsAllMonths() আগে থেকেই
  // পড়ে/লেখে, আর যেখান থেকে loadManagersForMonth() পড়বে।
  monthsRef.child(month).child('managers').child(month).set(DB.managers[month]).catch(e=>console.error('Managers save:',e));
  renderManagerInfo();
  toast(isCurrentMonth ? '✅ ম্যানেজার নির্বাচন সফল হয়েছে' : '✅ পরবর্তী মাসের জন্য সংরক্ষণ করা হয়েছে — ওই মাস শুরু হলে এক্সেস চালু হবে');
}
function removeManager(){
  if(!isOnline()){ noNetPopup(); return; }
  // ✅ NEW (2026-09-11): setManager()-এর মতো একই কারণে — UI-তে এমনিতেই
  // ctrl-only, কোড-লেভেলেও রাখলাম যাতে role sync কখনো আধা-আধি না থামে।
  if(!isController()){ toast('❌ শুধু Controller ম্যানেজার বাদ দিতে পারবেন!'); return; }
  const month=document.getElementById('mgr-month').value, uname=document.getElementById('mgr-remove').value;
  if(!month||!uname){ toast('❌ ম্যানেজার নির্বাচন করুন!'); return; }
  if(DB.managers[month]) DB.managers[month]=DB.managers[month].filter(u=>u!==uname);
  const u=DB.users.find(x=>x.u===uname);
  // ✅ FIX (2026-08): setManager()-এর মতো একই কারণে — শুধু u.role==='manager'
  // থাকলে demote হতো, stale হলে skip। এখন controller ছাড়া সবাই সবসময়
  // demote হবে, তাই removed manager-এর হাতে ভুলবশত write access থেকে যাবে না।
  if(u && u.role!=='controller'){
    syncRole(uname,'member');
    // ⚠️ RACE FIX: saveUsers() blob-overwrite বাদ — updateUserRecord()
    // transaction দিয়ে শুধু এই uname-এর role বদলায়।
    updateUserRecord(uname, rec=>{ rec.role='member'; return rec; });
  }
  // ⚠️ CRITICAL FIX (2026-09-11): setManager()-এর মতো — শুধু এই মাসের
  // নিজের তালিকা, তারই নিজের নামের নোডে সেভ হচ্ছে, "বর্তমান মাস" সেশন
  // কখন শুরু হয়েছিল তার উপর নির্ভর না করে।
  monthsRef.child(month).child('managers').child(month).set(DB.managers[month]||[]).catch(e=>console.error('Managers save:',e));
  renderManagerInfo(); toast('✅ ম্যানেজার বাদ দেওয়া হয়েছে!');
}
// saveCfg() — moved to js/rules.js (rules screen function, misplaced in ADMIN)
// Extracted: 2026-05-19 | Original lines: 2509–2536
// ✅ সদস্য dropdown বানানো (ম্যানেজার যোগ/বাদ ও সদস্য মুছে ফেলার জন্য — আগের মতোই)
function _fillAdmMemberSelects(ids){
  const sortedForSel=DB.users.filter(u=>!u.left).sort((a,b)=>{ // ✅ Resigned সদস্য বাদ
    const ai=parseInt(a.job)||Infinity, bi=parseInt(b.job)||Infinity;
    if(ai!==Infinity||bi!==Infinity) return ai-bi;
    return (a.job||'').localeCompare(b.job||'');
  });
  ids.forEach(id=>{
    const el=document.getElementById(id); if(!el) return;
    el.innerHTML='<option value="">-- নির্বাচন করুন --</option>';
    sortedForSel.forEach(u=>{ el.innerHTML+=`<option value="${esc(u.u)}">${esc(u.name)} (ID: ${esc(u.job||'-')})</option>`; });
  });
}

// ═══════════════════════════════════════════════
// ✅ NEW (2026-11-22): ID লিখে সদস্য খোঁজা (জমা/উত্তোলনের মতো)
// "মিল এডিট" ও "সদস্যের তথ্য সম্পাদনা" — দুই জায়গায় একই কোড।
// ডেটা সরাসরি DB.users থেকে খোঁজে, তাই নতুন অনুমোদিত সদস্যও সাথে সাথে পাওয়া যায়।
// hidden input-এর value-ই আগের select-এর মতো সদস্যের u (uname) ধরে রাখে,
// তাই loadAdmMeal / saveAdmMeal / loadEditMem / saveEditMem অপরিবর্তিত।
// ═══════════════════════════════════════════════
const _MEM_PICKERS={
  adm: {search:'adm-mem-search',  hidden:'adm-mem',      results:'adm-mem-results',  chip:'adm-mem-chip',  chipName:'adm-mem-chip-name',  onChange:()=>loadAdmMeal()},
  edit:{search:'edit-mem-search', hidden:'edit-mem-sel', results:'edit-mem-results', chip:'edit-mem-chip', chipName:'edit-mem-chip-name', onChange:()=>loadEditMem()},
  del: {search:'del-mem-search',  hidden:'del-mem-sel',  results:'del-mem-results',  chip:'del-mem-chip',  chipName:'del-mem-chip-name',  onChange:()=>_resignOnPick()}
};
// বাংলা সংখ্যা (১২৩) → ইংরেজি (123), যাতে বাংলা কিবোর্ডেও কাজ করে
function _memNormQ(s){
  const bn='০১২৩৪৫৬৭৮৯';
  return String(s||'').trim().toLowerCase().replace(/[০-৯]/g,d=>String(bn.indexOf(d)));
}
// খোঁজার নিয়ম: ID হুবহু মিললে আগে → ID-এর শুরু মিললে → নামের মধ্যে মিললে
function memPickMatches(q, users){
  q=_memNormQ(q);
  if(!q) return [];
  const idOf=u=>String(u.job||'').toLowerCase();
  const exact=users.filter(u=>idOf(u)===q);
  const starts=users.filter(u=>idOf(u)!==q && idOf(u).startsWith(q));
  const byName=users.filter(u=>!idOf(u).startsWith(q) && String(u.name||'').toLowerCase().includes(q));
  return [...exact,...starts,...byName];
}
function memPickSearch(key){
  const c=_MEM_PICKERS[key]; if(!c) return;
  const inp=document.getElementById(c.search), box=document.getElementById(c.results);
  if(!inp||!box) return;
  if(!_memNormQ(inp.value)){ box.style.display='none'; box.innerHTML=''; return; }
  const matches=memPickMatches(inp.value, (DB.users||[]).filter(u=>!u.left)); // ✅ Resigned সদস্য বাদ
  if(!matches.length){
    box.innerHTML='<div style="padding:12px;text-align:center;font-size:13px;color:var(--text-light)">কোনো সদস্য পাওয়া যায়নি</div>';
    box.style.display='block'; return;
  }
  box.innerHTML=safeHTML(matches.slice(0,15).map(u=>
    `<div data-uname="${esc(u.u)}" data-action="mem-pick" style="padding:10px 14px;cursor:pointer;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:10px">
      <div style="width:34px;height:34px;border-radius:50%;background:linear-gradient(135deg,var(--primary),var(--primary-light));display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:14px;flex-shrink:0">${esc(String(u.name||'?')[0])}</div>
      <div style="flex:1;min-width:0">
        <div style="font-size:14px;font-weight:700;color:var(--text)">${esc(u.name)}</div>
        <div style="font-size:12px;color:var(--primary);font-weight:600">ID: ${esc(String(u.job||'-'))}${u.room?' · রুম '+esc(u.room):''}</div>
      </div>
    </div>`).join(''));
  box.style.display='block';
  box.onclick=function(e){
    const item=e.target.closest('[data-action="mem-pick"]');
    if(item) memPickSelect(key, item.getAttribute('data-uname'));
  };
}
// Enter চাপলে প্রথম ফলাফল সিলেক্ট হবে
function memPickKey(e, key){
  if(e.key!=='Enter') return;
  e.preventDefault();
  const c=_MEM_PICKERS[key]; if(!c) return;
  const first=document.querySelector('#'+c.results+' [data-action="mem-pick"]');
  if(first) memPickSelect(key, first.getAttribute('data-uname'));
}
function memPickSelect(key, uname){
  const c=_MEM_PICKERS[key]; if(!c) return;
  const u=DB.users.find(x=>x.u===uname); if(!u) return;
  document.getElementById(c.hidden).value=uname;
  const inp=document.getElementById(c.search); if(inp) inp.value='';
  const box=document.getElementById(c.results); if(box){ box.style.display='none'; box.innerHTML=''; }
  const chip=document.getElementById(c.chip);
  if(chip){
    chip.style.display='flex';
    document.getElementById(c.chipName).innerHTML=safeHTML(
      `✅ ${esc(u.name)} &nbsp;<span style="font-size:11px;color:var(--text-light)">| ID: ${esc(String(u.job||'-'))}</span>`);
  }
  c.onChange();
}
// silent=true হলে (initAdmin থেকে) loadAdmMeal/loadEditMem ডাকা হয় না
function memPickClear(key, silent){
  const c=_MEM_PICKERS[key]; if(!c) return;
  const h=document.getElementById(c.hidden); if(h) h.value='';
  const inp=document.getElementById(c.search); if(inp) inp.value='';
  const box=document.getElementById(c.results); if(box){ box.style.display='none'; box.innerHTML=''; }
  const chip=document.getElementById(c.chip); if(chip) chip.style.display='none';
  if(!silent) c.onChange();
  else if(key==='edit'){ const f=document.getElementById('edit-mem-form'); if(f) f.style.display='none'; }
  else if(key==='adm'){ const p=document.getElementById('adm-pqo'); if(p) p.style.display='none'; }
  else if(key==='del'){ const o=document.getElementById('del-opts'); if(o) o.style.display='none'; }
}

// ✅ UPGRADE: "মিল এডিট" পপআপ খোলার সময় কল হয় — প্রতিবার আগামীকালের
// তারিখ দিয়ে রিসেট করে দেয় (initAdmin() একবারই চলে, কিন্তু popup বারবার খোলা যায়)
function openAdmMealPopup(){
  const dt=document.getElementById('adm-dt');
  if(dt){
    dt.value=nextDay(tod());
    applyMessCycleBounds('adm-dt', null, true);
    appendDayToBNLabel('adm-dt');
  }
  memPickClear('adm'); // ভুল সদস্যের মিল যেন এডিট না হয় — প্রতিবার নতুন করে খুঁজে নিতে হবে
  tog('card-adm-meal');
}
// ✅ NEW: "সদস্যের তথ্য সম্পাদনা" পপআপ খোলার সময় সার্চ রিসেট
function openEditMemPopup(){
  memPickClear('edit');
  tog('card-edit-mem');
}
// ✅ UPGRADE: মিল আপডেট পেজের মতো ‹ › বাটন দিয়ে তারিখ পরিবর্তন
function shiftAdmDate(delta){
  const dt=document.getElementById('adm-dt');
  if(!dt || !dt.value) return;
  const {minDate,maxDate}=getMessCycleBounds(null, true); // extendToNext
  const d=new Date(dt.value); d.setDate(d.getDate()+delta);
  const newDate=toISODate(d);
  if(newDate<minDate||newDate>maxDate) return; // চক্রের বাইরে গেলে কিছু হবে না
  dt.value=newDate;
  updateDateLabel('adm-dt');
  appendDayToBNLabel('adm-dt');
  loadAdmMeal();
}
function loadAdmMeal(){
  const uname=document.getElementById('adm-mem').value, dateStr=document.getElementById('adm-dt').value;
  if(!uname||!dateStr){ document.getElementById('adm-pqo').style.display='none'; return; }
  document.getElementById('adm-pqo').style.display='block';
  const meal=DB.meals[uname+'_'+dateStr]||{b:{t:'off',q:1},l:{t:'off',q:1},d:{t:'off',q:1}};
  admBuf={uname,dateStr,b:{...meal.b},l:{...meal.l},d:{...meal.d}};
  ['b','l','d'].forEach(t=>{
    const m=meal[t]||{t:'off',q:1};
    document.getElementById('adm-qty-'+t).value=m.q||1;
    hlPQO(t,m.t||'off',true);
  });
}
function setAdmPQO(t,val){ if(!admBuf[t]) admBuf[t]={t:'off',q:1}; admBuf[t].t=val; hlPQO(t,val,true); }
function saveAdmMeal(){
  if(!isOnline()){ noNetPopup(); return; }
  if(!admBuf.uname||!admBuf.dateStr){ toast('❌ সদস্য ও তারিখ নির্বাচন করুন!'); return; }
  ['b','l','d'].forEach(t=>{ if(!admBuf[t]) admBuf[t]={t:'off',q:1}; admBuf[t].q=parseInt(document.getElementById('adm-qty-'+t).value)||1; });
  const _admKey=admBuf.uname+'_'+admBuf.dateStr;
  const _admVal={b:{...admBuf.b},l:{...admBuf.l},d:{...admBuf.d}};
  DB.meals[_admKey]=_admVal;
  // 🐛 BUG FIX: mealMmKey পাস করা হতো না — ফলে তারিখ পরের মেস মাসে পড়লেও
  // (যেমন চক্রের শেষ দিন রাত ৯টার পর "১১ তারিখ" চালু করা হলে) এটা সবসময়
  // currentMonthRef (চলতি মাসের bucket)-এ সেভ হতো। toast "✅ সেভ হয়েছে"
  // দেখাত কিন্তু আসল ডেটা ভুল bucket-এ যেত, তাই পরের মাসের রিপোর্টে/মিল
  // তালিকায় দেখা যেত না। meal.js-এর saveMeal() এর মতোই এখন সঠিক bucket
  // বের করে পাঠানো হচ্ছে।
  const _admMmKey = messMonthKey(new Date(admBuf.dateStr));
  // ✅ FIX: saveDB() বাদ — শুধু এই একটা meal entry save হবে।
  // saveDB() → saveMonth() → পুরো meals object overwrite (race condition)।
  saveMealEntry(_admKey, _admVal, _admMmKey);
  invalidateMealIndex(); invalidateMealRateCache(); invalidateMemberCountsCache();
  toast('✅ মিল আপডেট হয়েছে'); closeAdmPopup();
}
// Edit member
function loadEditMem(){
  const uname=document.getElementById('edit-mem-sel').value;
  const frm=document.getElementById('edit-mem-form');
  if(!uname){ frm.style.display='none'; return; }
  const u=DB.users.find(x=>x.u===uname); if(!u){ frm.style.display='none'; return; }
  frm.style.display='block';
  document.getElementById('edit-mem-name').value=u.name||'';
  document.getElementById('edit-mem-room').value=u.room||'';
  document.getElementById('edit-mem-mob').value=u.mob||'';
  document.getElementById('edit-mem-job').value=u.job||'';
  document.getElementById('edit-mem-type').value=u.type||'inside';
  document.getElementById('edit-mem-joined').textContent=u.joined||'—';
  const remEl=document.getElementById('edit-mem-remarks');
  if(remEl) remEl.value=u.remarks||'';
}
function saveEditMem(){
  if(!isOnline()){ noNetPopup(); return; }
  const uname=document.getElementById('edit-mem-sel').value; if(!uname) return;
  const u=DB.users.find(x=>x.u===uname); if(!u) return;
  const newName=sanitizeInput(document.getElementById('edit-mem-name').value);
  const newRoom=sanitizeInput(document.getElementById('edit-mem-room').value).slice(0,20);
  const newMob=sanitizeInput(document.getElementById('edit-mem-mob').value);
  const newJob=sanitizeInput(document.getElementById('edit-mem-job').value).slice(0,30);
  const newType=document.getElementById('edit-mem-type').value;
  const remEl=document.getElementById('edit-mem-remarks');
  const newRemarks=remEl ? sanitizeInput(remEl.value,300) : (u.remarks||'');
  if(newName && !validName(newName)){ toast('❌ নাম সঠিক নয়!'); return; }
  if(newMob && !validMobile(newMob)){ toast('❌ মোবাইল নম্বর সঠিক নয়!'); return; }
  if(newName) u.name=newName;
  u.room=newRoom;
  if(newMob) u.mob=newMob;
  u.job=newJob;
  u.remarks=newRemarks;
  // joined ও activeFrom edit করা নিষিদ্ধ — registration-এ set হয়, পরে অপরিবর্তনীয়
  // ✅ NEW (2026-09-12): 'office' যোগ হলো — থার্ড-পার্টি/অফিস-বিল সদস্যের জন্য।
  if(['inside','outside','cook','office'].includes(newType)) u.type=newType;

  // ✅ FIX: saveDB() বাদ — শুধু users (global data) পরিবর্তন হয়েছে।
  // saveDB() → saveMonth() month arrays overwrite করত।
  // ⚠️ RACE FIX: saveGlobal()+saveUsers() (blob overwrite) বাদ। এই ৬টা
  // field (name/room/mob/job/type/remarks) — যেগুলো উপরে u-তে বসানো হয়েছে —
  // সেগুলোই শুধু transaction দিয়ে Firebase-এর *fresh* array-তে বসানো হয়,
  // তাই ঠিক এই মুহূর্তে অন্য কোনো সদস্যের নিজের প্রোফাইল সেভ (বা অন্য কোনো
  // admin-এর ভিন্ন কারো এডিট) একসাথে ঘটলেও একে অপরের পরিবর্তন মুছে না।
  updateUserRecord(uname, rec=>{
    rec.name=u.name; rec.room=u.room; rec.mob=u.mob; rec.job=u.job; rec.type=u.type;
    rec.remarks=u.remarks;
    return rec;
  });

  // ✅ users/{uid} path-ও update করো — না হলে refresh-এ পুরনো data ফিরে আসে
  if(u.uid){
    firebase.database().ref('users/'+u.uid).update({
      name:   u.name||'',
      mobile: u.mob||'',
      room:   u.room||'',
      jobId:  u.job||'',
      type:   u.type||'inside',
    }).catch(e=>console.warn('EditMem uid sync error:',e));
  }

  toast('✅ সদস্যের তথ্য সংরক্ষিত হয়েছে!'); closeAdmPopup(); initAdmin();
}
// ═══════════════════════════════════════════════
// ✅ NEW (2026-11-23): সদস্য বাদ দিন (Resigned) — আগের "সদস্য মুছে ফেলুন"-এর বদলে
// সমস্যা ছিল: সদস্যকে DB.users থেকে মুছলে পুরনো মাসের মোট মিল কমে গিয়ে মিল রেট ও সবার বিল
// বদলে যেত। এখন রেকর্ড থেকে যায়, শুধু চিহ্ন বসে:
//   left:true, activeTo:'YYYY-MM' (শেষ মাস), leftOn:'YYYY-MM-DD'
// activeTo পর্যন্ত সব মাসের হিসাব আগের মতোই; পরের মাস থেকে সব চলতি তালিকা থেকে বাদ।
// লগইন বন্ধ করতে users/{uid}, roles/{uid}, pendingApprovals/{uid} আগের মতোই মোছা হয়।
// ═══════════════════════════════════════════════
function _resignOnPick(){
  const uname=(document.getElementById('del-mem-sel')||{}).value||'';
  const opts=document.getElementById('del-opts');
  const sel=document.getElementById('del-last-mm');
  if(!opts||!sel) return;
  if(!uname){ opts.style.display='none'; sel.innerHTML=''; return; }
  const u=DB.users.find(x=>x.u===uname);
  const cur=messMonthKey();
  // শেষ ১৩টা মেস-মাস (চলতি মাস সবার আগে); সদস্যের যোগদানের আগের মাস দেখানো হয় না
  let keys=[], k=cur;
  for(let i=0;i<13;i++){ keys.push(k); k=prevCycleKeyOf(k); }
  if(u && u.activeFrom){ const f=keys.filter(m=>m>=u.activeFrom); if(f.length) keys=f; }
  sel.innerHTML=keys.map(m=>`<option value="${esc(m)}">${esc(bnCycleLabel(m))}${m===cur?' (চলতি মাস)':''}</option>`).join('');
  // ডিফল্ট: চলতি মাসে মিল থাকলে চলতি মাস, নাহলে আগের মাস (মাস ক্লোজ ও টাকা মেটানোর পর সরানো হয়)
  const def=(messMonthMeals(uname,cur)>0) ? cur : prevCycleKeyOf(cur);
  sel.value=keys.includes(def)?def:keys[0];
  opts.style.display='block';
}
function resignMember(){
  if(!isOnline()){ noNetPopup(); return; }
  const uname=document.getElementById('del-mem-sel').value;
  if(!uname){ toast('❌ সদস্য নির্বাচন করুন!'); return; }
  const u=DB.users.find(x=>x.u===uname);
  if(!u){ toast('❌ সদস্য পাওয়া যায়নি!'); return; }
  if(CU && CU.u===uname){ toast('❌ নিজেকে সদস্য তালিকা থেকে বাদ দেওয়া যাবে না!'); return; }
  const lastMm=(document.getElementById('del-last-mm')||{}).value;
  if(!lastMm){ toast('❌ শেষ মাস নির্বাচন করুন!'); return; }

  const curKey=messMonthKey();
  const curMeals=messMonthMeals(uname,curKey);
  // চলতি মাসে মিল থাকলে শেষ মাস অবশ্যই চলতি মাস হতে হবে — নাহলে ওই মিল হিসাব থেকে বাদ পড়বে
  if(curMeals>0 && lastMm<curKey){
    toast('❌ চলতি মাসে এই সদস্যের '+curMeals.toFixed(2)+' মিল রয়েছে — শেষ মাস হিসেবে "চলতি মাস" নির্বাচন করুন।');
    return;
  }
  const _dep=(DB.transactions||[]).filter(tx=>tx.uname===uname&&tx.type==='deposit'&&dateInMessMonth(tx.date,curKey)).reduce((s,tx)=>s+(tx.amount||0),0);
  const _with=(DB.transactions||[]).filter(tx=>tx.uname===uname&&tx.type==='withdraw'&&dateInMessMonth(tx.date,curKey)).reduce((s,tx)=>s+(tx.amount||0),0);
  const bal=getPreBal(uname,curKey)+(_dep-_with);
  const balWarn=bal!==0
    ? `\n\n⚠️ লক্ষ্য করুন: এই সদস্যের বর্তমান ব্যালেন্স ৳${Math.abs(bal).toFixed(2)} (${bal>0?'জমা রয়েছে':'বকেয়া রয়েছে'})। হিসাব নিষ্পত্তি সম্পন্ন হয়েছে কি?`
    : '';

  showModal('সদস্য বাদ দিন',
    `${u.name||uname}-কে "মেস ছেড়েছেন (Resigned)" হিসেবে চিহ্নিত করে সদস্য তালিকা থেকে বাদ দেওয়া হবে।\n\n• শেষ মাস: ${bnCycleLabel(lastMm)}\n• ${bnCycleLabel(lastMm)} পর্যন্ত পূর্ববর্তী সকল হিসাব, মিল রেট ও রিপোর্ট অপরিবর্তিত থাকবে\n• ${bnCycleLabel(nextCycleKey(lastMm))} থেকে তিনি কোনো তালিকা বা হিসাবে অন্তর্ভুক্ত হবেন না এবং লগইন করতে পারবেন না${balWarn}`,
  ()=>{
    const targetUid=u.uid;
    // ✅ রেকর্ড মোছা হয় না — শুধু চিহ্ন বসে (transaction দিয়ে, অন্য কারো পরিবর্তন না হারিয়ে)
    updateUserRecord(uname, rec=>{ rec.left=true; rec.activeTo=lastMm; rec.leftOn=tod(); rec.role='member'; return rec; });
    updateControllers(uname, false);
    // ম্যানেজার তালিকা: শেষ মাসের পরের মাসগুলো থেকেই শুধু সরানো হয় — আগের মাসে কে ম্যানেজার ছিল সেই ইতিহাস অক্ষত
    Object.keys(DB.managers).forEach(m=>{ if(m>lastMm) DB.managers[m]=(DB.managers[m]||[]).filter(x=>x!==uname); });
    (function _purgeManagerRefsAfter(){
      if(typeof monthsRef==='undefined'||!monthsRef) return;
      const base=messMonthKey(); let [py,pm]=base.split('-').map(Number);
      for(let i=0;i<24;i++){
        const pk=py+'-'+String(pm).padStart(2,'0');
        if(pk>lastMm){
          monthsRef.child(pk).child('managers').child(pk).once('value').then(snap=>{
            const arr=snap.val();
            if(Array.isArray(arr)&&arr.includes(uname)){
              monthsRef.child(pk).child('managers').child(pk).set(arr.filter(x=>x!==uname)).catch(()=>{});
            }
          }).catch(()=>{});
        }
        pm--; if(pm<1){ pm=12; py--; }
      }
    })();
    // লগইন বন্ধ: users/{uid} + roles/{uid} + pendingApprovals/{uid} (আগের মতোই)
    if(targetUid){
      firebase.database().ref('users/'+targetUid).remove().catch(()=>{});
      firebase.database().ref('roles/'+targetUid).remove().catch(()=>{});
      firebase.database().ref('pendingApprovals/'+targetUid).remove().catch(()=>{});
    }
    closeAdmPopup(); initAdmin(); toast('✅ '+(u.name||uname)+' — মেস ছেড়েছেন (Resigned) হিসেবে সদস্য তালিকা থেকে বাদ দেওয়া হয়েছে');
  });
}
// Controller management
function renderControllerList(){
  const div=document.getElementById('ctrl-list'); if(!div) return;
  if(!DB.controllers.length){ div.innerHTML='<p class="muted">কোনো Controller নেই</p>'; }
  else{
    div.innerHTML = safeHTML(DB.controllers.map(c=>{
      const usr=DB.users.find(x=>x.u===c);
      if(!usr) return '';
      return`<div class="ctrl-edit-row">
        <div style="flex:1">
          <div style="font-size:14px;font-weight:600">${esc(usr.name)}</div>
          <div style="font-size:12px;color:var(--text-light);margin-top:2px">
            <span class="ctrl-id-badge">ID: ${esc(c)}</span>
            &nbsp; রুম ${esc(usr.room||'-')} · ${esc(usr.job||'-')}
          </div>
        </div>
      </div>`;
    }).join(''));
  }
  const addSel=document.getElementById('ctrl-add-sel');
  const remSel=document.getElementById('ctrl-rem-sel');
  addSel.innerHTML='<option value="">-- সদস্য নির্বাচন --</option>';
  remSel.innerHTML='<option value="">-- Controller নির্বাচন --</option>';
  DB.users.filter(u=>!u.left && !DB.controllers.includes(u.u)).sort((a,b)=>(parseInt(a.job)||0)-(parseInt(b.job)||0)).forEach(u=>{ addSel.innerHTML+=`<option value="${esc(u.u)}">${esc(u.name)} (ID: ${esc(u.job||'-')})</option>`; });
  DB.controllers.forEach(c=>{ const usr=DB.users.find(x=>x.u===c); if(usr) remSel.innerHTML+=`<option value="${esc(c)}">${esc(usr.name)} (ID: ${esc(c)})</option>`; });
}
function addController(){
  if(!isOnline()){ noNetPopup(); return; }
  const uname=document.getElementById('ctrl-add-sel').value; if(!uname){ toast('❌ সদস্য নির্বাচন করুন!'); return; }
  if(DB.controllers.length>=5){ toast('❌ সর্বোচ্চ ৫ জন Controller রাখা যাবে!'); return; }
  const u=DB.users.find(x=>x.u===uname);
  if(u){
    syncRole(uname,'controller');
    // ⚠️ RACE FIX: u.role='controller'-এর সরাসরি mutation + saveUsers()
    // (blob) বাদ — transaction দিয়ে শুধু এই uname-এর role বদলায়।
    updateUserRecord(uname, rec=>{ rec.role='controller'; return rec; });
  }
  // ⚠️ RACE FIX: DB.controllers.push()+saveControllers() (blob overwrite)
  // বাদ — updateControllers() transaction দিয়ে fresh array-তে যোগ করে।
  updateControllers(uname, true);
  renderControllerList(); toast('✅ Controller যোগ করা হয়েছে!');
}
function removeController(){
  if(!isOnline()){ noNetPopup(); return; }
  const uname=document.getElementById('ctrl-rem-sel').value; if(!uname){ toast('❌ Controller নির্বাচন করুন!'); return; }
  if(uname===CU.u){ toast('❌ নিজেকে Controller থেকে বাদ দেওয়া যাবে না!'); return; }
  const u=DB.users.find(x=>x.u===uname);
  syncRole(uname,'member');
  // ⚠️ RACE FIX: DB.controllers.filter()+saveControllers() এবং
  // u.role='member'+saveUsers() (দুটোই blob overwrite) বাদ — নিচের দুটো
  // transaction-based helper দিয়ে শুধু এই uname-এর রেকর্ড বদলায়।
  updateControllers(uname, false);
  if(u&&u.role==='controller'){ updateUserRecord(uname, rec=>{ rec.role='member'; return rec; }); }
  renderControllerList(); toast('✅ Controller বাদ দেওয়া হয়েছে!');
}

// ═══════════════════════════════════════════════
// DAY PDF DOWNLOAD (CSV এর পরিবর্তে)
// ═══════════════════════════════════════════════
function downloadDayPDF(){
  // Debug: library check
  if(typeof html2canvas === 'undefined'){
    toast('❌ html2canvas লোড হয়নি! পেজ রিফ্রেশ করুন।');
    console.error('html2canvas not loaded');
    return;
  }
  if(!window.jspdf || !window.jspdf.jsPDF){
    toast('❌ jsPDF লোড হয়নি! পেজ রিফ্রেশ করুন।');
    console.error('jsPDF not loaded');
    return;
  }
  toast('⏳ শুরু হচ্ছে...');
  try{
  const dt = homeViewDate || tod();
  const dtObj = new Date(dt+'T00:00:00');
  const dd=String(dtObj.getDate()).padStart(2,'0');
  const mm=String(dtObj.getMonth()+1).padStart(2,'0');
  const yy=String(dtObj.getFullYear()).slice(2);
  const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const dayName=days[dtObj.getDay()];

  // ── Totals ──
  let totBQ=0,totLQ=0,totDQ=0,totBM=0,totLM=0,totDM=0;
  // ✅ FIX (2026-11-28): ব্লক করা সদস্যও আনব্লকের মতোই তালিকা ও মোটে থাকবেন (মিল না থাকলেও সারি আসবে)।
  // মাস ধরা হয় দেখা তারিখের (dt) — ফলে পুরনো তারিখে Resigned সদস্য বাদ পড়ে না।
  const activeUsers = DB.users.filter(u=>isActiveInMonth(u, messMonthKey(new Date(dt+'T00:00:00'))));
  activeUsers.forEach(u=>{
    const meal=DB.meals[u.u+'_'+dt]||{};
    const bm=meal.b||{t:'off',q:1}, lm=meal.l||{t:'off',q:1}, dm=meal.d||{t:'off',q:1};
    if(bm.t!=='off'){ totBQ+=(bm.q||1); totBM+=mTV('b',bm,dt,u.type); }
    if(lm.t!=='off'){ totLQ+=(lm.q||1); totLM+=mTV('l',lm,dt,u.type); }
    if(dm.t!=='off'){ totDQ+=(dm.q||1); totDM+=mTV('d',dm,dt,u.type); }
  });
  const grandTotal=(totBM+totLM+totDM).toFixed(2);

  // ── Sort by job ID ──
  const sorted = [...activeUsers].sort((a,b)=>{
    const aj=parseInt(a.job)||0, bj=parseInt(b.job)||0;
    if(aj&&bj) return aj-bj;
    return String(a.job||'').localeCompare(String(b.job||''));
  });

  // ── দুই কলামের layout: প্রতি row-এ দুজন member ──────────────────────────
  // Spreadsheet অনুযায়ী column order: ID | নাম | Total | সকাল | দুপুর | রাত
  // ৬০ জন → ৩০ row → এক পেজেই সব

  // একটা member-এর ৬টা cell তৈরি করে দেয়
  // u=null হলে ফাঁকা cell (odd-count member list-এর শেষ row-এর ডান দিক)
  function _mCells(u){
    if(!u) return '<td></td><td></td><td></td><td></td><td></td><td></td>';
    const meal=DB.meals[u.u+'_'+dt]||{};
    const bm=meal.b||{t:'off',q:1}, lm=meal.l||{t:'off',q:1}, dm=meal.d||{t:'off',q:1};
    const bv=mTV('b',bm,dt,u.type), lv=mTV('l',lm,dt,u.type), dv=mTV('d',dm,dt,u.type);
    const tot=(bv+lv+dv);
    const isOff=(bm.t==='off'&&lm.t==='off'&&dm.t==='off');
    // meal cell: P বা Q দেখায়, off হলে —
    const mc=(m)=>{
      if(m.t==='off') return `<td style="text-align:center;color:#ccc;padding:1px 2px;font-size:9px;">—</td>`;
      const q=m.q&&m.q>1?'×'+m.q:'';
      // ✅ উজ্জ্বলতা বাড়ানো: আগের #1a6b3c/#1565c0 (একটু dull) → এখন vivid green/blue
      // size একই থাকল, শুধু রং বেশি জ্বলজ্বলে — চোখে তাড়াতাড়ি পড়বে
      const c=m.t==='P'?'#16a34a':'#2563eb';
      return `<td style="text-align:center;font-weight:700;color:${c};padding:1px 2px;font-size:9px;">${m.t+q}</td>`;
    };
    return `
      <td style="padding:1px 3px;font-size:9px;color:#555;white-space:nowrap;overflow:hidden;">${String(u.job||u.u).substring(0,8)}</td>
      <td style="padding:1px 3px;font-size:9px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:145px;">${(u.name||'').substring(0,40)}</td>
      <td style="text-align:right;padding:1px 4px;font-size:9px;font-weight:700;color:${isOff?'#ccc':'#1a2e22'};">${isOff?'—':tot.toFixed(2)}</td>
      ${mc(bm)}${mc(lm)}${mc(dm)}`;
  }

  // sorted-কে দুই ভাগ: বাম অর্ধেক + ডান অর্ধেক
  const _half=Math.ceil(sorted.length/2);
  const rowHtmlArr=[];
  for(let i=0;i<_half;i++){
    const uL=sorted[i], uR=sorted[i+_half]; // uR undefined হতে পারে শেষ row-এ
    const bg=i%2===0?'#f5f9f5':'#ffffff';
    rowHtmlArr.push(`<tr style="background:${bg};border-top:1px solid #e8f0eb;">
      ${_mCells(uL)}
      <td style="width:6px;background:#c4d9c4;padding:0;"></td>
      ${_mCells(uR)}
    </tr>`);
  }

  const WRAP_W=720;
  const _thead=`<thead>
    <tr style="background:#1a6b3c;color:#fff;font-size:9px;">
      <!-- বাম কলাম header -->
      <th style="padding:3px 3px;text-align:left;width:48px;">ID</th>
      <th style="padding:3px 3px;text-align:left;width:130px;">নাম</th>
      <th style="padding:3px 4px;text-align:right;width:40px;">Total</th>
      <th style="padding:3px 2px;text-align:center;width:38px;">সকাল</th>
      <th style="padding:3px 2px;text-align:center;width:38px;">দুপুর</th>
      <th style="padding:3px 2px;text-align:center;width:38px;">রাত</th>
      <!-- মাঝের separator -->
      <th style="width:6px;background:#0f4526;padding:0;"></th>
      <!-- ডান কলাম header -->
      <th style="padding:3px 3px;text-align:left;width:48px;">ID</th>
      <th style="padding:3px 3px;text-align:left;width:130px;">নাম</th>
      <th style="padding:3px 4px;text-align:right;width:40px;">Total</th>
      <th style="padding:3px 2px;text-align:center;width:38px;">সকাল</th>
      <th style="padding:3px 2px;text-align:center;width:38px;">দুপুর</th>
      <th style="padding:3px 2px;text-align:center;width:38px;">রাত</th>
    </tr>
  </thead>`;
  const _tfoot=`<tfoot>
    <!-- Grand Total: বাম দিকে count, ডান দিকে মোট -->
    <tr style="background:#0f4526;color:#fff;font-weight:700;font-size:9px;">
      <td colspan="2" style="padding:3px 4px;">Grand Total</td>
      <td style="padding:3px 4px;text-align:right;color:#fcd34d;">${grandTotal}</td>
      <td style="padding:3px 2px;text-align:center;">${totBQ}(${totBM.toFixed(2)})</td>
      <td style="padding:3px 2px;text-align:center;">${totLQ}(${totLM.toFixed(2)})</td>
      <td style="padding:3px 2px;text-align:center;">${totDQ}(${totDM.toFixed(2)})</td>
      <td style="background:#0a3520;padding:0;"></td>
      <td colspan="6" style="padding:3px 4px;text-align:center;font-size:8px;color:rgba(255,255,255,.7);">P=Plant · Q=Quarter · off=— · Generated: ${dd}.${mm}.20${yy}</td>
    </tr>
  </tfoot>`;
  const _header=`
    <!-- Header: title + date -->
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #1a6b3c;padding-bottom:5px;margin-bottom:7px;">
      <div style="font-size:13px;font-weight:700;color:#1a6b3c;">Daily Meal Sheet</div>
      <div><span style="font-size:12px;font-weight:700;">${dd}-${mm}-20${yy}</span><span style="font-size:9px;color:#666;margin-left:5px;">${dayName}</span></div>
    </div>

    <!-- Summary: ৪টা card -->
    <div style="display:flex;gap:6px;margin-bottom:7px;">
      <div style="flex:1;background:#fff8f0;border:1px solid #f0a05a;border-radius:4px;padding:3px 5px;text-align:center;">
        <div style="font-size:8px;color:#888;">Morning</div>
        <div style="font-size:12px;font-weight:700;color:#ea580c;">${totBQ}<span style="font-size:8px;font-weight:400;"> (${totBM.toFixed(2)})</span></div>
      </div>
      <div style="flex:1;background:#f0fff4;border:1px solid #5abf7a;border-radius:4px;padding:3px 5px;text-align:center;">
        <div style="font-size:8px;color:#888;">Lunch</div>
        <div style="font-size:12px;font-weight:700;color:#16a34a;">${totLQ}<span style="font-size:8px;font-weight:400;"> (${totLM.toFixed(2)})</span></div>
      </div>
      <div style="flex:1;background:#f0f4ff;border:1px solid #5a7abf;border-radius:4px;padding:3px 5px;text-align:center;">
        <div style="font-size:8px;color:#888;">Night</div>
        <div style="font-size:12px;font-weight:700;color:#2563eb;">${totDQ}<span style="font-size:8px;font-weight:400;"> (${totDM.toFixed(2)})</span></div>
      </div>
      <div style="flex:1;background:#1a6b3c;border-radius:4px;padding:3px 5px;text-align:center;">
        <div style="font-size:8px;color:rgba(255,255,255,.75);">Total</div>
        <div style="font-size:12px;font-weight:700;color:#fff;">${grandTotal}</div>
      </div>
    </div>`;

  // ✅ প্রতিটা page-এর HTML বানানোর reusable function — header+thead সব
  // page-এ repeat হয়, tfoot শুধু শেষ page-এ। rowSlice = এই page-এ যেই rows যাবে।
  function _buildPage(rowSlice,isLast){
    return `<div style="font-family:Arial,sans-serif;background:#fff;padding:8px 12px;width:${WRAP_W}px;color:#1a2e22;">
      ${_header}
      <table style="width:100%;border-collapse:collapse;">
        ${_thead}<tbody>${rowSlice.join('')}</tbody>${isLast?_tfoot:''}
      </table>
    </div>`;
  }

  // ✅ Step 1: পুরো table একবার off-screen বানিয়ে আসল row height measure করো।
  // হাতে-হিসাব করা সংখ্যা না — সরাসরি DOM থেকে মাপ নেওয়া হচ্ছে, তাই member
  // সংখ্যা ৬০ হোক বা ১২০ বা তার বেশি, হিসাব নিজে থেকেই ঠিক থাকবে।
  const _measureWrap=document.createElement('div');
  _measureWrap.style.cssText='position:absolute;left:-9999px;top:0;z-index:-1;';
  _measureWrap.innerHTML=_buildPage(rowHtmlArr,true);
  document.body.appendChild(_measureWrap);
  void _measureWrap.offsetHeight; // layout flush নিশ্চিত করো

  const _trEls=Array.from(_measureWrap.querySelectorAll('tbody tr'));
  const _tfootEl=_measureWrap.querySelector('tfoot');
  const rowTop=_trEls.map(r=>r.offsetTop);
  const rowBot=_trEls.map(r=>r.offsetTop+r.offsetHeight);
  const overheadPx=rowTop.length?rowTop[0]:0; // header+summary+thead-এর উচ্চতা
  const tfootPx=_tfootEl?_tfootEl.offsetHeight:0;
  document.body.removeChild(_measureWrap);

  // mm↔px সম্পর্ক: wrap-এর CSS width-ই PDF-এ 210mm হয়ে যায় (html2canvas-এর
  // scale যাই হোক, addImage-এ canvas.width থেকে এটা বাতিল হয়ে যায়)।
  const imgW=210;
  const mmPerCssPx=imgW/WRAP_W;
  const SAFE_PAGE_MM=290; // 297mm-এর নিচে কিছু safety margin
  const maxPageCssPx=SAFE_PAGE_MM/mmPerCssPx;
  // প্রতি page-এ header+thead repeat হবে, এবং কোনটা শেষ page হবে আগে জানা
  // নেই — তাই সবসময় tfoot-এর জায়গাও reserve রাখা হলো (নিরাপদ পদ্ধতি)।
  const rowBudgetPx=maxPageCssPx-overheadPx-tfootPx;

  // ✅ Step 2: measured উচ্চতা দিয়ে precise chunk বানাও — কোনো row মাঝখানে কাটবে না
  const chunks=[];
  let chunkStart=0;
  for(let i=0;i<_trEls.length;i++){
    const usedByChunk=rowBot[i]-rowTop[chunkStart];
    if(usedByChunk>rowBudgetPx && i>chunkStart){
      chunks.push([chunkStart,i-1]);
      chunkStart=i;
    }
  }
  if(_trEls.length>0) chunks.push([chunkStart,_trEls.length-1]);

  const {jsPDF}=window.jspdf;
  const doc=new jsPDF({orientation:'portrait',unit:'mm',format:'a4'});

  // ✅ Step 3: প্রতিটা chunk আলাদাভাবে render + আলাদা PDF page — একটা বড় canvas
  // কেটে ভাগ করা হচ্ছে না, তাই কোনো row দুই page-এ ভাগ হওয়ার সুযোগ নেই।
  toast('⏳ PDF তৈরি হচ্ছে...');
  function _renderChunk(idx){
    if(idx>=chunks.length){ doc.save(`${dd}.${mm}.${yy}_mealsheet.pdf`); toast('✅ PDF তৈরি হয়েছে!'); return; }
    const [s,e]=chunks[idx];
    const isLast=(idx===chunks.length-1);
    const wrap=document.createElement('div');
    wrap.style.cssText='position:absolute;left:-9999px;top:0;z-index:-1;';
    wrap.innerHTML=_buildPage(rowHtmlArr.slice(s,e+1),isLast);
    document.body.appendChild(wrap);
    html2canvas(wrap.firstChild,{scale:2,useCORS:true,backgroundColor:'#fff'}).then(canvas=>{
      document.body.removeChild(wrap);
      if(idx>0) doc.addPage();
      const imgH=(canvas.height*imgW)/canvas.width;
      doc.addImage(canvas.toDataURL('image/jpeg',0.88),'JPEG',0,0,imgW,imgH);
      _renderChunk(idx+1);
    }).catch(e=>{ document.body.removeChild(wrap); toast('❌ PDF তৈরিতে সমস্যা!'); console.error(e); });
  }
  _renderChunk(0);
  } catch(err){ toast('❌ Error: '+err.message); console.error('downloadDayPDF error:',err); }
}

// ═══════════════════════════════════════════════
// DAILY MEAL SHEET — HD PNG (একই ডিজাইন, শুধু PDF-এর বদলে
// সরাসরি একটা লম্বা high-resolution ছবি ডাউনলোড হয়)
//
// ইচ্ছাকৃতভাবে downloadDayPDF()-এর থেকে সম্পূর্ণ আলাদা,
// স্বনির্ভর ফাংশন হিসেবে লেখা হয়েছে (ডেটা/HTML-বানানোর
// লজিক ইচ্ছাকৃতভাবে duplicate করা) — যাতে এটা যোগ করতে
// গিয়ে existing, কাজ-করা PDF ফাংশনটার একটা লাইনও ছুঁতে
// না হয়। ছবির কোনো A4-page উচ্চতার সীমা নেই বলে
// downloadDayPDF()-এর মতো measurement/chunking লজিক এখানে
// লাগেনি — পুরো টেবিল (সবগুলো row + grand total) একটাই
// canvas-এ বসে, যত লম্বাই হোক।
// ═══════════════════════════════════════════════
function downloadDayImage(){
  if(typeof html2canvas === 'undefined'){
    toast('❌ html2canvas লোড হয়নি! পেজ রিফ্রেশ করুন।');
    console.error('html2canvas not loaded');
    return;
  }
  toast('⏳ শুরু হচ্ছে...');
  try{
  const dt = homeViewDate || tod();
  const dtObj = new Date(dt+'T00:00:00');
  const dd=String(dtObj.getDate()).padStart(2,'0');
  const mm=String(dtObj.getMonth()+1).padStart(2,'0');
  const yy=String(dtObj.getFullYear()).slice(2);
  const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const dayName=days[dtObj.getDay()];

  // ── Totals (downloadDayPDF()-এর সাথে অভিন্ন হিসাব) ──
  let totBQ=0,totLQ=0,totDQ=0,totBM=0,totLM=0,totDM=0;
  // ✅ FIX (2026-11-28): ব্লক করা সদস্যও আনব্লকের মতোই তালিকা ও মোটে থাকবেন (মিল না থাকলেও সারি আসবে)।
  // মাস ধরা হয় দেখা তারিখের (dt) — ফলে পুরনো তারিখে Resigned সদস্য বাদ পড়ে না।
  const activeUsers = DB.users.filter(u=>isActiveInMonth(u, messMonthKey(new Date(dt+'T00:00:00'))));
  activeUsers.forEach(u=>{
    const meal=DB.meals[u.u+'_'+dt]||{};
    const bm=meal.b||{t:'off',q:1}, lm=meal.l||{t:'off',q:1}, dm=meal.d||{t:'off',q:1};
    if(bm.t!=='off'){ totBQ+=(bm.q||1); totBM+=mTV('b',bm,dt,u.type); }
    if(lm.t!=='off'){ totLQ+=(lm.q||1); totLM+=mTV('l',lm,dt,u.type); }
    if(dm.t!=='off'){ totDQ+=(dm.q||1); totDM+=mTV('d',dm,dt,u.type); }
  });
  const grandTotal=(totBM+totLM+totDM).toFixed(2);

  // ── Sort by job ID ──
  const sorted = [...activeUsers].sort((a,b)=>{
    const aj=parseInt(a.job)||0, bj=parseInt(b.job)||0;
    if(aj&&bj) return aj-bj;
    return String(a.job||'').localeCompare(String(b.job||''));
  });

  function _mCells(u){
    if(!u) return '<td></td><td></td><td></td><td></td><td></td><td></td>';
    const meal=DB.meals[u.u+'_'+dt]||{};
    const bm=meal.b||{t:'off',q:1}, lm=meal.l||{t:'off',q:1}, dm=meal.d||{t:'off',q:1};
    const bv=mTV('b',bm,dt,u.type), lv=mTV('l',lm,dt,u.type), dv=mTV('d',dm,dt,u.type);
    const tot=(bv+lv+dv);
    const isOff=(bm.t==='off'&&lm.t==='off'&&dm.t==='off');
    const mc=(m)=>{
      if(m.t==='off') return `<td style="text-align:center;color:#ccc;padding:1px 2px;font-size:9px;">—</td>`;
      const q=m.q&&m.q>1?'×'+m.q:'';
      const c=m.t==='P'?'#16a34a':'#2563eb';
      return `<td style="text-align:center;font-weight:700;color:${c};padding:1px 2px;font-size:9px;">${m.t+q}</td>`;
    };
    return `
      <td style="padding:1px 3px;font-size:9px;color:#555;white-space:nowrap;overflow:hidden;">${String(u.job||u.u).substring(0,8)}</td>
      <td style="padding:1px 3px;font-size:9px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:145px;">${(u.name||'').substring(0,40)}</td>
      <td style="text-align:right;padding:1px 4px;font-size:9px;font-weight:700;color:${isOff?'#ccc':'#1a2e22'};">${isOff?'—':tot.toFixed(2)}</td>
      ${mc(bm)}${mc(lm)}${mc(dm)}`;
  }

  const _half=Math.ceil(sorted.length/2);
  const rowHtmlArr=[];
  for(let i=0;i<_half;i++){
    const uL=sorted[i], uR=sorted[i+_half];
    const bg=i%2===0?'#f5f9f5':'#ffffff';
    rowHtmlArr.push(`<tr style="background:${bg};border-top:1px solid #e8f0eb;">
      ${_mCells(uL)}
      <td style="width:6px;background:#c4d9c4;padding:0;"></td>
      ${_mCells(uR)}
    </tr>`);
  }

  const WRAP_W=720;
  const _thead=`<thead>
    <tr style="background:#1a6b3c;color:#fff;font-size:9px;">
      <th style="padding:3px 3px;text-align:left;width:48px;">ID</th>
      <th style="padding:3px 3px;text-align:left;width:130px;">নাম</th>
      <th style="padding:3px 4px;text-align:right;width:40px;">Total</th>
      <th style="padding:3px 2px;text-align:center;width:38px;">সকাল</th>
      <th style="padding:3px 2px;text-align:center;width:38px;">দুপুর</th>
      <th style="padding:3px 2px;text-align:center;width:38px;">রাত</th>
      <th style="width:6px;background:#0f4526;padding:0;"></th>
      <th style="padding:3px 3px;text-align:left;width:48px;">ID</th>
      <th style="padding:3px 3px;text-align:left;width:130px;">নাম</th>
      <th style="padding:3px 4px;text-align:right;width:40px;">Total</th>
      <th style="padding:3px 2px;text-align:center;width:38px;">সকাল</th>
      <th style="padding:3px 2px;text-align:center;width:38px;">দুপুর</th>
      <th style="padding:3px 2px;text-align:center;width:38px;">রাত</th>
    </tr>
  </thead>`;
  const _tfoot=`<tfoot>
    <tr style="background:#0f4526;color:#fff;font-weight:700;font-size:9px;">
      <td colspan="2" style="padding:3px 4px;">Grand Total</td>
      <td style="padding:3px 4px;text-align:right;color:#fcd34d;">${grandTotal}</td>
      <td style="padding:3px 2px;text-align:center;">${totBQ}(${totBM.toFixed(2)})</td>
      <td style="padding:3px 2px;text-align:center;">${totLQ}(${totLM.toFixed(2)})</td>
      <td style="padding:3px 2px;text-align:center;">${totDQ}(${totDM.toFixed(2)})</td>
      <td style="background:#0a3520;padding:0;"></td>
      <td colspan="6" style="padding:3px 4px;text-align:center;font-size:8px;color:rgba(255,255,255,.7);">P=Plant · Q=Quarter · off=— · Generated: ${dd}.${mm}.20${yy}</td>
    </tr>
  </tfoot>`;
  const _header=`
    <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #1a6b3c;padding-bottom:5px;margin-bottom:7px;">
      <div style="font-size:13px;font-weight:700;color:#1a6b3c;">Daily Meal Sheet</div>
      <div><span style="font-size:12px;font-weight:700;">${dd}-${mm}-20${yy}</span><span style="font-size:9px;color:#666;margin-left:5px;">${dayName}</span></div>
    </div>
    <div style="display:flex;gap:6px;margin-bottom:7px;">
      <div style="flex:1;background:#fff8f0;border:1px solid #f0a05a;border-radius:4px;padding:3px 5px;text-align:center;">
        <div style="font-size:8px;color:#888;">Morning</div>
        <div style="font-size:12px;font-weight:700;color:#ea580c;">${totBQ}<span style="font-size:8px;font-weight:400;"> (${totBM.toFixed(2)})</span></div>
      </div>
      <div style="flex:1;background:#f0fff4;border:1px solid #5abf7a;border-radius:4px;padding:3px 5px;text-align:center;">
        <div style="font-size:8px;color:#888;">Lunch</div>
        <div style="font-size:12px;font-weight:700;color:#16a34a;">${totLQ}<span style="font-size:8px;font-weight:400;"> (${totLM.toFixed(2)})</span></div>
      </div>
      <div style="flex:1;background:#f0f4ff;border:1px solid #5a7abf;border-radius:4px;padding:3px 5px;text-align:center;">
        <div style="font-size:8px;color:#888;">Night</div>
        <div style="font-size:12px;font-weight:700;color:#2563eb;">${totDQ}<span style="font-size:8px;font-weight:400;"> (${totDM.toFixed(2)})</span></div>
      </div>
      <div style="flex:1;background:#1a6b3c;border-radius:4px;padding:3px 5px;text-align:center;">
        <div style="font-size:8px;color:rgba(255,255,255,.75);">Total</div>
        <div style="font-size:12px;font-weight:700;color:#fff;">${grandTotal}</div>
      </div>
    </div>`;

  // ✅ পুরো টেবিল (সব row + tfoot) একবারেই — pagination নেই
  const fullHtml=`<div style="font-family:Arial,sans-serif;background:#fff;padding:8px 12px;width:${WRAP_W}px;color:#1a2e22;">
    ${_header}
    <table style="width:100%;border-collapse:collapse;">
      ${_thead}<tbody>${rowHtmlArr.join('')}</tbody>${_tfoot}
    </table>
  </div>`;

  const wrap=document.createElement('div');
  wrap.style.cssText='position:absolute;left:-9999px;top:0;z-index:-1;';
  wrap.innerHTML=fullHtml;
  document.body.appendChild(wrap);
  void wrap.offsetHeight; // layout flush নিশ্চিত করো

  // ✅ Adaptive resolution: সদস্য সংখ্যা কম হলে (ছোট শিট) অনেক বেশি scale
  // পাবে (৬-৮K পর্যন্ত), সদস্য সংখ্যা বেশি হলে (লম্বা শিট) নিজে থেকেই
  // scale কমিয়ে নেবে — যাতে বড় মেসেও ছবি বানাতে গিয়ে ফোনের ব্রাউজার
  // মেমরির অভাবে হ্যাং/ক্র্যাশ না করে। MAX_CANVAS_PX-এর বেশি কোনো
  // dimension-এ যাওয়া হয় না — এটাই আসল নিরাপত্তার সীমা।
  const naturalH=wrap.firstChild.offsetHeight;
  const MAX_CANVAS_PX=6000;
  const IDEAL_SCALE=8;
  let scale=Math.min(IDEAL_SCALE, MAX_CANVAS_PX/WRAP_W, MAX_CANVAS_PX/naturalH);
  scale=Math.max(scale,3); // আগের version-এর scale:3-এর চেয়ে কখনো কম না

  toast('⏳ ছবি তৈরি হচ্ছে...');
  html2canvas(wrap.firstChild,{scale:scale,useCORS:true,backgroundColor:'#fff'}).then(canvas=>{
    document.body.removeChild(wrap);
    const link=document.createElement('a');
    link.href=canvas.toDataURL('image/png');
    link.download=`${dd}.${mm}.${yy}_mealsheet.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast(`✅ ছবি ডাউনলোড হয়েছে! (${canvas.width}×${canvas.height})`);
  }).catch(e=>{
    if(wrap.parentNode) document.body.removeChild(wrap);
    toast('❌ ছবি তৈরিতে সমস্যা! (মেমরি কম থাকতে পারে)');
    console.error('downloadDayImage error:', e);
  });

  } catch(err){ toast('❌ Error: '+err.message); console.error('downloadDayImage error:',err); }
}

// ═══════════════════════════════════════════════
// PDF — English, proper grid table layout
// ═══════════════════════════════════════════════
// Helper: convert Bengali/Unicode text to ASCII-safe for jsPDF
function toASCII(str){
  if(!str) return '-';
  // Replace common Bengali characters with nothing, keep ASCII
  const ascii=str.replace(/[^\x00-\x7F]/g,'');
  return ascii.trim()||('['+str.substring(0,6)+']');
}


// ═══════════════════════════════════════════════
// MONTHLY REPORT / BILL PDF — moved to js/report.js
// Extracted: 2026-07-18 | Original lines: 891–1180
// Functions: makePDF(), _doMakePDF(), closePrintOverlay()
// (দৈনিক PDF — downloadDayPDF()/toASCII() — এখানেই থেকে গেছে, আলাদা ফিচার)
// ═══════════════════════════════════════════════


// ═══════════════════════════════════════════════
// মাসিক হিসাব বিবরণী SCREEN (Home "মিল রেট" click)
// ═══════════════════════════════════════════════
function showAllMembersBill(){
  const mmKey=messMonthKey();
  const {bazar,others,othersAll,cookBillsTotal,cookBillsAll,total,totalMeals,cookMeals,netMeals,pm,cookFoodCost,feastEntries,feastTotal}=calcMealRate(mmKey);
  const content=document.getElementById('mybill-content');

  // ── office meal summary ──
  const ofUsers=getOfficeMealUsers();
  const ofMls=ofUsers.reduce((s,u)=>s+messMonthMeals(u.u,mmKey),0);
  const ofRateMain=getOfficeMealRate(mmKey);
  const ofBill=ofMls*ofRateMain;

  // ── মেস ফান্ড ──
  let totalDeposited=0;
  DB.users.filter(u=>u.type!=='cook' && isActiveInMonth(u,mmKey)).forEach(u=>{ // ✅ মাস অনুযায়ী (Resigned সদস্য শেষ মাস পর্যন্ত ধরা হবে)
    const _fDep=(DB.transactions||[]).filter(tx=>tx.uname===u.u&&tx.type==='deposit'&&dateInMessMonth(tx.date,mmKey)).reduce((s,tx)=>s+(tx.amount||0),0);
    const _fWith=(DB.transactions||[]).filter(tx=>tx.uname===u.u&&tx.type==='withdraw'&&dateInMessMonth(tx.date,mmKey)).reduce((s,tx)=>s+(tx.amount||0),0);
    totalDeposited+=getPreBal(u.u,mmKey)+(_fDep-_fWith);
  });
  // ✅ FIX: ফিস্ট মিলও real টাকা যা মেস ফান্ড থেকে খরচ হয়েছে — PDF-এর _messFund-এর
  // সাথে সামঞ্জস্যপূর্ণ রাখতে এখানেও বাদ দিতে হবে।
  const messBalance=totalDeposited-bazar-others-(feastTotal||0);

  // ── Summary Hero Card (সবাই দেখবে) ──
  let html=`
  <div class="summary-hero-card" style="border-radius:14px;padding:16px;margin-bottom:14px;">
    <div style="font-size:11px;opacity:.75;letter-spacing:.5px;margin-bottom:8px">${messMonthLabel()}</div>
    <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:12px">
      <div>
        <div style="font-size:32px;font-weight:800;line-height:1;letter-spacing:-0.5px">৳ ${pm.toFixed(2)}</div>
        <div style="font-size:11px;opacity:.75;margin-top:4px">প্রতি মিল রেট</div>
      </div>
      <div style="text-align:right">
        <div style="font-size:18px;font-weight:700">৳ ${(total+(feastTotal||0)).toLocaleString()}</div>
        <div style="font-size:11px;opacity:.75;margin-top:2px">মোট খরচ</div>
      </div>
    </div>
    <div class="amb-grid amb-grid4">
      <div class="amb-cell"><div class="amb-lbl">বাজার</div><div class="amb-val amb-green">৳${bazar.toLocaleString()}</div></div>
      <div class="amb-cell amb-sep"><div class="amb-lbl">অন্যান্য</div><div class="amb-val amb-green">৳${others.toLocaleString()}</div></div>
      <div class="amb-cell amb-sep"><div class="amb-lbl">বাবুর্চি বিল</div><div class="amb-val amb-orange">৳${(cookFoodCost||0).toFixed(0)}</div></div>
      <div class="amb-cell amb-sep"><div class="amb-lbl">F.M বিল</div><div class="amb-val" style="color:#f472b6">৳${(feastTotal||0).toLocaleString()}</div></div>
    </div>
    <div class="amb-grid amb-grid2">
      <div class="amb-cell"><div class="amb-lbl">নেট মিল (সবার)</div><div class="amb-val">${parseFloat(netMeals.toFixed(2))}</div></div>
      <div class="amb-cell amb-sep"><div class="amb-lbl">বাবুর্চির মিল</div><div class="amb-val amb-orange">${parseFloat(cookMeals.toFixed(2))}</div></div>
      <div class="amb-cell amb-sep">
        <div class="amb-lbl">অফিস মিল<br><span style="font-size:9px;opacity:.7">Office</span></div>
        <div class="amb-val amb-blue">${parseFloat(ofMls.toFixed(1))}মিল</div>
        <div class="amb-val amb-blue" style="font-size:12px">৳${ofBill.toFixed(0)}</div>
      </div>
    </div>
    <div class="amb-fund">
      <div style="font-size:12px;opacity:.85">🟢 মেস ফান্ড (ম্যানেজারের কাছে জমা)</div>
      <div style="font-size:20px;font-weight:800;color:${messBalance>=0?'#4ade80':'#f87171'};letter-spacing:-0.3px">${messBalance>=0?'+':'\u2212'}৳${Math.abs(Math.round(messBalance*100)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}</div>
    </div>
  </div>`;

  // ── নিজের হিসাব (current user only) ──
  if(!CU){ html+='<p class="muted tc" style="padding:16px">লগইন করুন</p>'; content.innerHTML=safeHTML(html); showSc('mybill'); return; }
  const cu=DB.users.find(u=>u.u===CU.u);
  if(!cu){ content.innerHTML=safeHTML(html); showSc('mybill'); return; }

  const isOff=isOfficeMealUser(cu);
  const ofRate=getOfficeMealRate(mmKey);
  const appliedRate=isOff?(ofRate||pm):pm;

  const myMeals=messMonthMeals(cu.u,mmKey);
  const myShortfall=getShortfallMeals(cu.u,mmKey);
  const myNetMeals=myMeals+myShortfall;
  // ✅ FIX: বাবুর্চির নিজের bill নেই — bill.js এর loadBill()-এর সাথে একই রুল।
  // cookFoodShare আগে থেকেই calcMemberOtherShares()-এ cook-দের জন্য ০ হয়;
  // শুধু mealBill এখানে ০ করা হলো না বলেই বাবুর্চির Home স্ক্রিনে ভুল বিল দেখাচ্ছিল।
  const mealBill=cu.type==='cook'?0:myNetMeals*appliedRate;
  const {othersShare,cookBillShare,cookFoodShare}=isOff
    ?{othersShare:0,cookBillShare:0,cookFoodShare:0}
    :calcMemberOtherShares(cu,mmKey,othersAll,cookBillsAll,cookFoodCost,myNetMeals);
  // ফিস্ট মিল: office সদস্যও ঢোকে (others/cookFood-এর মতো isOff skip নেই)
  const feastShare=getMemberFeastShare(cu, feastEntries);
  const totalBill=mealBill+othersShare+cookFoodShare+feastShare;

  const prevBal=getPreBal(cu.u, mmKey);
  const monthDep=(DB.transactions||[])
    .filter(tx=>tx.uname===cu.u&&tx.type==='deposit'&&dateInMessMonth(tx.date,mmKey))
    .reduce((s,tx)=>s+(tx.amount||0),0);
  const monthWith=(DB.transactions||[])
    .filter(tx=>tx.uname===cu.u&&tx.type==='withdraw'&&dateInMessMonth(tx.date,mmKey))
    .reduce((s,tx)=>s+(tx.amount||0),0);
  const depositBal=monthDep-monthWith;
  const totalBal=prevBal+depositBal;   // ✅ cycle-correct: prevBal + এই মাসের নেট জমা
  const netBal=totalBal-totalBill;

  const fmtTk=v=>{const r=Math.round(v*100)/100;return Number.isInteger(r)?r.toLocaleString('en-US'):r.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});};
  const colP='var(--success)',colN='var(--danger)',colPBg='var(--success-light)',colNBg='var(--danger-light)';

  html+=`
  <!-- ── নিজের হিসাব header ── -->
  <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px;flex-wrap:wrap">
    <div style="font-size:14px;font-weight:700;color:var(--primary)">👤 আমার হিসাব</div>
    <div style="font-size:10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;padding:2px 8px;color:var(--text-light)">ID: ${esc(String(cu.job||cu.u))}</div>
    <div style="font-size:10px;background:var(--bg);border:1px solid var(--border);border-radius:6px;padding:2px 8px;color:var(--text-light)">${isOff?'🏢 অফিস':cu.type==='inside'?'🏠 ইন':'🚪 আউট'}</div>
    <div style="font-size:11px;font-weight:600;color:var(--text);margin-left:auto">${esc(cu.name)}</div>
  </div>

  <!-- ── Balance Grid ── -->
  <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:10px">
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:10px 6px;text-align:center">
      <div style="font-size:9px;color:var(--text-light);margin-bottom:4px">পূর্ববর্তী ব্যালেন্স</div>
      <div style="font-size:14px;font-weight:800;color:${prevBal>=0?colP:colN}">${prevBal>=0?'+':'−'}৳${Math.abs(prevBal).toFixed(0)}</div>
    </div>
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:10px 6px;text-align:center">
      <div style="font-size:9px;color:var(--text-light);margin-bottom:4px">জমা</div>
      <div style="font-size:14px;font-weight:800;color:var(--info)">${depositBal>=0?'+':'−'}৳${Math.abs(depositBal).toFixed(0)}</div>
    </div>
    <div style="background:var(--bg);border:1px solid var(--border);border-radius:10px;padding:10px 6px;text-align:center">
      <div style="font-size:9px;color:var(--text-light);margin-bottom:4px">মোট ব্যালেন্স</div>
      <div style="font-size:14px;font-weight:800;color:${totalBal>=0?colP:colN}">${totalBal>=0?'+':'−'}৳${Math.abs(totalBal).toFixed(0)}</div>
    </div>
  </div>

  <!-- ── Bill Breakdown ── -->
  <div style="background:var(--card);border:1px solid var(--border);border-radius:12px;padding:12px 14px;margin-bottom:10px">
    <div style="font-size:10px;font-weight:700;color:var(--text-light);letter-spacing:.6px;margin-bottom:10px;text-transform:uppercase">বিল বিবরণী</div>
    <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0">
      <div style="font-size:12px;color:var(--text-light)">
        মিল বিল - ${myShortfall>0?'('+myMeals.toFixed(2)+'+'+myShortfall.toFixed(2)+'SF)':myMeals.toFixed(2)}
        <span style="font-size:10px;color:var(--primary)"> × ৳${appliedRate.toFixed(2)}</span>
      </div>
      <div style="font-size:13px;font-weight:700">৳${fmtTk(mealBill)}</div>
    </div>
    ${!isOff&&othersShare>0?`
    <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-top:1px dashed var(--border)">
      <div style="font-size:12px;color:var(--text-light)">অন্যান্য বিল</div>
      <div style="font-size:13px;font-weight:600;color:var(--info)">৳${fmtTk(othersShare)}</div>
    </div>`:''}
    ${!isOff&&cookFoodShare>0?`
    <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-top:1px dashed var(--border)">
      <div style="font-size:12px;color:var(--text-light)">বাবুর্চি বিল</div>
      <div style="font-size:13px;font-weight:600;color:var(--accent)">৳${fmtTk(cookFoodShare)}</div>
    </div>`:''}
    ${feastShare>0?`
    <div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-top:1px dashed var(--border)">
      <div style="font-size:12px;color:var(--text-light)">Feast Meal বিল</div>
      <div style="font-size:13px;font-weight:600;color:var(--primary)">৳${fmtTk(feastShare)}</div>
    </div>`:''}
    <div style="height:1px;background:var(--border);margin:8px 0"></div>
    <div style="display:flex;justify-content:space-between;align-items:center">
      <div style="font-size:13px;font-weight:700">মোট বিল</div>
      <div style="font-size:16px;font-weight:800;color:${colN}">৳${fmtTk(totalBill)}</div>
    </div>
  </div>

  <!-- ── Net Balance ── -->
  <div style="background:${netBal>=0?colPBg:colNBg};border:1.5px solid ${netBal>=0?colP:colN};border-radius:12px;padding:14px 16px;display:flex;justify-content:space-between;align-items:center">
    <div>
      <div style="font-size:11px;color:${netBal>=0?colP:colN};font-weight:600;margin-bottom:2px">${netBal>=0?'✅ জমা আছে':'❌ বাকি আছে'}</div>
      <div style="font-size:10px;color:var(--text-light)">ব্যালেন্স − মোট বিল</div>
    </div>
    <div style="font-size:22px;font-weight:900;color:${netBal>=0?colP:colN};letter-spacing:-0.5px">${netBal>=0?'+':'−'}৳${fmtTk(Math.abs(netBal))}</div>
  </div>`;

  content.innerHTML=safeHTML(html);
  showSc('mybill');
}
function closeAllMembersBill(){ goHome(); }

// ═══════════════════════════════════════════════
// MESS MANAGER SCREEN
// ═══════════════════════════════════════════════
// ⚠️ CRITICAL FIX (2026-09-11): renderManagerInfo()-এর মতো একই কারণে —
// এই স্ক্রিন সব সদস্যই দেখতে পারেন ("কে এই মাসের ম্যানেজার" জানার জন্য),
// তাই ভুল/পুরনো তথ্য দেখানো এখানে বিশেষভাবে সমস্যার। এখন সবসময়
// loadManagersForMonth() দিয়ে টাটকা পড়া হয়।
function newMessManagerScreen(){
  const mm=messMonthKey();
  document.getElementById('mm-screen-month').textContent=messMonthLabel();
  const list=document.getElementById('mm-list');
  list.innerHTML='<div class="card tc"><p class="muted">লোড হচ্ছে...</p></div>';
  showSc('messmanager');
  loadManagersForMonth(mm).then(mgrs=>{
    if(!mgrs.length){ list.innerHTML='<div class="card tc"><p class="muted">এই মাসে কোনো ম্যানেজার নির্ধারিত নেই।</p></div>'; return; }
    list.innerHTML = safeHTML(mgrs.map((uname)=>{
      const u=DB.users.find(x=>x.u===uname);
      if(!u) return '';
      return`<div class="mgr-card">
        <div style="display:flex;align-items:center;gap:14px">
          <div class="mgr-av">${esc(u.name[0])}</div>
          <div style="flex:1">
            <div style="font-size:15px;font-weight:700">${esc(u.name)}</div>
            <div style="font-size:12px;color:var(--text-light);margin-top:2px">📱 ${esc(u.mob||'নম্বর নেই')}</div>
            <div style="font-size:12px;color:var(--text-light)">🏠 রুম ${esc(u.room||'-')} &nbsp;·&nbsp; 🪪 ${esc(u.job||'-')}</div>
          </div>
          <span style="font-size:22px">👑</span>
        </div>
      </div>`;
    }).join(''));
  });
}

// ═══════════════════════════════════════════════
// EDIT CONTROLLER (Admin Panel)
// ═══════════════════════════════════════════════
function editController(uname){
  const u=DB.users.find(x=>x.u===uname); if(!u) return;
  // Pre-fill edit-mem form and open it
  tog('card-edit-mem');
  memPickSelect('edit', uname);
  // Scroll to the card
  document.getElementById('card-edit-mem').scrollIntoView({behavior:'smooth'});
  toast('✏️ '+u.name+' এর তথ্য এডিট করুন');
}

// ═══════════════════════════════════════════════
// SITE NOTE
// ═══════════════════════════════════════════════
function saveSiteNote(){
  if(!isOnline()){ noNetPopup(); return; }
  const val=sanitizeInput(document.getElementById('site-note-input').value).slice(0,80);
  DB.siteNote=val;
  // ✅ FIX: siteNote = global data only — saveGlobal() যথেষ্ট
  saveGlobal();
  document.getElementById('home-mgr').textContent=val||'Midland East Power Limited';
  toast('✅ ঠিকানা/নোট সেভ হয়েছে!'); closeAdmPopup();
}
function initSiteNoteCard(){
  const el=document.getElementById('site-note-input');
  if(el) el.value=DB.siteNote||'';
}

// ═══════════════════════════════════════════════
// MEMBER APPROVAL PANEL (Controller only)
// ═══════════════════════════════════════════════
function initApprovalPanel(){
  if(!isController()){ toast('❌ শুধুমাত্র Controller এক্সেস করতে পারবেন!'); return; }
  const list=document.getElementById('approval-list');
  if(!list) return;
  list.innerHTML='<div style="text-align:center;padding:16px;opacity:.6">⏳ লোড হচ্ছে...</div>';
  firebase.database().ref('pendingApprovals').once('value').then(snap=>{
    const data=snap.val();
    const pending=data ? Object.entries(data).filter(([,v])=>v&&v.status==='pending') : [];
    _updateApprovalBadge(pending.length);
    if(!pending.length){
      list.innerHTML='<div style="text-align:center;padding:16px;opacity:.6">✅ কোনো অপেক্ষমাণ আবেদন নেই।</div>';
      return;
    }
    list.innerHTML=pending.map(([uid,p])=>`
      <div class="approval-item" id="apv-${esc(uid)}">
        <div class="apv-info">
          <div class="apv-name">${esc(p.name)}</div>
          <div class="apv-meta">📱 ${esc(p.mobile||'-')} &nbsp;|&nbsp; 🪪 ID: ${esc(p.jobId||'-')}</div>
          <div class="apv-meta">🏠 ${esc(p.room||'-')} &nbsp;|&nbsp; 📅 ${esc(p.requestedAt||'-')}</div>
        </div>
        <div class="apv-btns">
          <button class="btn btn-success btn-sm" onclick="doApproveUser('${esc(uid)}')">✅ Approve</button>
          <button class="btn btn-danger btn-sm" onclick="doRejectUser('${esc(uid)}')">❌ Reject</button>
        </div>
      </div>`).join('');
  }).catch(()=>{ if(list) list.innerHTML='<div style="color:var(--danger);padding:12px">❌ লোড ব্যর্থ। ইন্টারনেট চেক করুন।</div>'; });
}
function _updateApprovalBadge(cnt){
  const b=document.getElementById('approval-badge');
  if(!b) return;
  b.textContent=cnt||''; b.style.display=cnt?'inline-flex':'none';
}
function doApproveUser(uid){
  if(!isController()){ toast('❌ শুধুমাত্র Controller পারবেন!'); return; }
  showModal('সদস্য অনুমোদন','এই সদস্যকে মেসে যোগ দেওয়ার অনুমতি দেবেন?',()=>{
    firebase.database().ref('pendingApprovals/'+uid).once('value').then(snap=>{
      const p=snap.val();
      if(!p){
        toast('❌ আবেদন পাওয়া যায়নি!');
        // ✅ FIX: return → throw
        // Bug: return undefined করলে পরের .then() চলে যেত →
        // "✅ সদস্য অনুমোদিত হয়েছে!" toast দেখাত যদিও কিছুই হয়নি।
        throw Object.assign(new Error('not_found'), { _handled: true });
      }
      const _uArr = Array.isArray(DB.users) ? DB.users : Object.values(DB.users||{}).filter(Boolean);
      if(_uArr.find(x=>x.u===p.u||x.u===('u_'+(p.mobile||'')))){
        toast('❌ এই মোবাইল নম্বরে ইতিমধ্যে সদস্য আছে!');
        firebase.database().ref('pendingApprovals/'+uid).remove();
        initApprovalPanel();
        // ✅ FIX: return → throw
        throw Object.assign(new Error('duplicate'), { _handled: true });
      }
      return approvePendingUser(uid, p);
    }).then(()=>{
      toast('✅ সদস্য অনুমোদিত হয়েছে!');
      const el=document.getElementById('apv-'+uid); if(el) el.remove();
      const rem=document.querySelectorAll('[id^="apv-"]').length;
      _updateApprovalBadge(rem);
      if(!rem){ const l=document.getElementById('approval-list'); if(l) l.innerHTML='<div style="text-align:center;padding:16px;opacity:.6">✅ কোনো অপেক্ষমাণ আবেদন নেই।</div>'; }
      initAdmin(); // dropdown list আপডেট
    }).catch(e=>{
      // _handled=true মানে already user-friendly toast দেওয়া হয়েছে
      if(!e?._handled){ console.error(e); toast('❌ অনুমোদনে সমস্যা!'); }
    });
  });
}
function doRejectUser(uid){
  if(!isController()){ toast('❌ শুধুমাত্র Controller পারবেন!'); return; }
  showModal('আবেদন প্রত্যাখ্যান','এই সদস্যের আবেদন প্রত্যাখ্যান করবেন?',()=>{
    rejectPendingUser(uid).then(()=>{
      toast('✅ আবেদন প্রত্যাখ্যান করা হয়েছে।');
      const el=document.getElementById('apv-'+uid); if(el) el.remove();
      const rem=document.querySelectorAll('[id^="apv-"]').length;
      _updateApprovalBadge(rem);
      if(!rem){ const l=document.getElementById('approval-list'); if(l) l.innerHTML='<div style="text-align:center;padding:16px;opacity:.6">✅ কোনো অপেক্ষমাণ আবেদন নেই।</div>'; }
    }).catch(()=>toast('❌ প্রত্যাখ্যানে সমস্যা!'));
  });
}

// ═══════════════════════════════════════════════
// NOTICE BOARD — moved to js/notice.js
// Extracted: 2026-05-20 | Original lines: 1152–1201
// Functions: initNotice(), updatePopupToggleBtn(),
//            toggleNoticePopup(), saveNotice(), clearNotice()
// ═══════════════════════════════════════════════

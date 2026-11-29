// ═══════════════════════════════════════════════
// js/shared/core.js
// Minimal shared layer — breaks circular deps
// NO import/export. NO bundler. Global scope only.
//
// Load order: AFTER config.js + utils.js
//             BEFORE db.js and all modules
//
// Sources (index_stable.html exact lines):
//   homeViewDate    → line 3312  (let → var)
//   fmtDate         → line 3628
//   isActiveInMonth → line 3908
//   isOfficeMealUser   → line 6131
//   getOfficeMealUsers → line 6139
//   getOfficeMealRate  → line 6143
//   invalidate stubs   → real impls at 3795/3847/3930/4230
//                        overridden by meal.js + deposit.js
// ═══════════════════════════════════════════════


// ── GROUP 1: Shared State ────────────────────────
// var (not let) — must be window-scoped so ui.js (goHome)
// and home.js can share the same binding across script files.
// let would create two separate script-scoped variables.
var homeViewDate = null; // null = always show today


// ── GROUP 2: Format Utility ──────────────────────
// Defined in original: meal.js section (line 3628)
// Needed by: home.js, whoeats (home.js), pdf.js, office-meal.js
// Zero external dependencies — pure string transform.
function fmtDate(isoStr){
  // Converts "YYYY-MM-DD" → "DD-MM-YYYY" e.g. "16-04-2026"
  if(!isoStr) return '';
  const parts=isoStr.split('-');
  if(parts.length!==3) return isoStr;
  return parts[2]+'-'+parts[1]+'-'+parts[0];
}


// ── GROUP 3: Member Activity Check ──────────────
// Defined in original: meal.js section (line 3908)
// Needed by: meal.js (_getMemberCounts, getCookMeals),
//            admin.js (handover), pdf.js, home.js (activeUsers)
// External dep: messMonthKey() — lives in utils.js (loads before core.js ✓)
function isActiveInMonth(u, mmKey){
  // ✅ NEW (2026-11-23): মেস ছেড়েছেন (Resigned) — activeTo মাসের পরের মাসগুলোতে আর active নয়।
  // কিন্তু activeTo পর্যন্ত সব মাসে (পুরনো হিসাব, মিল রেট, রিপোর্ট, হিস্ট্রি) আগের মতোই গণ্য হয় —
  // তাই সদস্যকে তালিকা থেকে সরালেও পুরনো মাসের হিসাব বদলায় না।
  if(u.activeTo && mmKey > u.activeTo) return false;
  if(u.activeFrom) return u.activeFrom <= mmKey;
  // activeFrom নেই → joined date থেকে সঠিক মেস মাস বের করো (11-10 cycle)
  if(u.joined) return messMonthKey(new Date(u.joined)) <= mmKey;
  // কোনো তথ্যই নেই → founding member safety fallback
  return true;
}


// ✅ NEW (2026-11-23): মেস ছেড়েছেন (Resigned) — সদস্য বাদ দিন
// সদস্যকে আর DB.users থেকে মুছে ফেলা হয় না — রেকর্ড থেকে যায় (left:true, activeTo:'YYYY-MM'),
// যাতে পুরনো মাসের হিসাব অক্ষত থাকে। চলতি কাজের তালিকায় (সদস্য তালিকা, জমা-উত্তোলন, মিল এডিট,
// হোম ইত্যাদি) !u.left দিয়ে বাদ দেওয়া হয়।
function isFormerMember(u){ return !!(u && u.left); }
// ✅ NEW (2026-11-28): ওই মেস-মাসের আগেই মেস ছেড়ে গেছেন কিনা। দিনের তালিকা/মোটে (ড্যাশবোর্ড, কে কে খাবে)
// Resigned সদস্য তার শেষ মাস পর্যন্ত গণ্য হয়, তাই পুরনো তারিখ দেখলে তার মিল বাদ পড়ে না।
function hasLeftBefore(u, mmKey){ return !!(u && u.left && (!u.activeTo || u.activeTo < mmKey)); }
// 'YYYY-MM' মেস-মাস কী → "নভেম্বর ২০২৬" ধরনের বাংলা লেবেল
function bnCycleLabel(mmKey){
  const mn=['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'];
  const p=String(mmKey||'').split('-').map(Number);
  if(p.length!==2||!p[0]||!p[1]) return String(mmKey||'');
  return mn[p[1]-1]+' '+p[0];
}
// আগের মেস-মাসের কী (YYYY-MM)
function prevCycleKeyOf(mmKey){
  let [y,m]=String(mmKey).split('-').map(Number);
  m--; if(m<1){ m=12; y--; }
  return y+'-'+String(m).padStart(2,'0');
}

// ── GROUP 4: Office Meal Identity ───────────────
// Defined in original: office-meal.js section (lines 6131–6145)
// Moved here because meal.js calls these BEFORE office-meal.js loads:
//   getNetMeals()          → isOfficeMealUser()    (line 3841)
//   calcMemberOtherShares()→ isOfficeMealUser()    (line 3934)
//   calcMealRate()         → getOfficeMealRate()   (inside meal.js ~3870)
//   calcMealRate()         → getOfficeMealUsers()  (line 4455)
// All three have zero deps beyond DB (config.js, loads first ✓).
function isOfficeMealUser(u){
  // ✅ FIX: শুধু _office flag চেক করো — name/username substring match
  // বাদ দেওয়া হলো। কারণ real member "আব্দুর রহিম (MPCL)" এর নামে
  // "MPCL" (তার কর্মস্থল) থাকায় ভুলভাবে office-meal user হিসেবে ধরা
  // হচ্ছিল — ফলে তার জুলাই মাসের real meal (07-11, 07-18, 07-30) office
  // মিল bucket-এ চলে যাচ্ছিল, আর সে নিজে অন্যান্য/বাবুর্চি খরচ থেকে বাদ
  // পড়ে যাচ্ছিল (see meal.js calcMemberOtherShares)। office-meal.js-এ
  // account তৈরির একমাত্র জায়গায় সবসময় _office:true সেট হয় (নিশ্চিত করা
  // হয়েছে) — তাই এই flag-ই যথেষ্ট এবং নির্ভরযোগ্য একমাত্র সংকেত।
  // ✅ NEW (2026-09-12): তৃতীয়-পক্ষের (থার্ড পার্টি) ব্যক্তিদের জন্য
  // সদস্য-সম্পাদনা ফর্মে সরাসরি "🏢 অফিস" টাইপ বেছে নেওয়া যায় — তখন
  // _office flag বসে না, বরং u.type==='office' হয়। MPCL/MEPL-এর পুরনো
  // _office:true পদ্ধতি অপরিবর্তিত রাখা হলো (ওই স্ক্রিন ছোঁয়া হয়নি) —
  // দুটো পদ্ধতিই এখানে সমানভাবে চেনে, যাতে সব বিলিং/রিপোর্ট লজিক (যেগুলো
  // এই ফাংশনটাই চেক করে) কোনো পরিবর্তন ছাড়াই দুই ক্ষেত্রেই ঠিকভাবে কাজ করে।
  return !!(u && (u._office || u.type==='office'));
}

function getOfficeMealUsers(){
  return DB.users.filter(u=>isOfficeMealUser(u));
}

function getOfficeMealRate(mmKey){
  return DB.officeMealRates[mmKey]||0;
}


// ── GROUP 5: Invalidation Stubs ──────────────────
// These are safe no-ops until meal.js / deposit.js load and
// redefine them with real cache-clearing implementations.
//
// Why stubs here:
//   saveDB()         (db.js)   calls all four — db.js loads before meal.js
//   _swapAndRender() (utils.js) calls invalidateMealIndex + invalidateMealRateCache
//   _checkReady()    (db.js)   calls all four inside Firebase async callback
//
// Override sequence:
//   core.js      → stub (no-op)
//   meal.js      → real invalidateMealIndex, invalidateMealRateCache,
//                  invalidateMemberCountsCache   (after cache vars declared)
//   deposit.js   → real invalidateTxBalCache     (after cache vars declared)
//
// Runtime safety: all callers are inside functions/callbacks, never
// at parse time. By user's first interaction all overrides are in place.

function invalidateMealIndex() { /* stub — overridden by meal.js */ }
function invalidateMealRateCache() { /* stub — overridden by meal.js */ }
function invalidateMemberCountsCache() { /* stub — overridden by meal.js */ }
function invalidateTxBalCache() { /* stub — overridden by deposit.js */ }

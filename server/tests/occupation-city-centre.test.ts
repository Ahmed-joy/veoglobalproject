import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildOccupationCityCentreList, filterCentreSessionsByDate, adminStoreCreditGate, ADMIN_CENTRE_STORE_SOURCE } from "../src/centre-search";
const today="2026-12-14", now=Date.parse("2026-12-14T10:00:00Z");
const row=(o:any={})=>({session:"1",testCenterName:"Bangladesh German TTC",occupationId:"2061",categoryId:159,city:"Dhaka",date:"2026-12-28",time:"09:30",language:"LOABB",availableSeats:5,source:ADMIN_CENTRE_STORE_SOURCE,updatedAt:now-10*60_000,...o});
describe("occupation+city centre date filter",()=>{
 test("all dates show, date filter, provenance age",()=>{
  const r=buildOccupationCityCentreList([row(),row({session:"2",date:"2026-12-29",testCenterName:"Arkan",time:"12:00"}),row({session:"3",date:"2026-12-28",time:"14:00"})],{occupationId:"2061",categoryId:159,city:"Dhaka"},now,today);
  expect(r.sessions.map(s=>s.sessionId)).toEqual(["1","3","2"]);
  expect(r.dates).toEqual([{date:"2026-12-28",count:2},{date:"2026-12-29",count:1}]);
  expect(filterCentreSessionsByDate(r.sessions,"2026-12-29").map(s=>s.centreName)).toEqual(["Arkan"]);
  expect(r.sessions[0]).toMatchObject({source:"admin_store",fresh:true,availableSeats:5});
 });
 test("past imported other hidden, stale collected shows fresh false",()=>{
  const r=buildOccupationCityCentreList([row({date:"2026-12-13"}),row({session:"2",updatedAt:now-25*3600_000}),row({session:"3",source:"verified_import"}),row({session:"4",city:"Khulna"}),row({session:"5",occupationId:"9999",categoryId:999})],{occupationId:"2061",categoryId:159,city:"Dhaka"},now,today);
  expect(r.sessions.map(x=>x.sessionId)).toEqual(["2"]);
  expect(r.sessions[0]).toMatchObject({fresh:false,availableSeats:null});
 });
 test("live learned row shows, gate mismatch/unknown stops",()=>{
  const r=buildOccupationCityCentreList([row({source:null})],{occupationId:"2061",categoryId:159,city:"dhaka"},now,today);
  expect(r.sessions[0]?.source).toBe("live_learned");
  expect(adminStoreCreditGate({storedCentre:"German",liveCentre:"Arkan"}).allowCredit).toBe(false);
  expect(adminStoreCreditGate({storedCentre:"German",liveCentre:null}).allowCredit).toBe(false);
  expect(adminStoreCreditGate({storedCentre:"German",liveCentre:"German"}).allowCredit).toBe(true);
 });
 test("wiring occupation city date filter reserve preview",()=>{
  const app=readFileSync(new URL("../../client/src/App.tsx",import.meta.url),"utf8");
  const act=readFileSync(new URL("../src/actions.ts",import.meta.url),"utf8");
  expect(act).toContain("occupationCityCentreSessions");
  expect(app).toContain("Show Centres (occupation + city)");
  expect(app).toContain("Centre sessions —");
  expect(app).toContain("Date filter");
  expect(app).toContain("Reserve preview"); // Exam Booking + restored Reschedule page
  expect(app).toContain("Session Load (Admin backend)");
 });
});
describe("exam booking admin-loaded + live flow",()=>{
 test("candidate occupation city date language loaded/live session reserve preview; static rows absent",()=>{
  const app=readFileSync(new URL("../../client/src/App.tsx",import.meta.url),"utf8");
  const exam=app.slice(app.indexOf("function ExamBookingView"),app.indexOf("function RescheduleBookingView"));
  expect(exam.indexOf('"Date"')).toBeLessThan(exam.indexOf('"Language"'));
  expect(exam.indexOf('"Language"')).toBeLessThan(exam.indexOf('"Session"'));
  expect(exam).toContain("Sessions — {occupation?.name}");
  expect(exam).toContain("liveExamBookingSessions(rawLiveSessions, date)");
  expect(exam).toContain("liveExamSessionSelectable(live, creditContext)");
  expect(exam).not.toContain("Centre sessions — {occupation.name} · {city} (sob date)");
  expect(exam).not.toContain("occupationCityCentreSessions");
  expect(exam).not.toContain("storedSessionId");
  expect(exam).not.toContain("mergedFiltered");
 });
});
describe("manage centers section closed, exam booking focus",()=>{
 test("no manage centers menu/page, session load admin page, takamol center kept, separate reschedule page restored",()=>{
  const app=readFileSync(new URL("../../client/src/App.tsx",import.meta.url),"utf8");
  expect(app).not.toContain("Manage Centers");
  expect(app).not.toContain("adminCenters");
  expect(app).toContain("Takamol Center");
  expect(app).toContain("Reschedule Booking");
  expect(app).toContain("function RescheduleBookingView");
  expect(app).toContain("myRescheduleBooking");
  expect(app).toContain('onGoToReschedule={() => setView("rescheduleBooking")}');
  expect(app).toContain('onGoToReschedule={() => setView("myRescheduleBooking")}');
  const exam=app.slice(app.indexOf("function ExamBookingView"),app.indexOf("function RescheduleBookingView"));
  expect(exam).not.toContain("AdminSessionLoadPanel");
  expect(app).toContain('label: "Session Load"');
  expect(app).toContain("function SessionLoadPage");
  expect(app).toContain("Centre sessions — sob date"); // Takamol Center centre search
 });
});
describe("exam booking ui: no dashboard, passport text, boxes",()=>{
 test("login candidate list, passport written click popup, centre/date/session boxes",()=>{
  const app=readFileSync(new URL("../../client/src/App.tsx",import.meta.url),"utf8");
  const boxes=readFileSync(new URL("../../client/src/bookingBoxes.tsx",import.meta.url),"utf8");
  const theme=readFileSync(new URL("../../client/src/theme.css",import.meta.url),"utf8");
  expect(app).not.toContain("Account Dashboard");
  expect(app).not.toContain("Advance your career");
  expect(app).not.toContain("CandidatePassportThumb");
  expect(app).toContain("finishLogin(r.credentialId)");
  expect(app).toContain("CandidatePassportText");
  expect(app).toContain("Passport click kore view koro");
  expect(app).toContain("veo-modal-pop");
  expect(theme).toContain("@keyframes veo-modal-pop");
  const exam=app.slice(app.indexOf("function ExamBookingView"),app.indexOf("function RescheduleBookingView"));
  expect(exam).toContain("Sessions — {occupation?.name}");
  expect(exam).toContain("dates={dates.data?.dates ?? []}");
  expect(exam).toContain("<BookingSessionBoxes sessions={displaySessions.map");
  expect(exam).not.toContain("<BookingCentreBoxes");
  expect(exam).not.toContain("Test center*");
  expect(exam.split("Sessions — {occupation?.name}").length - 1).toBe(1);
  expect(boxes).toContain("dateLabel");
 });
});
describe("booking ui extra text removed, blue selects",()=>{
 test("no diagnostics/source/explanations, account occupation city blue select boxes",()=>{
  const app=readFileSync(new URL("../../client/src/App.tsx",import.meta.url),"utf8");
  const boxes=readFileSync(new URL("../../client/src/bookingBoxes.tsx",import.meta.url),"utf8");
  for(const text of ["sessions.data?.diagnostic","Centre/time/seats source","Reserve / Book keeps","storedCentres.data?.note","centreList.note","result.note","result.scanNote","Select a test centre above","Stored centre session select kora ache","Session select hoiche","age collect","Diagnostics</summary>"]) {
   expect(app).not.toContain(text); expect(boxes).not.toContain(text);
  }
  expect(app).toContain('<BookingSelectField label="Qiwa account*" icon="account"');
  expect(app).toContain('<OccupationSearchSelect');
  expect(app).toContain('variant="booking"');
  expect(boxes).toContain('role="combobox"'); // occupation search inside its own box
  expect(app).toContain('<BookingSelectField label="City*" icon="city"');
  expect(boxes).toContain("export function BookingSelectField");
  expect(boxes).toContain("bg-[#0b2a5b]");
  expect(boxes).toContain("border-[#bfdbfe]");
  expect(boxes).toContain("focus:ring-[#0ea5e9]/25");
  expect(boxes).toContain("data-booking-centre-boxes");
  expect(boxes).toContain("data-booking-date-boxes");
  expect(boxes).toContain("data-booking-session-boxes");
 });
});

import { mergeCentreSessions, cleanBookingUiMessage } from "../../client/src/bookingList";
describe("merged stored + live sessions, diagnostics removed",()=>{
 test("22 Dec: 3 stored + 4 live (1 credit unknown) = 4 rows, count matches, no hiding",()=>{
  const stored=[
   {selectionRef:"sel_11",centreName:"Noakhali Technical Training Centre",city:"Cumilla",date:"2026-12-22",time:"04:30 AM - 12:30 PM",availableSeats:3},
   {selectionRef:"sel_12",centreName:"Cumilla Technical Training Centre",city:"Cumilla",date:"2026-12-22",time:"06:30 AM - 02:30 PM",availableSeats:6},
   {selectionRef:"sel_13",centreName:"Noakhali Technical Training Centre",city:"Cumilla",date:"2026-12-22",time:"07:00 AM - 03:00 PM",availableSeats:13},
   {selectionRef:"sel_14",centreName:"Cumilla Technical Training Centre",city:"Cumilla",date:"2026-12-23",time:"06:30 AM - 02:30 PM",availableSeats:6},
  ];
  const live=[
   {id:"a",date:"2026-12-22",time:"06:30 AM - 02:30 PM",testCenterName:"Cumilla Technical Training Centre",availableSeats:6,resolved:true},
   {id:"b",date:"2026-12-22",time:"04:30 AM - 12:30 PM",testCenterName:"Noakhali Technical Training Centre",availableSeats:3,resolved:true},
   {id:"c",date:"2026-12-22",time:"07:00 AM - 03:00 PM",testCenterName:"Noakhali Technical Training Centre",availableSeats:13,resolved:true},
   {id:"d",date:"2026-12-22",time:null,testCenterName:null,availableSeats:null,resolved:false,creditCentreUnknown:true},
  ];
  const r=mergeCentreSessions({stored,live,liveDate:"2026-12-22",city:"Cumilla"});
  expect(r.sessions.filter(x=>x.date==="2026-12-22")).toHaveLength(4);
  expect(r.dates).toEqual([{date:"2026-12-22",count:4},{date:"2026-12-23",count:1}]);
  expect(r.sessions.find(x=>x.id==="d")).toMatchObject({resolved:false,creditCentreUnknown:true,testCenterName:null});
  expect(r.sessions.filter(x=>x.resolved)).toHaveLength(4);
 });
 test("diagnostics/all-data stripped from booking messages",()=>{
  expect(cleanBookingUiMessage("Session load hoi nai. Probe diagnostics: HTTP 200, response keys [id], parsed yes.")).toBe("Session load hoi nai.");
  expect(cleanBookingUiMessage("Reserve diagnostics: draft found yes, list HTTP 200")).toBeNull();
  expect(cleanBookingUiMessage("Invalid input")).toBe("Not resolved");
  expect(cleanBookingUiMessage("Qiwa answered 12 items for 2026-12-21 in Dhaka but none named a test center.")).toBe("Not resolved");
 });
 test("wiring merged list, no centre hiding, no diagnostics render",()=>{
  const app=readFileSync(new URL("../../client/src/App.tsx",import.meta.url),"utf8");
  const exam=app.slice(app.indexOf("function ExamBookingView"),app.indexOf("function RescheduleBookingView"));
  // Separate Reschedule Booking page restored 2026-12-19; Exam
  // Booking credit flow stays too, merged centre list in Reschedule.
  expect(app).toContain("function RescheduleBookingView");
  expect(app).toContain("mergeCentreSessions({");
  expect(app).toContain("mergedCentre.dates.map");
  expect(exam).not.toContain("mergeCentreSessions({");
  expect(exam).toContain("api.paccoRescheduleCredits");
  expect(exam).toContain("api.paccoRescheduleApplyCredit");
  expect(exam).toContain("api.paccoRescheduleRevealCentres");
  for(const view of [exam]){
   expect(view).toContain("cleanBookingUiMessage(error)");
   expect(view).not.toContain("diagnostics:");
   expect(view).not.toContain("{resolveNote}");
   // Credit-centre blocker is operator-actionable, cleaned, and
   // only for credit-unknown rows — not diagnostics/all-data.
   expect(view).toContain("{creditCentreNote}");
   expect(view).not.toContain("{loadNote}");
  }
  expect(exam).toContain("const visibleBookingSessions = bookingSessions; // live rows only");
  expect(exam).not.toContain("storedSessionId !== \"\" ? null : sessions.data");
  expect(app).not.toContain("probe reservation (centre from payment detail)");
  expect(app).not.toContain("Live Search checks the shared session database");
  expect(app).not.toContain("resolved · ${r.unresolvedCount}");
  expect(exam).not.toContain("Admin loaded session select korle");
  expect(exam).not.toContain("Ei date/language e session paoa jai nai");
  expect(exam).not.toContain("Retry resolving");
  expect(exam).not.toContain("Sessions load hoi nai");
  expect(exam).not.toContain("centers.data?.note");
 });
});

describe("date select centre live resolver (collect-charai)",()=>{
 test("date select auto-resolves, no collect text in booking UI",()=>{
  const app=readFileSync(new URL("../../client/src/App.tsx",import.meta.url),"utf8");
  const actions=readFileSync(new URL("../src/actions.ts",import.meta.url),"utf8");
  expect(app).toContain("listAlreadyResolved");
  expect(app).toContain("Qiwa live centre/time/seats load hocche");
  expect(app).not.toContain("Admin Centre Store collect hole");
  expect(actions).toContain("mergeBookingDates({ availableDates, sessionDates, today })");
  expect(actions).toContain("Zip getSessionsList fallback: dated call empty");
 });
});

import { searchCityMatchesRow, verifiedRowMatchesSearch, mergeVerifiedCentresOntoSessions } from "../src/centre-search";
describe("Brahmanbaria centre under Cumilla search (22 Dec Offices)",()=>{
 const q={occupationId:"2063",categoryId:160,city:"Cumilla"};
 const base={occupationId:"2063",categoryId:160,date:"2026-12-22",language:"OFFBB",source:null,updatedAt:now-10*60_000};
 test("legacy row city=Brahmanbaria (no search_city) shows under Cumilla",()=>{
  const r=buildOccupationCityCentreList([
   {...base,session:"21",testCenterName:"Brahmanbaria Technical Training Centre",city:"Brahmanbaria",time:"06:30 AM - 02:30 PM",availableSeats:9},
   {...base,session:"22",testCenterName:"Cumilla Technical Training Centre",city:"Cumilla",time:"06:30 AM - 02:30 PM",availableSeats:6},
   {...base,session:"23",testCenterName:"Khulna Technical Training Centre",city:"Khulna",time:"06:30 AM - 02:30 PM",availableSeats:6},
  ] as any,q,now,"2026-12-15");
  expect(r.sessions.map(s=>s.sessionId)).toEqual(["21","22"]);
  expect(r.sessions[0]?.city).toBe("Brahmanbaria");
  expect(r.dates).toEqual([{date:"2026-12-22",count:2}]);
 });
 test("new row searchCity=Cumilla centreCity=Brahmanbaria shows, other search hidden",()=>{
  const r=buildOccupationCityCentreList([
   {...base,session:"31",testCenterName:"Brahmanbaria Technical Training Centre",city:"Cumilla",searchCity:"Cumilla",centreCity:"Brahmanbaria",time:"07:00 AM - 03:00 PM",availableSeats:4},
   {...base,session:"32",testCenterName:"Brahmanbaria Technical Training Centre",city:"Chattogram",searchCity:"Chattogram",centreCity:"Brahmanbaria",time:"07:00 AM - 03:00 PM",availableSeats:4},
  ] as any,q,now,"2026-12-15");
  expect(r.sessions.map(s=>s.sessionId)).toEqual(["31"]);
  expect(r.sessions[0]?.city).toBe("Brahmanbaria");
  expect(searchCityMatchesRow({city:"Brahmanbaria",searchCity:null},"Cumilla")).toBe(true);
  expect(verifiedRowMatchesSearch({categoryId:160,occupationId:"2063",city:"Cumilla",searchCity:"Cumilla"},q)).toBe(true);
 });
 test("verified merge: centre city Brahmanbaria never filters Cumilla search",()=>{
  const sessions=[{sessionId:"ph1",resolved:false,centerName:null,centerAddress:null,centerCity:null,centerId:null,examTime:null,startAt:null,availableSeats:null,source:"unresolved"}] as any[];
  const verified=[{sessionId:"41",token:"ph1",centerName:"Brahmanbaria Technical Training Centre",centerAddress:null,centerCity:"Brahmanbaria",date:"2026-12-22",time:"06:30 AM - 02:30 PM",availableSeats:9,language:"OFFBB",source:null,categoryId:160,occupationId:"2063",city:"Cumilla",searchCity:"Cumilla"}] as any[];
  const r=mergeVerifiedCentresOntoSessions(sessions,verified,"2026-12-22",q);
  expect(r.sessions[0]).toMatchObject({resolved:true,centerName:"Brahmanbaria Technical Training Centre",centerCity:"Brahmanbaria"});
 });
 test("merged list: same centre+start, seat count changed = one session, live seats",()=>{
  const stored=[{selectionRef:"sel_51",centreName:"Brahmanbaria Technical Training Centre",city:"Brahmanbaria",date:"2026-12-22",time:"06:30 AM",availableSeats:9}];
  const live=[{id:"x",date:"2026-12-22",time:"06:30 AM - 02:30 PM",testCenterName:"Brahmanbaria Technical Training Centre",testCenterCity:"Brahmanbaria",availableSeats:3,resolved:true}];
  const r=mergeCentreSessions({stored,live,liveDate:"2026-12-22",city:"Cumilla"});
  expect(r.sessions).toHaveLength(1);
  expect(r.sessions[0]).toMatchObject({availableSeats:3,testCenterCity:"Brahmanbaria"});
  expect(r.dates).toEqual([{date:"2026-12-22",count:1}]);
 });
});

import { orderProbeTargets, probeCapForRun, selectProbeTargets, centreStatusLine, classifyCentreBlocker } from "../src/centre-search";
describe("22 Dec Cumilla 2 not resolved + login list + compact dates",()=>{
 test("unresolved probe first, cap covers all unresolved",()=>{
  const rows=[{id:"r1",resolved:true},{id:"r2",resolved:true},{id:"r3",resolved:true},{id:"u1",resolved:false},{id:"u2",resolved:false},{id:"u3",resolved:false},{id:"u4",resolved:false}];
  expect(orderProbeTargets(rows).map(r=>r.id)).toEqual(["u1","u2","u3","u4","r1","r2","r3"]);
  expect(probeCapForRun({unresolvedCount:7})).toBe(7);
  expect(probeCapForRun({unresolvedCount:2})).toBe(5);
  expect(probeCapForRun({unresolvedCount:20})).toBe(20);
  expect(probeCapForRun({unresolvedCount:40})).toBe(25);
  expect(probeCapForRun({unresolvedCount:7,budgetRemaining:5})).toBe(5);
  const act=readFileSync(new URL("../src/actions.ts",import.meta.url),"utf8");
  expect(act).toContain("orderProbeTargets(rows.filter(needsProbe))");
 });
 test("login list e add, direct booking na; date boxes compact",()=>{
  const app=readFileSync(new URL("../../client/src/App.tsx",import.meta.url),"utf8");
  const boxes=readFileSync(new URL("../../client/src/bookingBoxes.tsx",import.meta.url),"utf8");
  expect(app).toContain("candidate niche list e add hoiche, Booking button theke booking koro");
  expect(app).not.toContain("open booking directly, no dashboard in between");
  expect(app).toContain("setBookingOpen(false);\n    setBookingInfoOpen(false);\n    setCandidateNotice(");
  expect(boxes).toContain("min-h-[72px]");
  expect(boxes).not.toContain("min-h-[104px]");
  expect(app).not.toContain("min-h-[104px]");
 });
});

describe("22 Dec Cumilla 5 sessions 3 resolved 2 not — force retry",()=>{
 test("resolved draft rows do not consume reveal run while unresolved exist",()=>{
  const rows=[{id:"r1",resolved:true},{id:"r2",resolved:true},{id:"r3",resolved:true},{id:"u1",resolved:false},{id:"u2",resolved:false}];
  expect(selectProbeTargets(orderProbeTargets(rows),5).map(r=>r.id)).toEqual(["u1","u2"]);
  expect(selectProbeTargets(rows.filter(r=>r.resolved),5).map(r=>r.id)).toEqual(["r1","r2","r3"]);
 });
 test("centre status text removed, state/wait only",()=>{
  const line=centreStatusLine({resolvedCount:3,totalCount:5,blocker:"checkout_lock",waitMinutes:10,ownCheckoutLock:true});
  expect(line.state).toBe("checkout_lock");
  expect(line.waitMinutes).toBe(10);
  expect(line.message).toBe("");
  expect(line.nextStep).toBe("");
  const unknown=centreStatusLine({resolvedCount:0,totalCount:2,blocker:"unknown"});
  expect(unknown).toMatchObject({state:"unknown",message:"",nextStep:""});
  expect(classifyCentreBlocker({note:"Probing skipped: this Qiwa account already holds unpaid reservation"})).toBe("probe_blocked");
 });
 test("client force retry wiring",()=>{
  const app=readFileSync(new URL("../../client/src/App.tsx",import.meta.url),"utf8");
  expect(app).toContain("forceScanAll: resolveRetry > 0");
  expect(app).not.toContain("centreStatus");
  expect(app).not.toContain("Centre ekhono ashe nai");
  expect(app).not.toContain("Kichu session er centre ekhono ashe nai");
  expect(app).toContain("Abar try koro");
  const act=readFileSync(new URL("../src/actions.ts",import.meta.url),"utf8");
  expect(act).toContain("selectProbeTargets(orderProbeTargets(rows.filter(needsProbe)), probeCap)");
 });
});

describe("find exam center: unverified centre list removed",()=>{
 test("no-login search shows collected sessions only, no public centre list below",()=>{
  const app=readFileSync(new URL("../../client/src/App.tsx",import.meta.url),"utf8");
  const finder=app.slice(app.indexOf("function NoLoginCentreSearch"),app.indexOf("function CenterFinderView"));
  expect(finder).toContain("Centre sessions — sob date");
  expect(finder).toContain("Show Centres (occupation + city)");
  expect(finder).toContain("Search Exam Centers (live)");
  expect(finder).not.toContain("publicCentres");
  expect(finder).not.toContain("session not");
  expect(finder).not.toContain("Centres in {searched.city}");
 });
});

import { detailCapForRun, sessionsPageHasMore, secondPassProbeTargets, MAX_DATED_SESSION_RESOLVE } from "../src/centre-search";
describe("4 sessions only 2 centre — resolve all dated sessions (2026-12-19)",()=>{
 test("caps cover every dated session, budget still bounds caller",()=>{
  expect(MAX_DATED_SESSION_RESOLVE).toBe(25);
  expect(probeCapForRun({unresolvedCount:4})).toBe(5);
  expect(probeCapForRun({unresolvedCount:4,budgetRemaining:25})).toBe(5);
  expect(detailCapForRun(4)).toBe(4);
  expect(detailCapForRun(9)).toBe(9);
  expect(detailCapForRun(40)).toBe(25);
  const rows=[1,2,3,4].map(i=>({id:String(i),resolved:false}));
  expect(selectProbeTargets(orderProbeTargets(rows),probeCapForRun({unresolvedCount:4})).map(r=>r.id)).toEqual(["1","2","3","4"]);
 });
 test("short capped page is not last page; pagination block decides",()=>{
  // Qiwa caps per_page: 2 returned of 4 total must page again.
  expect(sessionsPageHasMore({data:{pagination:{count:4,pages:2,current:1}},page:1,returned:2,uniqueSoFar:2})).toBe(true);
  expect(sessionsPageHasMore({data:{pagination:{count:4,pages:2,current:2}},page:2,returned:2,uniqueSoFar:4})).toBe(false);
  expect(sessionsPageHasMore({data:{pagination:{count:4}},page:1,returned:2,uniqueSoFar:2})).toBe(true);
  expect(sessionsPageHasMore({data:{},page:1,returned:2,uniqueSoFar:2})).toBe(true);
  expect(sessionsPageHasMore({data:{},page:2,returned:0,uniqueSoFar:4})).toBe(false);
 });
 test("second pass only never-attempted, never into lock/limit/block",()=>{
  const rows=[1,2,3,4].map(i=>({sessionId:String(i),resolved:i<=2,source:"unresolved"}));
  const base={rows,attemptedIds:new Set(["1","2"]),placeholderIds:new Set(["1","2","3","4"]),pendingLock:false,authOrLimitStop:false,examCodeStop:false,probeBlocked:false};
  expect(secondPassProbeTargets(base).map(r=>r.sessionId)).toEqual(["3","4"]);
  expect(secondPassProbeTargets({...base,pendingLock:true})).toEqual([]);
  expect(secondPassProbeTargets({...base,authOrLimitStop:true})).toEqual([]);
  expect(secondPassProbeTargets({...base,examCodeStop:true})).toEqual([]);
  expect(secondPassProbeTargets({...base,probeBlocked:true})).toEqual([]);
  const credit=[{sessionId:"9",resolved:false,source:"credit_centre_unknown"}];
  expect(secondPassProbeTargets({...base,rows:credit,attemptedIds:new Set<string>(),placeholderIds:new Set(["9"])})).toEqual([]);
 });
 test("resolver wiring: pagination, detail all, second pass, post-probe exact recheck",()=>{
  const act=readFileSync(new URL("../src/actions.ts",import.meta.url),"utf8");
  expect(act).toContain("sessionsPageHasMore({ data: r.data, page, returned: sessions.length, uniqueSoFar: all.length })");
  expect(act).toContain("const detailCap = detailCapForRun(detailTargets.length);");
  expect(act).toContain("secondPassProbeTargets({");
  expect(act).toContain("for (let pass = 0; pass < 2; pass++)");
  expect(act).toContain("MAX_DATED_SESSION_RESOLVE");
  expect(act).not.toContain("const PROBE_RESERVATION_MAX_PER_RUN = 5;");
  expect(act).not.toContain("if (sessions.length < 100) break;");
 });
});

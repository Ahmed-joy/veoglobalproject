import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildOccupationCityCentreList, filterCentreSessionsByDate, adminStoreCreditGate, ADMIN_CENTRE_STORE_SOURCE } from "../src/centre-search";
const today="2026-12-14", now=Date.parse("2026-12-14T10:00:00Z");
const row=(o:any={})=>({session:"1",testCenterName:"Bangladesh German TTC",occupationId:"2061",categoryId:159,city:"Dhaka",date:"2026-12-28",time:"09:30",language:"LOABB",availableSeats:5,source:ADMIN_CENTRE_STORE_SOURCE,updatedAt:now-3600_000,...o});
describe("occupation+city centre date filter",()=>{
 test("all dates show, date filter, provenance age",()=>{
  const r=buildOccupationCityCentreList([row(),row({session:"2",date:"2026-12-29",testCenterName:"Arkan",time:"12:00"}),row({session:"3",date:"2026-12-28",time:"14:00"})],{occupationId:"2061",categoryId:159,city:"Dhaka"},now,today);
  expect(r.sessions.map(s=>s.sessionId)).toEqual(["1","3","2"]);
  expect(r.dates).toEqual([{date:"2026-12-28",count:2},{date:"2026-12-29",count:1}]);
  expect(filterCentreSessionsByDate(r.sessions,"2026-12-29").map(s=>s.centreName)).toEqual(["Arkan"]);
  expect(r.sessions[0]).toMatchObject({source:"admin_store",ageHours:1,fresh:true});
 });
 test("past stale imported other city/occupation hidden, empty honest",()=>{
  const r=buildOccupationCityCentreList([row({date:"2026-12-13"}),row({session:"2",updatedAt:now-25*3600_000}),row({session:"3",source:"verified_import"}),row({session:"4",city:"Khulna"}),row({session:"5",occupationId:"9999",categoryId:999})],{occupationId:"2061",categoryId:159,city:"Dhaka"},now,today);
  expect(r.sessions).toEqual([]); expect(r.note).toContain("Not resolved");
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
  expect(app).toContain("Reserve — preview (live centre verify)");
  expect(app).toContain("Admin Centre Store (backend)");
 });
});
describe("exam booking occupation+city centre-first flow",()=>{
 test("stepper centre before date, stored select suppresses live resolve, reserve preview verify",()=>{
  const app=readFileSync(new URL("../../client/src/App.tsx",import.meta.url),"utf8");
  const exam=app.slice(app.indexOf("function ExamBookingView"),app.indexOf("function RescheduleBookingView"));
  expect(exam.indexOf('"Test Center"')).toBeLessThan(exam.indexOf('"Date"'));
  expect(exam).toContain("Centre sessions — {occupation.name} · {city} (sob date)");
  expect(exam).toContain("Date filter");
  expect(exam).toContain('storedSessionId === ""');
  expect(exam).toContain("Stored centre session select kora ache");
  expect(exam).toContain("admin centre store (live verify at Reserve)");
  expect(exam).not.toContain('"Select date first"');
 });
});
describe("manage centers section closed, exam booking focus",()=>{
 test("no manage centers menu/page, admin store minimal in exam booking, takamol center + reschedule kept",()=>{
  const app=readFileSync(new URL("../../client/src/App.tsx",import.meta.url),"utf8");
  expect(app).not.toContain("Manage Centers");
  expect(app).not.toContain("adminCenters");
  expect(app).toContain("Takamol Center");
  expect(app).toContain("Reschedule Booking");
  const exam=app.slice(app.indexOf("function ExamBookingView"),app.indexOf("function RescheduleBookingView"));
  expect(exam).toContain("showAdminCentreStore ? <AdminCentreStorePanel");
  expect(app).toContain("<ExamBookingView token={token} showAdminCentreStore");
  expect(app).toContain("Centre sessions — {occupation.name} · {city} (sob date)");
 });
});
describe("exam booking ui: no dashboard, passport text, boxes",()=>{
 test("login direct booking, passport written click popup, centre/date/session boxes",()=>{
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
  expect(exam).toContain("Centre sessions — {occupation.name} · {city} (sob date)");
  expect(exam).toContain("<BookingDateBoxes dates={(storedCentres.data?.dates");
  expect(exam).toContain("<BookingSessionBoxes sessions={storedFiltered.map");
  expect(exam).toContain("<BookingCentreBoxes");
  expect(boxes).toContain("dateLabel");
 });
});

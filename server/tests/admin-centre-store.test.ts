import { describe, expect, test } from "bun:test";
import { buildAdminCentreStorePlan, filterAdminStoredCentres, pickAdminStoreCandidate, adminStoreCreditGate, adminStoreCounters, buildRescheduleOwnSystem, ADMIN_CENTRE_STORE_SOURCE } from "../src/centre-search";
const today="2026-12-14", now=Date.parse("2026-12-14T10:00:00Z");
const row=(o:any={})=>({session:"123",testCenterName:"Bangladesh German TTC",occupationId:"2061",categoryId:159,city:"Dhaka",date:"2026-12-28",time:"09:30",language:"LOABB",availableSeats:5,source:ADMIN_CENTRE_STORE_SOURCE,updatedAt:now-3600_000,...o});
describe("admin centre store",()=>{
 test("plan popular Dhaka available only cap",()=>{
  const plan=buildAdminCentreStorePlan({today,availableDatesByOccupation:{"2061":["2026-12-15","2026-12-28","2026-12-29"],"9999":["2026-12-28"],"2063":["2026-12-28"]}});
  expect(plan.map(p=>p.date)).toEqual(["2026-12-15","2026-12-28","2026-12-29","2026-12-28"]);
  expect(plan.every(p=>p.city==="Dhaka")).toBe(true);
  const many=buildAdminCentreStorePlan({today,availableDatesByOccupation:{"2061":Array.from({length:40},(_,i)=>`2027-01-${String(i%28+1).padStart(2,"0")}`)}});
  expect(many.length).toBeLessThanOrEqual(24);
 });
 test("fresh filter exact, stale/past/other hidden",()=>{
  const rows=[row(),row({session:"124",updatedAt:now-25*3600_000}),row({session:"125",date:"2026-12-13"}),row({session:"126",city:"Khulna"}),row({session:"127",source:null})];
  expect(filterAdminStoredCentres(rows,{occupationId:"2061",categoryId:159,city:"Dhaka",date:"2026-12-28"},now,today).map(r=>r.session)).toEqual(["123"]);
  expect(adminStoreCounters(rows,now,today)).toEqual({storedTotal:4,storedFresh:2,storedStale:2});
 });
 test("candidate rotation lock credit",()=>{
  const cs=[{id:1,status:"Active",hasToken:true,credits:0,lockedUntil:now+600000},{id:2,status:"Active",hasToken:true,credits:0,lockedUntil:null},{id:3,status:"Active",hasToken:true,credits:1,lockedUntil:null}];
  expect(pickAdminStoreCandidate(cs,now,null)).toMatchObject({kind:"picked",candidate:{id:2}});
  expect(pickAdminStoreCandidate(cs.slice(0,1),now,null).kind).toBe("all_locked");
  expect(pickAdminStoreCandidate([cs[2]!],now,null).kind).toBe("credit_or_unknown");
  expect(pickAdminStoreCandidate([],now,null).kind).toBe("none");
 });
 test("credit gate match mismatch unknown",()=>{
  expect(adminStoreCreditGate({storedCentre:"German TTC",liveCentre:"german ttc"}).allowCredit).toBe(true);
  expect(adminStoreCreditGate({storedCentre:"German TTC",liveCentre:"Arkan"}).allowCredit).toBe(false);
  expect(adminStoreCreditGate({storedCentre:"German TTC",liveCentre:null}).allowCredit).toBe(false);
 });
 test("reschedule shows stored centre",()=>{
  const r=buildRescheduleOwnSystem({sessions:[{id:"123",time:"09:30"}],publicCentres:[],availableRows:[],storedRows:[{sessionId:"123",token:null,learnable:true,centerId:null,centerName:"Bangladesh German TTC",centerAddress:null,centerCity:"Dhaka",date:"2026-12-28",time:"09:30",availableSeats:5,city:"Dhaka",categoryId:159,occupationId:"2061",latitude:null,longitude:null,source:ADMIN_CENTRE_STORE_SOURCE}],date:"2026-12-28",city:"Dhaka",languageCode:"LOABB"});
  expect(r.sessions[0]?.centreName).toBe("Bangladesh German TTC");
  expect(r.sessions[0]?.centreSource).toBe("admin_store");
  expect(r.centreOptions[0]?.source).toBe("admin_store");
 });
});

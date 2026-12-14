import { describe, expect, test } from "bun:test";
import { buildCollectQueue, collectDatesAhead, collectFreshness, groupFixSearchCentres, bookingCentreGate, collectRunOutcome } from "../src/centre-search";
describe("collect queue", () => {
  test("all occupation x city x date, dedupe, cap, null category skipped", () => {
    const q = buildCollectQueue({ occupations: [{id:"2061",name:"Load",categoryId:159},{id:"x",name:"NoCat",categoryId:null}], cities:["Dhaka","Dhaka","Khulna"], dates:["2026-12-29","2026-12-28","bad"] });
    expect(q.length).toBe(4); expect(q[0]!.date).toBe("2026-12-29");
    expect(buildCollectQueue({occupations:[{id:"1",name:"A",categoryId:1}],cities:["Dhaka"],dates:collectDatesAhead("2026-12-14",60),cap:5}).length).toBe(5);
  });
  test("dates ahead", () => { expect(collectDatesAhead("2026-12-30",3)).toEqual(["2026-12-30","2026-12-31","2027-01-01"]); });
  test("freshness", () => {
    const now=Date.parse("2026-12-14T10:00:00Z");
    expect(collectFreshness(now-30*60000,now).stale).toBe(false);
    expect(collectFreshness(now-48*3600000,now).stale).toBe(true);
    expect(collectFreshness(null,now).label).toContain("collect kora nai");
  });
  test("fix search grouping", () => {
    const g=groupFixSearchCentres([
      {sessionId:"1",centreName:"German",centreAddress:"Mirpur",centreCity:"Dhaka",date:"2026-12-28",time:"2:00 PM",availableSeats:7,language:"Bengali",updatedAt:100},
      {sessionId:"2",centreName:"German",centreAddress:null,centreCity:"Dhaka",date:"2026-12-28",time:"10:00 AM",availableSeats:null,language:null,updatedAt:200},
      {sessionId:"3",centreName:"",centreAddress:null,centreCity:null,date:"2026-12-28",time:"9 AM",availableSeats:null,language:null,updatedAt:null},
    ]);
    expect(g.length).toBe(1); expect(g[0]!.sessions[0]!.time).toBe("10:00 AM"); expect(g[0]!.updatedAt).toBe(200);
  });
  test("booking gate", () => {
    expect(bookingCentreGate({collectedCentre:"German",liveCentre:"German"}).ok).toBe(true);
    expect(bookingCentreGate({collectedCentre:"German",liveCentre:"Arkan"}).ok).toBe(false);
    expect(bookingCentreGate({collectedCentre:"German",liveCentre:null}).centreShown).toBe("German");
    expect(bookingCentreGate({collectedCentre:null,liveCentre:null}).ok).toBe(false);
  });
  test("run outcome lock retry", () => {
    expect(collectRunOutcome({resolvedCount:0,note:"429 rate limit"}).retryAfterMinutes).toBe(10);
    expect(collectRunOutcome({resolvedCount:2,note:null}).status).toBe("done");
  });
});
import { sortCollectCombos, isCollectDateSkippable, collectLoopDelayMs, collectProgress, collectPriorityScore } from "../src/centre-search";
describe("auto collect loop", () => {
  const today = "2026-12-14";
  test("priority popular Dhaka future first, glazier Barishal last", () => {
    const q = sortCollectCombos([
      { occupationId: "1", occupationName: "A glazier", categoryId: 1, city: "Barishal", date: "2026-12-15" },
      { occupationId: "2061", occupationName: "Load and Unload Worker", categoryId: 159, city: "Dhaka", date: "2026-12-28" },
      { occupationId: "2021", occupationName: "Car Driver", categoryId: 52, city: "Dhaka", date: "2026-12-20" },
      { occupationId: "2061", occupationName: "Load and Unload Worker", categoryId: 159, city: "Khulna", date: "2026-12-15" },
    ], today);
    expect(q[0]!.occupationName).toBe("Load and Unload Worker");
    expect(q[0]!.city).toBe("Dhaka");
    expect(q[q.length - 1]!.occupationName).toBe("A glazier");
    expect(collectPriorityScore(q[0]!, today)).toBeGreaterThan(collectPriorityScore(q[3]!, today));
  });
  test("build queue cap keeps priority combos", () => {
    const q = buildCollectQueue({ occupations: [{id:"1",name:"A glazier",categoryId:1},{id:"2061",name:"Load and Unload Worker",categoryId:159}], cities:["Barishal","Dhaka"], dates:["2026-12-15","2026-12-28"], cap:2 });
    expect(q[0]!.city).toBe("Dhaka");
    expect(q.every(c => c.occupationName.includes("Load"))).toBe(true);
  });
  test("skip today/past, future runs", () => {
    expect(isCollectDateSkippable("2026-12-14", today)).toBe(true);
    expect(isCollectDateSkippable("2026-12-13", today)).toBe(true);
    expect(isCollectDateSkippable("2026-12-15", today)).toBe(false);
  });
  test("loop delays: no-session fast, lock/no-candidate wait", () => {
    expect(collectLoopDelayMs("no_session")).toBeLessThan(collectLoopDelayMs("collected"));
    expect(collectLoopDelayMs("lock")).toBeGreaterThan(collectLoopDelayMs("collected"));
    expect(collectLoopDelayMs("no_candidate")).toBe(60000);
    expect(collectLoopDelayMs("empty")).toBe(60000);
  });
  test("progress", () => {
    expect(collectProgress(0, 0, 2000)).toBe(0);
    expect(collectProgress(500, 500, 2000)).toBe(50);
    expect(collectProgress(10, 0, 0)).toBe(0);
  });
});
import { classifyCollectReason, collectAvailableDateDecision, collectReasonCounts } from "../src/centre-search";
describe("collect 0 centre audit fix", () => {
  test("collected wins over checkout lock note", () => {
    expect(collectRunOutcome({resolvedCount:2,sessionCount:2,note:"checkout stays pending locks this category wait 8-10 minute"})).toEqual({status:"done",retryAfterMinutes:0,reason:"collected"});
  });
  test("reason classification", () => {
    expect(classifyCollectReason({resolvedCount:0,sessionCount:0,note:null})).toBe("no_session");
    expect(classifyCollectReason({resolvedCount:0,sessionCount:2,note:"HTTP 429 rate limit"})).toBe("rate_limit");
    expect(classifyCollectReason({resolvedCount:0,sessionCount:2,note:"pending checkout locks this category"})).toBe("lock");
    expect(classifyCollectReason({resolvedCount:0,sessionCount:2,note:"holds reservation credit"})).toBe("credit");
    expect(classifyCollectReason({resolvedCount:0,sessionCount:2,note:"no exam code"})).toBe("language");
  });
  test("available dates first decision", () => {
    expect(collectAvailableDateDecision("2026-12-15",["2026-12-28","2026-12-29"]).run).toBe(false);
    expect(collectAvailableDateDecision("2026-12-28",["2026-12-28"]).run).toBe(true);
    expect(collectAvailableDateDecision("2026-12-15",[]).run).toBe(true);
  });
  test("priority real session window beats near date", () => {
    const near={occupationId:"2061",occupationName:"Load and Unload Worker",categoryId:159,city:"Dhaka",date:"2026-12-15"};
    const real={...near,date:"2026-12-28"};
    expect(collectPriorityScore(real,"2026-12-14")).toBeGreaterThan(collectPriorityScore(near,"2026-12-14"));
  });
  test("reason counts diagnostics", () => {
    const c=collectReasonCounts([
      {status:"done",lastError:"no_session: centre/session nai",collectedCount:0},
      {status:"failed",lastError:"lock: pending checkout",collectedCount:0},
      {status:"skipped",lastError:"no_available_date: available 2026-12-28",collectedCount:0},
      {status:"done",lastError:null,collectedCount:2},
      {status:"pending",lastError:null,collectedCount:0},
    ]);
    expect(c).toEqual({no_session:1,lock:1,no_available_date:1,collected:1});
  });
});

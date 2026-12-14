import { describe, expect, test } from "bun:test";
import { buildCollectQueue, collectDatesAhead, collectFreshness, groupFixSearchCentres, bookingCentreGate, collectRunOutcome } from "../src/centre-search";
describe("collect queue", () => {
  test("all occupation x city x date, dedupe, cap, null category skipped", () => {
    const q = buildCollectQueue({ occupations: [{id:"2061",name:"Load",categoryId:159},{id:"x",name:"NoCat",categoryId:null}], cities:["Dhaka","Dhaka","Khulna"], dates:["2026-12-29","2026-12-28","bad"] });
    expect(q.length).toBe(4); expect(q[0]!.date).toBe("2026-12-28");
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
    expect(collectRunOutcome({resolvedCount:0,note:"429 rate limit"}).retryAfterMinutes).toBe(15);
    expect(collectRunOutcome({resolvedCount:2,note:null}).status).toBe("done");
  });
});

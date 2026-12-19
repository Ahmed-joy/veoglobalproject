// Collected session rows (2026-12-16, user-approved test add).
//
// Source: read-only PACC Exam Centers searches
// (pacc.maxautobd.com/find-exam-center) saved in
// workspace/proactivity/session-collect-2026-12-16/
// collected-sessions.csv — 27 rows, occupation / search city /
// date / centre / time / seats exactly as shown there.
//
// Honesty rules:
// - These are COLLECTED rows, not live Qiwa sessions. The CSV
//   carried no Qiwa numeric session id, so none is invented:
//   `session` is a deterministic "pacc-collect:<hash>" key that
//   can never be sent to Qiwa as a session id.
// - Occupation id/category are filled only where VEO's static
//   mapping already proves them (Construction Worker,
//   Load and Unload Worker, Offices and Facilities Cleaning
//   Worker). Plumber / Welder / Street clean worker stay null
//   and match candidate-free search by occupation NAME.
// - Centre city and language were not in the CSV: null, never
//   guessed from the search city (a Dhaka search can assign a
//   Tangail/Shariatpur centre).
// - Seats are as collected; the centre list hides them after
//   the 30-minute seat freshness window, and booking/reschedule still
//   live-verifies centre before payment/credit — if the main
//   server seat count dropped, the live count is what shows.

import type { AdminStoredCentreRow } from "./centre-search";

export const PACC_COLLECT_SOURCE = "pacc_collect";

export type CollectedSession = {
  session: string;
  occupationName: string;
  occupationId: string | null;
  categoryId: number | null;
  searchCity: string;
  date: string;
  centre: string;
  time: string;
  seats: number;
  collectedAt: string;
};

export const COLLECTED_SESSIONS: CollectedSession[] = [
  {
    "session": "pacc-collect:2352ff1f14afad80",
    "occupationName": "Construction Worker",
    "occupationId": "2028",
    "categoryId": 74,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Bangladesh Technical Training Center (BTTC)",
    "time": "09:00 AM",
    "seats": 15,
    "collectedAt": "2026-12-16T12:26Z"
  },
  {
    "session": "pacc-collect:b76e020e8e1779b8",
    "occupationName": "Construction Worker",
    "occupationId": "2028",
    "categoryId": 74,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Bangladesh Technical Training Center (BTTC)",
    "time": "10:00 AM",
    "seats": 19,
    "collectedAt": "2026-12-16T12:26Z"
  },
  {
    "session": "pacc-collect:605dfd64fb1c1b4f",
    "occupationName": "Construction Worker",
    "occupationId": "2028",
    "categoryId": 74,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Bangladesh Technical Training Center (BTTC)",
    "time": "11:00 AM",
    "seats": 14,
    "collectedAt": "2026-12-16T12:26Z"
  },
  {
    "session": "pacc-collect:cfcacd172fcc8d95",
    "occupationName": "Construction Worker",
    "occupationId": "2028",
    "categoryId": 74,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Bangladesh Korean Technical Training Center (BKTTC), Dhaka",
    "time": "09:00 AM",
    "seats": 9,
    "collectedAt": "2026-12-16T12:26Z"
  },
  {
    "session": "pacc-collect:e8b63df2017b0754",
    "occupationName": "Construction Worker",
    "occupationId": "2028",
    "categoryId": 74,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Bangladesh Korean Technical Training Center (BKTTC), Dhaka",
    "time": "10:00 AM",
    "seats": 10,
    "collectedAt": "2026-12-16T12:26Z"
  },
  {
    "session": "pacc-collect:2c37affdcc940891",
    "occupationName": "Plumber",
    "occupationId": null,
    "categoryId": null,
    "searchCity": "Sylhet",
    "date": "2026-12-28",
    "centre": "Technical Training Center, Sylhet",
    "time": "12:00 PM",
    "seats": 9,
    "collectedAt": "2026-12-16T12:35Z"
  },
  {
    "session": "pacc-collect:a9079c0f68c15be4",
    "occupationName": "Welder",
    "occupationId": null,
    "categoryId": null,
    "searchCity": "Dhaka",
    "date": "2026-12-22",
    "centre": "Tangail Technical Training Center (TTC)",
    "time": "10:00 AM",
    "seats": 8,
    "collectedAt": "2026-12-16T12:35Z"
  },
  {
    "session": "pacc-collect:7e5ad5cccb7049b6",
    "occupationName": "Load and Unload Worker",
    "occupationId": "2061",
    "categoryId": 159,
    "searchCity": "Dhaka",
    "date": "2026-12-27",
    "centre": "Arkan Al-Taameer for professional classification - Dhaka",
    "time": "10:00 AM",
    "seats": 2,
    "collectedAt": "2026-12-16T12:40Z"
  },
  {
    "session": "pacc-collect:a10a5813dfe347cc",
    "occupationName": "Load and Unload Worker",
    "occupationId": "2061",
    "categoryId": 159,
    "searchCity": "Dhaka",
    "date": "2026-12-27",
    "centre": "Arkan Al-Taameer for professional classification - Dhaka",
    "time": "12:00 PM",
    "seats": 2,
    "collectedAt": "2026-12-16T13:10Z"
  },
  {
    "session": "pacc-collect:038727028328cd87",
    "occupationName": "Load and Unload Worker",
    "occupationId": "2061",
    "categoryId": 159,
    "searchCity": "Dhaka",
    "date": "2026-12-27",
    "centre": "Arkan Al-Taameer for professional classification - Dhaka",
    "time": "3:00 PM",
    "seats": 2,
    "collectedAt": "2026-12-16T13:10Z"
  },
  {
    "session": "pacc-collect:b62a2294ad50fbcb",
    "occupationName": "Load and Unload Worker",
    "occupationId": "2061",
    "categoryId": 159,
    "searchCity": "Dhaka",
    "date": "2026-12-28",
    "centre": "Arkan Al-Taameer for professional classification - Dhaka",
    "time": "10:00 AM",
    "seats": 12,
    "collectedAt": "2026-12-16T13:13Z"
  },
  {
    "session": "pacc-collect:c63fc34f5543a3fb",
    "occupationName": "Load and Unload Worker",
    "occupationId": "2061",
    "categoryId": 159,
    "searchCity": "Dhaka",
    "date": "2026-12-28",
    "centre": "Arkan Al-Taameer for professional classification - Dhaka",
    "time": "12:00 PM",
    "seats": 13,
    "collectedAt": "2026-12-16T13:13Z"
  },
  {
    "session": "pacc-collect:d9d5a837b2e2a5d6",
    "occupationName": "Load and Unload Worker",
    "occupationId": "2061",
    "categoryId": 159,
    "searchCity": "Dhaka",
    "date": "2026-12-28",
    "centre": "Arkan Al-Taameer for professional classification - Dhaka",
    "time": "3:00 PM",
    "seats": 13,
    "collectedAt": "2026-12-16T13:13Z"
  },
  {
    "session": "pacc-collect:34bb2efb1fd07179",
    "occupationName": "Welder",
    "occupationId": null,
    "categoryId": null,
    "searchCity": "Dhaka",
    "date": "2026-12-29",
    "centre": "Tangail Technical Training Center",
    "time": "10:00 AM",
    "seats": 9,
    "collectedAt": "2026-12-16T13:15Z"
  },
  {
    "session": "pacc-collect:dd8c4456579fc182",
    "occupationName": "Construction Worker",
    "occupationId": "2028",
    "categoryId": 74,
    "searchCity": "Dhaka",
    "date": "2026-12-20",
    "centre": "Arkan Al-Taameer for professional classification - Dhaka",
    "time": "11:00 AM",
    "seats": 10,
    "collectedAt": "2026-12-16T13:21Z"
  },
  {
    "session": "pacc-collect:3a32b73314106151",
    "occupationName": "Construction Worker",
    "occupationId": "2028",
    "categoryId": 74,
    "searchCity": "Dhaka",
    "date": "2026-12-20",
    "centre": "Bangladesh German TTC",
    "time": "1:00 PM",
    "seats": 5,
    "collectedAt": "2026-12-16T13:21Z"
  },
  {
    "session": "pacc-collect:eda0b29dbe373ba8",
    "occupationName": "Construction Worker",
    "occupationId": "2028",
    "categoryId": 74,
    "searchCity": "Dhaka",
    "date": "2026-12-20",
    "centre": "Tangail Technical Training Center",
    "time": "10:30 AM",
    "seats": 5,
    "collectedAt": "2026-12-16T13:21Z"
  },
  {
    "session": "pacc-collect:67215819c5d35751",
    "occupationName": "Offices and Facilities Cleaning Worker",
    "occupationId": "2063",
    "categoryId": 160,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Arkan Al-Taameer for professional classification - Dhaka",
    "time": "11:00 AM",
    "seats": 14,
    "collectedAt": "2026-12-16T13:27Z"
  },
  {
    "session": "pacc-collect:6a4ec14f947b9c74",
    "occupationName": "Offices and Facilities Cleaning Worker",
    "occupationId": "2063",
    "categoryId": 160,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Bangladesh German TTC",
    "time": "9:30 AM",
    "seats": 14,
    "collectedAt": "2026-12-16T13:27Z"
  },
  {
    "session": "pacc-collect:03ddbf6a5923f1e7",
    "occupationName": "Offices and Facilities Cleaning Worker",
    "occupationId": "2063",
    "categoryId": 160,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Bangladesh German TTC",
    "time": "2:00 PM",
    "seats": 17,
    "collectedAt": "2026-12-16T13:27Z"
  },
  {
    "session": "pacc-collect:4f918b3c6120d126",
    "occupationName": "Offices and Facilities Cleaning Worker",
    "occupationId": "2063",
    "categoryId": 160,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Shariatpur Technical Training Centre",
    "time": "9:30 AM",
    "seats": 16,
    "collectedAt": "2026-12-16T13:27Z"
  },
  {
    "session": "pacc-collect:6caadd01b277017f",
    "occupationName": "Offices and Facilities Cleaning Worker",
    "occupationId": "2063",
    "categoryId": 160,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Shariatpur Technical Training Centre",
    "time": "11:00 AM",
    "seats": 19,
    "collectedAt": "2026-12-16T13:27Z"
  },
  {
    "session": "pacc-collect:b131eb41a96b6ca2",
    "occupationName": "Street clean worker",
    "occupationId": null,
    "categoryId": null,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Arkan Al-Taameer for professional classification - Dhaka",
    "time": "3:00 PM",
    "seats": 13,
    "collectedAt": "2026-12-16T13:27Z"
  },
  {
    "session": "pacc-collect:d080eb7250cd004e",
    "occupationName": "Street clean worker",
    "occupationId": null,
    "categoryId": null,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Bangladesh German TTC",
    "time": "9:30 AM",
    "seats": 16,
    "collectedAt": "2026-12-16T13:27Z"
  },
  {
    "session": "pacc-collect:9ce1e4adb9c93d69",
    "occupationName": "Street clean worker",
    "occupationId": null,
    "categoryId": null,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Bangladesh German TTC",
    "time": "2:00 PM",
    "seats": 17,
    "collectedAt": "2026-12-16T13:27Z"
  },
  {
    "session": "pacc-collect:b44cc3616ddf699e",
    "occupationName": "Street clean worker",
    "occupationId": null,
    "categoryId": null,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Shariatpur Technical Training Centre",
    "time": "11:00 AM",
    "seats": 18,
    "collectedAt": "2026-12-16T13:27Z"
  },
  {
    "session": "pacc-collect:1fc35d21c45e55ef",
    "occupationName": "Street clean worker",
    "occupationId": null,
    "categoryId": null,
    "searchCity": "Dhaka",
    "date": "2026-12-17",
    "centre": "Shariatpur Technical Training Centre",
    "time": "2:00 PM",
    "seats": 21,
    "collectedAt": "2026-12-16T13:27Z"
  }
];
;

// Rows in the shared centre-list shape. `city` stays null (centre
// city unknown); `searchCity` is the city that was searched.
export function collectedCentreRows(): AdminStoredCentreRow[] {
  return COLLECTED_SESSIONS.map((r) => ({
    session: r.session,
    testCenterName: r.centre,
    occupationId: r.occupationId,
    occupationName: r.occupationName,
    categoryId: r.categoryId,
    city: null,
    searchCity: r.searchCity,
    centreCity: null,
    centreAddress: null,
    date: r.date,
    time: r.time,
    language: null,
    availableSeats: r.seats,
    source: PACC_COLLECT_SOURCE,
    updatedAt: Date.parse(r.collectedAt),
  }));
}

export function collectedOccupationNames(): string[] {
  return [...new Set(COLLECTED_SESSIONS.map((r) => r.occupationName))].sort(
    (a, b) => a.localeCompare(b),
  );
}

// Candidate-free dropdown: collected occupations that the cache /
// learned / static options do not already carry get a clearly
// non-Qiwa id and null category, so Show Centres (stored list)
// works by name while live Search stays disabled for them.
export function mergeCollectedOccupationOptions<
  T extends { id: string; name: string; categoryId: number | null; source: string },
>(options: T[]): (T | { id: string; name: string; categoryId: null; source: "collected" })[] {
  const have = new Set(options.map((o) => o.name.trim().toLowerCase()));
  const extra = collectedOccupationNames()
    .filter((name) => !have.has(name.toLowerCase()))
    .map((name) => ({
      id: `collected:${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
      name,
      categoryId: null,
      source: "collected" as const,
    }));
  return [...options, ...extra].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

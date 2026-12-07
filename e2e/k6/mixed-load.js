// S8-AT-01: mixed read load for one team. Thresholds are the release gate (API p95 < 200 ms for lists).
// Run:  k6 run -e BASE_URL=https://api.example.com -e TOKEN=<access token> -e TEAM=<team id> e2e/k6/mixed-load.js
import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  scenarios: { users: { executor: "constant-vus", vus: 100, duration: "60s" } },
  thresholds: { http_req_failed: ["rate<0.01"], "http_req_duration{kind:list}": ["p(95)<200"], "http_req_duration{kind:report}": ["p(95)<400"] },
};
const BASE = __ENV.BASE_URL || "http://localhost:4000";
const H = { headers: { authorization: `Bearer ${__ENV.TOKEN}` } };
const url = (p) => `${BASE}/teams/${__ENV.TEAM}${p}`;

export default function () {
  const lists = ["/products?limit=50", "/parties?limit=50", "/sales/docs?limit=30", "/stock/levels?limit=50", "/payments?limit=30"];
  const p = lists[Math.floor(Math.random() * lists.length)];
  check(http.get(url(p), { ...H, tags: { kind: "list" } }), { "list 200": (r) => r.status === 200 });
  if (Math.random() < 0.2) check(http.get(url("/reports/ageing?type=receivable&book=gst"), { ...H, tags: { kind: "report" } }), { "report 200": (r) => r.status === 200 });
  sleep(0.5);
}

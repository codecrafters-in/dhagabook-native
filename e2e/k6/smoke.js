// Load-test scaffold (S8 adds real scenarios). Thresholds here fail the run, so they act as the release gate.
import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  vus: 20,
  duration: "15s",
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<200"], // API p95 target for list/read endpoints
  },
};

const BASE = __ENV.BASE_URL || "http://localhost:4000";

export default function () {
  const res = http.get(`${BASE}/health`);
  check(res, { "status is 200": (r) => r.status === 200, "body ok": (r) => r.json("status") === "ok" });
  sleep(0.1);
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const routes = [
  "education",
  "experience",
  "insights",
  "projects",
  "services",
  "skills",
  "testimonials",
];

test("portfolio content mutations require same-origin before session or writes", () => {
  for (const route of routes) {
    const source = readFileSync(`src/app/api/${route}/route.ts`, "utf8");
    assert.match(source, /import \{ requireSameOriginApiRequest \} from "@\/lib\/authorization";/, route);
    assert.match(source, /async function getTargetPortfolio\(request: Request, mutation = false\)/, route);

    const guard = source.indexOf("requireSameOriginApiRequest(request)");
    const session = source.indexOf("const user = await getCurrentUser()", guard);
    assert.ok(guard >= 0 && session > guard, `${route}: guard runs before session lookup`);

    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const match = source.match(new RegExp(`export async function ${method}\\(request: Request\\) \\{([\\s\\S]*?)(?=export async function|$)`));
      if (!match) continue;
      assert.match(match[1], /getTargetPortfolio\(request, true\)/, `${route} ${method}`);
    }

    const get = source.match(/export async function GET\(request: Request\) \{([\s\S]*?)(?=export async function|$)/);
    assert.ok(get, `${route}: GET exists`);
    assert.doesNotMatch(get[1], /getTargetPortfolio\(request, true\)/, `${route}: GET remains read-only`);
  }
});

test("post mutations require same-origin before session lookup and body parsing", () => {
  const source = readFileSync("src/app/api/posts/route.ts", "utf8");
  assert.match(source, /import \{ requireSameOriginApiRequest \} from "@\/lib\/authorization";/);
  for (const method of ["POST", "PUT", "DELETE"]) {
    const match = source.match(new RegExp(`export async function ${method}\\(request: Request\\) \\{([\\s\\S]*?)(?=export async function|$)`));
    assert.ok(match, `POSTS ${method} exists`);
    const guard = match[1].indexOf("requireSameOriginApiRequest(request)");
    assert.ok(guard >= 0, `POSTS ${method}: same-origin guard exists`);
    assert.ok(guard < match[1].indexOf("getCurrentUser()"), `POSTS ${method}: guard precedes session lookup`);
    const bodyParsing = match[1].indexOf("request.json()");
    if (bodyParsing >= 0) assert.ok(guard < bodyParsing, `POSTS ${method}: guard precedes body parsing`);
  }
});

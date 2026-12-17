import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [styles, welcomePage, academicNav, dashboardNav, dashboardPage] = await Promise.all([
  readFile(new URL("../src/app/globals.css", import.meta.url), "utf8"),
  readFile(new URL("../src/components/welcome-page/WelcomePageView.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/components/workspace/AcademicSectionNav.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/components/dashboard/DashboardTopNav.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/app/dashboard/page.tsx", import.meta.url), "utf8"),
]);

test("reader width preference constrains prose without shrinking page layout containers", () => {
  assert.match(styles, /\.crispus-public-page \.reader-content\s*\{[^}]*width:\s*100%/s);
  assert.match(styles, /\.crispus-public-page \.reader-content :is\(p, li, blockquote\)\s*\{[^}]*max-width:\s*var\(--reader-reading-width, 760px\)/s);
  assert.doesNotMatch(styles, /\.reader-content\s*\{\s*width:\s*min\(100%,\s*var\(--reader-reading-width/s);
});

test("landing feature cards retain a readable minimum width and reflow to available space", () => {
  assert.match(welcomePage, /grid-template-columns:repeat\(auto-fit,minmax\(min\(100%,19rem\),1fr\)\)/);
  assert.match(welcomePage, /lg:grid-cols-\[minmax\(0,1\.05fr\)_minmax\(18rem,0\.95fr\)\]/);
  assert.match(welcomePage, /break-words text-3xl font-semibold tracking-tight \[text-wrap:balance\] sm:text-5xl/);
});

test("academic destinations wrap instead of hiding links in a horizontal scroller", () => {
  assert.match(academicNav, /<details className="group lg:hidden">/);
  assert.match(academicNav, /hidden w-full gap-2 lg:grid/);
  assert.doesNotMatch(academicNav, /overflow-x-auto|scrollbar-width:none/);
  assert.match(academicNav, /href: "\/dashboard\/workspace\/academics\/grades"/);
});

test("dashboard navigation keeps the compact menu through tablet widths", () => {
  assert.match(dashboardNav, /hidden min-w-0 items-center gap-1 lg:flex/);
  assert.match(dashboardNav, /aria-controls="dashboard-mobile-navigation"[\s\S]*?lg:hidden/);
  assert.match(dashboardNav, /className=\{`grid transition-\[grid-template-rows,opacity,padding\] duration-300 ease-out lg:hidden/);
});

test("dashboard overview keeps essential controls while reducing ornamental and vertical weight", () => {
  for (const label of ["Display Studio", "Sessions &amp; Devices", "View Website", "Admin Console"]) {
    assert.ok(dashboardPage.includes(label), `Expected to preserve ${label}`);
  }
  assert.match(dashboardPage, /lg:text-\[2\.75rem\]/);
  assert.doesNotMatch(dashboardPage, /-right-10 -top-16 h-64 w-64 rounded-full/);
  assert.match(dashboardPage, /pt-5 pb-7 sm:pt-7 sm:pb-9/);
});

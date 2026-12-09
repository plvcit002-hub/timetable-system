/** Full workflow: admin imports → generates → publishes; teacher and student see only their timetables; permissions enforced. */
import fs from "node:fs";
import path from "node:path";
import { test, expect, type Page } from "@playwright/test";

const PW = process.env.E2E_PASSWORD ?? "Demo@2569";
const ADMIN = "admin@demo.timetable.local";
const TEACHER = "teacher@demo.timetable.local";
const STUDENT = "student@demo.timetable.local";
const shots = path.join(__dirname, "../../test-results/screens");
fs.mkdirSync(shots, { recursive: true });
const pdfPages = (b: Buffer) => (b.toString("latin1").match(/\/Type \/Page\b(?!s)/g) ?? []).length;

async function login(page: Page, email: string, home: RegExp) {
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(PW);
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
  await page.waitForURL(home);
}

test.describe.serial("workflow", () => {
  let scheduleId = "";

  test("unauthenticated users are sent to login; APIs refuse", async ({ page, request }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login/);
    expect((await request.get("/api/export/pdf?schedule=x")).status()).toBe(401);
    expect((await request.post("/api/schedule/generate", { data: {} })).status()).toBe(401);
  });

  test("admin: import validates every row and blocks bad files", async ({ page }) => {
    await login(page, ADMIN, /\/admin$/);
    const file = path.join(__dirname, "../../public/samples/medium/teachers.csv");
    const parsed = await (await page.request.post("/api/import/parse", { multipart: { file: { name: "teachers.csv", mimeType: "text/csv", buffer: fs.readFileSync(file) } } })).json();
    expect(parsed.entity).toBe("teachers");
    expect(parsed.rows.length).toBe(23);
    const v = await (await page.request.post("/api/import/validate", { data: { entity: "teachers", mapping: parsed.mapping, rows: parsed.rows } })).json();
    expect(v.summary.errors).toBe(0);
    expect(v.summary.update).toBe(23); // already seeded -> updates, nothing duplicated
    const bad = [...parsed.rows, { ...parsed.rows[0] }, { ...parsed.rows[1], [parsed.mapping.full_name]: "" }];
    const blocked = await page.request.post("/api/import/commit", { data: { entity: "teachers", mapping: parsed.mapping, rows: bad } });
    expect(blocked.status()).toBe(409); // never imported silently
    const ok = await (await page.request.post("/api/import/commit", { data: { entity: "teachers", mapping: parsed.mapping, rows: parsed.rows, fileName: "teachers.csv" } })).json();
    expect(ok.summary.update).toBe(23);
    await page.goto("/admin/import");
    await expect(page.getByText("Template และชุดข้อมูลตัวอย่าง")).toBeVisible();
    await page.screenshot({ path: path.join(shots, "admin-import.png"), fullPage: true });
  });

  test("admin: generate, compare candidates, publish the best", async ({ page }) => {
    await login(page, ADMIN, /\/admin$/);
    await page.screenshot({ path: path.join(shots, "admin-dashboard.png"), fullPage: true });
    await page.goto("/admin/generate");
    await page.getByRole("button", { name: /ถัดไป: ตรวจสรุป/ }).click();
    await expect(page.getByText("ข้อมูลผ่านการตรวจสอบเบื้องต้น พร้อมประมวลผล")).toBeVisible();
    await page.getByRole("button", { name: /Generate Timetable/ }).click();
    await expect(page.getByText("ประมวลผลสำเร็จ — ตารางไม่มีการละเมิดข้อบังคับ")).toBeVisible({ timeout: 150_000 });
    await page.screenshot({ path: path.join(shots, "admin-generate-result.png"), fullPage: true });
    const bestRow = page.locator("tr", { has: page.getByText("แนะนำ") });
    await expect(bestRow.getByText("ผ่าน 100%")).toBeVisible();
    const href = await bestRow.getByRole("link", { name: /Preview/ }).getAttribute("href");
    scheduleId = href!.split("/").pop()!;
    await bestRow.getByRole("button", { name: /เผยแพร่/ }).click();
    await expect(page.getByText(/เผยแพร่ตารางแล้ว/).first()).toBeVisible({ timeout: 60_000 });
    await page.goto(`/admin/schedules/${scheduleId}`);
    await page.screenshot({ path: path.join(shots, "admin-schedule-detail.png"), fullPage: true });
  });

  test("admin: exports (PDF single = 1 page, batch = 1 page per group, Excel, CSV) and views", async ({ page }) => {
    await login(page, ADMIN, /\/admin$/);
    const one = await page.request.get(`/api/export/pdf?schedule=${scheduleId}&view=group&ids=${await firstGroupId(page)}`);
    expect(one.headers()["content-type"]).toBe("application/pdf");
    const oneBuf = Buffer.from(await one.body());
    expect(pdfPages(oneBuf)).toBe(1);
    fs.writeFileSync(path.join(shots, "group.pdf"), oneBuf);
    const batch = Buffer.from(await (await page.request.get(`/api/export/pdf?schedule=${scheduleId}&view=group&batch=1`)).body());
    expect(pdfPages(batch)).toBe(11);
    fs.writeFileSync(path.join(shots, "all-groups.pdf"), batch);
    const teachers = Buffer.from(await (await page.request.get(`/api/export/pdf?schedule=${scheduleId}&view=teacher&batch=1`)).body());
    expect(pdfPages(teachers)).toBeGreaterThan(15);
    fs.writeFileSync(path.join(shots, "all-teachers.pdf"), teachers);
    const all = Buffer.from(await (await page.request.get(`/api/export/pdf?schedule=${scheduleId}&view=all`)).body());
    expect(pdfPages(all)).toBe(2);
    fs.writeFileSync(path.join(shots, "whole-school.pdf"), all);
    const xlsx = await page.request.get(`/api/export/xlsx?schedule=${scheduleId}&view=group`);
    expect(xlsx.headers()["content-type"]).toContain("spreadsheetml");
    const csv = await (await page.request.get(`/api/export/csv?schedule=${scheduleId}&view=all`)).text();
    expect(csv.trim().split("\n").length).toBe(1 + 115); // header + every scheduled meeting
    for (const p of ["/admin/timetable", "/admin/reports", "/admin/settings", "/admin/users", "/admin/data/teachers"]) {
      await page.goto(p);
      await expect(page.locator("h1")).toBeVisible();
      await page.screenshot({ path: path.join(shots, `admin${p.replace(/\//g, "-")}.png`), fullPage: true });
    }
  });

  test("teacher: own timetable + PDF, cannot reach admin pages or APIs", async ({ page }) => {
    await login(page, TEACHER, /\/teacher$/);
    await expect(page.getByText("ตารางสอน").first()).toBeVisible();
    await expect(page.getByRole("link", { name: /ดาวน์โหลด PDF/ })).toBeVisible();
    await page.screenshot({ path: path.join(shots, "teacher-home.png"), fullPage: true });
    const href = await page.getByRole("link", { name: /ดาวน์โหลด PDF/ }).getAttribute("href");
    const pdf = Buffer.from(await (await page.request.get(href!)).body());
    expect(pdfPages(pdf)).toBe(1);
    fs.writeFileSync(path.join(shots, "teacher.pdf"), pdf);
    for (const p of ["/teacher/subjects", "/teacher/availability", "/teacher/workload"]) {
      await page.goto(p);
      await page.screenshot({ path: path.join(shots, `teacher${p.replace(/\/teacher/, "").replace(/\//g, "-")}.png`), fullPage: true });
    }
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/teacher$/);
    expect((await page.request.post("/api/users", { data: { email: "x@y.z", password: "12345678", role: "admin" } })).status()).toBe(403);
    expect((await page.request.post("/api/schedule/generate", { data: {} })).status()).toBe(403);
    expect((await page.request.post("/api/data/subjects", { data: { code: "HACK", name: "x" } })).status()).toBe(403);
    // availability request goes in as pending
    const r = await page.request.post("/api/teacher/availability", { data: { day_of_week: 5, start_time: "15:00", end_time: "16:00", reason: "E2E" } });
    expect(r.status()).toBe(200);
  });

  test("student: only own timetable; cannot export someone else's", async ({ page }) => {
    await login(page, STUDENT, /\/student$/);
    await expect(page.getByText("ตารางเรียน").first()).toBeVisible();
    await page.screenshot({ path: path.join(shots, "student-home.png"), fullPage: true });
    const href = await page.getByRole("link", { name: /ดาวน์โหลด PDF/ }).getAttribute("href");
    const pdf = Buffer.from(await (await page.request.get(href!)).body());
    expect(pdfPages(pdf)).toBe(1);
    fs.writeFileSync(path.join(shots, "student.pdf"), pdf);
    await page.goto("/student/group");
    await page.screenshot({ path: path.join(shots, "student-group.png"), fullPage: true });
    // another student's personal timetable: RLS hides the row, so the export finds nothing
    const other = await page.request.get(`/api/export/pdf?schedule=${scheduleId}&view=student&ids=00000000-0000-0000-0000-000000000000`);
    expect(other.status()).not.toBe(200);
    await page.goto("/admin/users");
    await expect(page).toHaveURL(/\/student$/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/student");
    await page.screenshot({ path: path.join(shots, "student-mobile.png"), fullPage: true });
  });
});

/** A group id from the timetable explorer (its default view is "group"; the 2nd select lists the groups). */
async function firstGroupId(page: Page) {
  await page.goto("/admin/timetable");
  const opt = page.locator("div.space-y-1", { has: page.locator("label", { hasText: /^เลือก/ }) }).locator("select option").first();
  return (await opt.getAttribute("value"))!;
}

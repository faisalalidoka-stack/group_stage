import { expect, test } from "@playwright/test";

test.describe("signed-out visitor", () => {
  test("home page offers sign in", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Group Stage" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  });

  test("privacy notice is public", async ({ page }) => {
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: "Privacy notice" })).toBeVisible();
  });

  test("unknown tournament shows a friendly message", async ({ page }) => {
    await page.goto("/t/this-tournament-does-not-exist");
    await expect(page.getByText("Tournament not found.")).toBeVisible();
  });

  test("a printable page for an unknown tournament is refused", async ({ page }) => {
    await page.goto("/t/this-tournament-does-not-exist/print");
    await expect(page.getByText(/not found, or it is a draft/i)).toBeVisible();
  });

  test("an invalid captain link is refused", async ({ page }) => {
    await page.goto("/register/not-a-real-token");
    await expect(page.getByText(/registration link is not valid/i)).toBeVisible();
  });

  test("an invalid scorekeeper link is refused", async ({ page }) => {
    await page.goto("/score/not-a-real-token");
    await expect(page.getByText(/scoring link is not valid/i)).toBeVisible();
  });

  test("the admin area sends signed-out visitors home", async ({ page }) => {
    await page.goto("/admin/some-tournament");
    await expect(page).toHaveURL(/\/($|\?)/);
  });

  test("health check reaches the database", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  test("security headers are sent", async ({ request }) => {
    const response = await request.get("/");
    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
    expect(response.headers()["x-frame-options"]).toBe("SAMEORIGIN");
    expect(response.headers()["referrer-policy"]).toBeTruthy();
  });
});

// Needs a real organiser account on a STAGING project:
//   E2E_EMAIL=... E2E_PASSWORD=... npm run test:e2e
test.describe("organiser", () => {
  test.skip(!process.env.E2E_EMAIL || !process.env.E2E_PASSWORD, "no E2E account configured");

  test("can sign in and reach the dashboard", async ({ page }) => {
    await page.goto("/");
    await page.locator('input[type="email"]').fill(process.env.E2E_EMAIL!);
    await page.locator('input[type="password"]').first().fill(process.env.E2E_PASSWORD!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "My Tournaments" })).toBeVisible();
  });
});

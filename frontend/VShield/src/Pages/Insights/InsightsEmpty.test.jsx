import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import Insights from "./Insights";

// A new account: GET /insights answers, but with no one in the directory there
// are no organisation steps (insights-api: org = [] without people).
vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,
  motion: new Proxy({}, { get: () => ({ children }) => <div>{children}</div> }),
  useReducedMotion: () => true,
}));
vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({ isDark: false, user: { role: "Admin" }, hasAccess: () => true }),
}));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn(), useLocation: () => ({ pathname: "/insights", state: null }) }));
vi.mock("../../services/insightsData", async (importOriginal) => {
  const real = await importOriginal();
  const answer = { asOf: 1797502276371, items: [], org: [], people: { months: [], campaigns: [], total: 0, departments: {} }, programmes: [] };
  return { ...real, useInsightsData: () => ({ status: "ready", data: real.fromApi(answer) }) };
});
vi.mock("../../services/api", () => ({ api: { insightsTargets: { get: () => Promise.resolve({}) } } }));

it("says there is nothing yet instead of failing when the directory is empty", () => {
  render(<Insights />);
  expect(screen.getByText("Nothing to show yet")).toBeTruthy();
  expect(screen.queryByText(/could not be loaded/i)).toBeNull();
});

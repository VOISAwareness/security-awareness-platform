import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Leaderboard from "./Leaderboard";

const navigate = vi.fn();
// which areas the viewer may see; a test can widen it
const mockAccess = vi.hoisted(() => ({ fn: () => false }));

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
  useLocation: () => ({ state: null }),
}));

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,
  motion: {
    div: ({ children, ...props }) => <div {...props}>{children}</div>,
    button: ({ children, ...props }) => <button {...props}>{children}</button>,
    span: ({ children, ...props }) => <span {...props}>{children}</span>,
  },
  useReducedMotion: () => true,
}));

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({
    isDark: false,
    user: {
      UserName: "Kartik Samantaray",
      Department: "Engineering",
      role: "User",
    },
    hasAccess: (area) => mockAccess.fn(area),
  }),
}));

vi.mock("../../GlobalComponents/useIsWide", () => ({
  default: () => true,
}));

vi.mock("../../services/useGamificationRules", () => ({
  useGamificationRules: () => ({
    loading: false,
    error: false,
    points: {
      Reported: 10,
      Trained: 10,
      Evaluated: 10,
      Opened: -2,
      Clicked: -5,
      Compromised: -10,
    },
  }),
}));

vi.mock("../../services/useMyStanding", () => ({
  useMyStanding: () => ({
    email: "kartik@test.com",
    points: 100,
    rank: 1,
    total: 1,
    department: "Engineering",
    level: {
      id: "level-1",
      color: "#16A34A",
    },
  }),
}));

vi.mock("../../services/useGlobalBoard", () => ({
  useGlobalBoard: () => ({
    podium: {
      first: {
        rank: 1,
        name: "Kartik Samantaray",
        initials: "KS",
        dept: "Engineering",
        pts: "100",
        move: 0,
        levelId: "level-1",
      },
      second: null,
      third: null,
    },
    rows: [],
    total: 1,
    youRank: 1,
    sample: false,
  }),
}));

vi.mock("../../services/levels", () => ({
  visibleLevel: () => ({
    id: "level-1",
    color: "#16A34A",
  }),
  gradeName: () => "Level 1",
  levelAltText: () => "Level 1",
  rangeText: () => "0–100 points",
  progressFor: () => ({
    isTop: true,
    pct: 100,
  }),
}));

vi.mock("../../services/gamificationPoints", () => ({
  formatPoints: (value) => String(value),
}));

vi.mock("../../services/leaderboardData", () => ({
  ongoing: () => [],
  rulePoints: (points) => points,
  useCampaignsView: () => ({ view: null }),
}));

vi.mock("../../services/bigPictureData", () => ({
  usePicture: () => ({ r: null }),
}));

vi.mock("../../GlobalComponents/LevelBadge", () => ({
  default: () => <span>Badge</span>,
}));

vi.mock("../../GlobalComponents/DeptCrest", () => ({
  default: () => <span>Crest</span>,
}));

vi.mock("../../GlobalComponents/deptCodes", () => ({
  DEPT_CODE: {},
}));

vi.mock("../../GlobalComponents/AllBadges", () => ({
  default: () => null,
}));

vi.mock("./PointsPlate", () => ({
  PointsPlate: ({ pts }) => <span>{pts}</span>,
}));

vi.mock("./BigPicture", () => ({
  BigPictureSheet: () => null,
  BigPictureTeaser: () => null,
}));

vi.mock("./CampaignList", () => ({
  CampaignList: () => null,
}));

vi.mock("../../assets/clay/leaderboard/global-leaderboard.webp", () => ({
  default: "global.png",
}));

vi.mock("../../assets/clay/leaderboard/campaign-wise-leaderboard.webp", () => ({
  default: "campaign.png",
}));

vi.mock("../../assets/clay/leaderboard/big-picture.webp", () => ({
  default: "reports.png",
}));

describe("Leaderboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAccess.fn = () => false;
  });

  it("renders leaderboard", () => {
    render(<Leaderboard />);

    expect(screen.getByText("Leaderboard")).toBeInTheDocument();

    expect(
      screen.getAllByText("Global Leaderboard")
    ).not.toHaveLength(0);

    expect(
      screen.getAllByText("Kartik Samantaray")
    ).not.toHaveLength(0);
  });

  it("navigates to My Space", () => {
    render(<Leaderboard />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /back to my space/i,
      })
    );

    expect(navigate).toHaveBeenCalledWith("/my-space");
  });

  it("opens a campaign's panel from its capsule, and Global has none", () => {
    mockAccess.fn = () => true;
    render(<Leaderboard />);

    const campaigns = screen.getByRole("button", { name: /campaign wise leaderboard/i });
    expect(campaigns).toHaveAttribute("aria-expanded", "false");

    fireEvent.focus(campaigns);

    expect(campaigns).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: "Campaign Wise Leaderboard" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /global leaderboard/i })).not.toHaveAttribute("aria-expanded");
  });

  it("shows your standing with your name at the foot of the rail", () => {
    const { container } = render(<Leaderboard />);
    const standing = container.querySelector("[data-lb-standing]");

    expect(standing).toBeInTheDocument();
    expect(standing).toHaveTextContent("Your points");
  });
});

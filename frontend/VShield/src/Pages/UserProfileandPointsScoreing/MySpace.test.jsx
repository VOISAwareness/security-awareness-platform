import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import MySpace from "./MySpace";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

const { navigate } = vi.hoisted(() => ({
  navigate: vi.fn(),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigate,
}));

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  useUserType: vi.fn(),
}));

vi.mock("../../services/useMyStanding", () => ({
  useMyStanding: () => ({
    ready: true,
    email: "user@vodafone.com",
    points: 500,
    rank: 3,
    total: 20,
    level: {
      id: "L1",
      name: "Guardian",
      risk: "Low",
    },
  }),
}));

vi.mock("../../Achievements/achievements", () => ({
  achievementsFor: () => [
    {
      id: "A1",
      name: "First Reporter",
      image: "first-report",
      how: "Reported phishing",
    },
  ],
  latestEarned: (items) => items[0],
}));

vi.mock("../../services/levels", () => ({
  levelAltText: () => "Guardian badge",
  rankName: () => "Guardian",
  riskColor: () => "green",
  riskPosition: () => 1,
}));

vi.mock("../../GlobalComponents/useIsWide", () => ({
  default: () => false,
}));

vi.mock("../../shared/SharedStyles", () => ({
  PAGE_SCALE: 1,
}));

vi.mock("../../appConfig", () => ({
  DEMO_USER: {
    name: "Demo User",
    email: "demo@vodafone.com",
  },
}));

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,
  animate: () => ({ stop: vi.fn() }),
  useMotionValue: (value) => ({
    get: () => value,
    set: vi.fn(),
  }),
  useTransform: () => "",
  motion: {
    div: ({
      children,
      drag,
      dragSnapToOrigin,
      dragElastic,
      dragTransition,
      ...props
    }) => <div {...props}>{children}</div>,
    circle: (props) => <circle {...props} />,
    path: (props) => <path {...props} />,
  },
}));

vi.mock("./MySpacePart2", () => ({
  default: () => <div>My Space Part 2</div>,
}));

vi.mock("./PointsAndBadges", () => ({
  default: () => <div>Points and Badges Content</div>,
}));

vi.mock("./LevelChangeNotice", () => ({
  default: () => <div>Level Notice</div>,
}));

vi.mock("../../GlobalComponents/LevelBadge", () => ({
  default: () => <div>Level Badge</div>,
}));

vi.mock("../../GlobalComponents/ClayImage", () => ({
  default: ({ alt = "" }) => <img alt={alt} />,
}));

vi.mock("../../GlobalComponents/AllBadges", () => ({
  default: ({ onClose }) => (
    <div role="dialog">
      All Badges
      <button onClick={onClose}>Close Badges</button>
    </div>
  ),
}));

vi.mock("../../Achievements/AchievementsDialog", () => ({
  default: ({ onClose }) => (
    <div role="dialog">
      All Achievements
      <button onClick={onClose}>Close Achievements</button>
    </div>
  ),
}));

vi.mock("../../assets/MySpaceCardBgLightMode.webp", () => ({
  default: "light.webp",
}));

vi.mock("../../assets/MySpaceCardBgDarkMode.webp", () => ({
  default: "dark.webp",
}));

describe("MySpace", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    useUserType.mockReturnValue({
      isDark: false,
      user: {
        UserName: "Kartik Samantaray",
        UserEMailID: "kartik@vodafone.com",
      },
    });
  });

  test("renders user dashboard", () => {
    render(<MySpace />);

    expect(screen.getByText("MY SPACE")).toBeInTheDocument();
    expect(screen.getByText("KARTIK SAMANTARAY")).toBeInTheDocument();
    expect(screen.getByText("kartik@vodafone.com")).toBeInTheDocument();
    expect(screen.getByText("My Space Part 2")).toBeInTheDocument();
  });

  test("navigates to leaderboard", () => {
    render(<MySpace />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /leaderboard/i,
      }),
    );

    expect(navigate).toHaveBeenCalledWith("/leaderboard");
  });

  test("opens badges and achievements", () => {
    render(<MySpace />);

    fireEvent.click(
      screen.getByRole("button", {
        name: /see all badges/i,
      }),
    );

    expect(screen.getByText("All Badges")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /close badges/i,
      }),
    );

    fireEvent.click(
      screen.getByRole("button", {
        name: /my achievements/i,
      }),
    );

    expect(screen.getByText("All Achievements")).toBeInTheDocument();
  });
});

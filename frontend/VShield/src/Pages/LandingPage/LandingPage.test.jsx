import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import LandingPage from "./LandingPage";
import { useUserType } from "../../UserTypeContext/UserTypeContext";

const { mockNavigate, mockLogin, mockSetIsDark } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockLogin: vi.fn(),
  mockSetIsDark: vi.fn(),
}));

/* Router */

vi.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}));

/* User context */

vi.mock("../../UserTypeContext/UserTypeContext", () => ({
  ROLE_DEFAULT_ROUTES: {
    Admin: "/home",
    "Regular User": "/my-space",
    "Gamification Engine Manager": "/gamification",
    GMT: "/analytics",
  },

  useUserType: vi.fn(),
}));

/* People search */

vi.mock("../../services/people", () => ({
  usePeopleSearch: () => ({
    people: [
      {
        UserID: "USER-001",
        UserName: "Admin User",
        UserEMailID: "admin@vodafone.com",
        Department: "Technology",
        Country: "India",
      },
    ],
    loading: false,
    error: null,
    hasMore: false,
    loadMore: vi.fn(),
    reload: vi.fn(),
  }),
}));

/* Framer Motion */

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }) => children,

  motion: {
    div: ({
      children,
      initial,
      animate,
      exit,
      transition,
      layout,
      ...props
    }) => <div {...props}>{children}</div>,
  },

  useScroll: () => ({
    scrollY: {
      on: () => vi.fn(),
    },
    scrollYProgress: {
      on: () => vi.fn(),
    },
  }),
}));

/* Smooth scrolling */

vi.mock("@studio-freight/lenis", () => ({
  default: class {
    raf() {}
    destroy() {}
  },
}));

/* Child section */

vi.mock("./LandingPagePart2", () => ({
  default: () => <div>Landing Page Part 2</div>,
}));

/* Assets/config */

vi.mock("../../LandingPageImage.png", () => ({
  default: "hero.png",
}));

vi.mock("../../assets/v-shield-animated-shackle.webp", () => ({
  default: "shackle.webp",
}));

vi.mock("../../appConfig", () => ({
  SUPPORT_EMAIL: "support@vodafone.com",
}));

const renderPage = () => render(<LandingPage />);

const openLogin = () => {
  fireEvent.click(
    screen.getByRole("button", {
      name: /login with microsoft sso/i,
    }),
  );
};

describe("LandingPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mockLogin.mockReturnValue(true);

    useUserType.mockReturnValue({
      login: mockLogin,
      isDark: false,
      setIsDark: mockSetIsDark,
    });

    // Prevent the continuous Lenis RAF loop in tests.
    vi.spyOn(window, "requestAnimationFrame").mockReturnValue(1);

    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  });

  test("renders landing page and opens login", () => {
    renderPage();

    expect(
      screen.getByRole("heading", {
        level: 1,
        name: /voisshield/i,
      }),
    ).toBeInTheDocument();

    openLogin();

    expect(
      screen.getByRole("heading", {
        name: /developer access/i,
      }),
    ).toBeInTheDocument();
  });

  test("shows invalid credentials error", () => {
    renderPage();
    openLogin();

    fireEvent.change(screen.getByPlaceholderText("••••••••"), {
      target: {
        value: "wrong",
      },
    });

    fireEvent.click(
      screen.getByRole("button", {
        name: /initialize session/i,
      }),
    );

    expect(screen.getByText(/invalid credentials/i)).toBeInTheDocument();
  });

  test("logs in and navigates home", () => {
    renderPage();
    openLogin();

    fireEvent.click(
      screen.getByRole("button", {
        name: /initialize session/i,
      }),
    );

    expect(
      screen.getByRole("heading", {
        name: /select user profile/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: /login as admin user/i,
      }),
    );

    expect(mockLogin).toHaveBeenCalledWith(
      "Admin",
      "123456",
      expect.objectContaining({
        UserID: "USER-001",
      }),
    );

    expect(mockNavigate).toHaveBeenCalledWith("/home");
  });

  test("changes theme", () => {
    renderPage();

    const header = screen.getByRole("banner");

    const themeButtons = header.querySelectorAll("button");

    fireEvent.click(themeButtons[0]);
    fireEvent.click(themeButtons[1]);

    expect(mockSetIsDark).toHaveBeenNthCalledWith(1, false);

    expect(mockSetIsDark).toHaveBeenNthCalledWith(2, true);
  });
});

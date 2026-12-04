import { useEffect } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import "@testing-library/jest-dom";

import CampaignEmail from "./CampaignEmail";

const { navigate, update, flush, draftState, editorProps } = vi.hoisted(() => ({
  navigate: vi.fn(),
  update: vi.fn(),
  flush: vi.fn(() => Promise.resolve()),
  draftState: { draft: null },
  editorProps: { current: null },
}));

vi.mock("react-router-dom", () => ({ useNavigate: () => navigate }));
vi.mock("../../UserTypeContext/UserTypeContext", () => ({ useUserType: () => ({ isDark: false }) }));
vi.mock("../../services/api", () => ({
  api: {
    senderIdentities: { list: () => Promise.resolve([{ email: "it@x.example", status: "VERIFIED" }]) },
    scenarios: { list: () => Promise.resolve([]) },
    campaigns: { list: () => Promise.resolve([]) },
    userLists: { list: () => Promise.resolve([]), members: () => Promise.resolve([]) },
  },
}));
vi.mock("../../services/useCampaignDraft", () => ({
  useCampaignDraft: () => ({ draft: draftState.draft, update, flush, loading: false }),
}));
vi.mock("../../services/useSaveCampaignAsDraft", () => ({
  useSaveCampaignAsDraft: () => ({ saveAsDraft: vi.fn(), saving: false }),
}));
vi.mock("../../services/people", () => ({
  usePeopleByEmail: () => ({ byEmail: new Map() }),
  usePeopleSearch: () => ({ people: [], loading: false, hasMore: false }),
}));
vi.mock("../../GlobalComponents/PeopleSearchFooter", () => ({ default: () => null }));
vi.mock("../../GlobalComponents/PageLoading", () => ({ default: () => null }));
vi.mock("../../GlobalComponents/Toast", () => ({
  default: ({ message }) => <div role="alert">{message}</div>,
}));
vi.mock("../../shared/SharedStyles", () => ({ PAGE_SCALE: 1 }));

// The shared canvas (tested on its own): like it, it reports its laid-out
// copy of HTML handed in from outside once, then the author's edits.
const LAID_OUT = (html) => `<div class="vshield-page">${html}</div>`;
vi.mock("../Scenarios/CreateNewScenario/EmailDetailsTab/EmailBodyRichTextEditor", () => ({
  default: function MockCanvas(props) {
    editorProps.current = props;
    const { value, onChange } = props;
    useEffect(() => {
      if (!/vshield-page/.test(value)) onChange(LAID_OUT(value));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);
    return (
      <textarea aria-label="Email Body Editor" value={value} onChange={(e) => onChange(e.target.value)} />
    );
  },
}));

const TRAP = '<a href="{{phishLink}}" data-action="landing">Verify</a>';
const BASE = {
  campaignId: "CMP-1",
  scenarioId: "SCN-001",
  senderEmailId: "it@x.example",
  senderName: "IT",
  emailSubject: "Password expiry",
  emailBody: `<p>Hello</p>${TRAP}`,
  browserPageHtml: "",
  isTestCampaign: true,
  testRecipientEmails: ["me@x.example"],
};

const pressNext = () => fireEvent.click(screen.getByRole("button", { name: /next/i }));

describe("Start New Campaign: Campaign Email", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    draftState.draft = { ...BASE };
  });

  test("opens the Scenario canvas on the campaign's email and browser page", () => {
    draftState.draft = { ...BASE, browserPageHtml: "<p>Sign in</p>" };
    render(<CampaignEmail />);
    const props = editorProps.current;
    expect(props.mode).toBeUndefined(); // simulation, as on Create Scenario
    expect(props.halfWidth).toBe(true); // half of the page: one-row ribbon, no Templates and filling its slot until expanded
    expect(props.value).toContain("Verify");
    expect(props.browserPage).toBe("<p>Sign in</p>");
    expect(props.previewMeta).toEqual({ senderName: "IT", senderEmail: "it@x.example", subject: "Password expiry" });
  });

  test("waits for the draft before mounting the canvas", () => {
    draftState.draft = null;
    render(<CampaignEmail />);
    expect(screen.queryByLabelText("Email Body Editor")).not.toBeInTheDocument();
  });

  test("email and browser page edits are saved to the campaign", () => {
    render(<CampaignEmail />);
    fireEvent.change(screen.getByLabelText("Email Body Editor"), { target: { value: `<p>Edited</p>${TRAP}` } });
    expect(update).toHaveBeenCalledWith({ emailBody: `<p>Edited</p>${TRAP}` });
    editorProps.current.onBrowserPageChange("<p>Page 2</p>");
    expect(update).toHaveBeenCalledWith({ browserPageHtml: "<p>Page 2</p>" });
  });

  test("the subject's fx are the Scenario's (no links) and it stays one line", () => {
    render(<CampaignEmail />);
    fireEvent.click(screen.getByTitle("Add Dynamic Parameter to Subject"));
    expect(screen.getByText("@UserName")).toBeInTheDocument();
    expect(screen.queryByText("@PhishLink")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Email Subject"), { target: { value: "Line one\nline two" } });
    expect(update).toHaveBeenCalledWith({ emailSubject: "Line one line two" });
  });

  test("Next is held until the email has an On-Click", async () => {
    draftState.draft = { ...BASE, emailBody: "<p>No link</p>" };
    render(<CampaignEmail />);
    pressNext();
    expect(await screen.findByRole("alert")).toHaveTextContent(/On-Click/);
    expect(navigate).not.toHaveBeenCalled();
  });

  test("Next is held while a browser page has no compromise On-Click", async () => {
    draftState.draft = {
      ...BASE,
      emailBody: '<a href="{{phishLink}}?next=browser" data-action="page">Open</a>',
      browserPageHtml: "<p>Sign in</p><button>Next</button>",
    };
    render(<CampaignEmail />);
    pressNext();
    expect(await screen.findByRole("alert")).toHaveTextContent(/browser page \(page 2\) has no On-Click/);
    expect(navigate).not.toHaveBeenCalled();
  });

  test("Next saves the email and browser page, then opens the landing page step", async () => {
    render(<CampaignEmail />);
    pressNext();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/start-campaign/landing-page", expect.anything()));
    const saved = update.mock.calls.map(([patch]) => patch).find((patch) => "browserPageHtml" in patch && "emailSubject" in patch);
    expect(saved).toMatchObject({ emailBody: LAID_OUT(BASE.emailBody), browserPageHtml: "", emailSubject: "Password expiry" });
  });

  test("there is no Email Body Library: templates are on the canvas ribbon when expanded", () => {
    render(<CampaignEmail />);
    expect(screen.queryByTitle("Use an email body from the library")).not.toBeInTheDocument();
    expect(screen.queryByText(/Email Body Library/)).not.toBeInTheDocument();
  });
});

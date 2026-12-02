import { describe, test, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

import AnnouncementsAttachTrainingPath from "./AnnouncementsAttachTrainingPath";

const { mockNavigate } = vi.hoisted(() => ({ mockNavigate: vi.fn() }));

vi.mock("react-router-dom", () => ({ useNavigate: () => mockNavigate }));

vi.mock("../../../../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({ isDark: false }),
}));

vi.mock("../../../../services/trainingCatalog", () => ({
  useTrainingCatalog: () => ({
    paths: [
      { TrainingPathID: "TP-00001", TrainingPathName: "Phishing 101" },
      { TrainingPathID: "TP-00002", TrainingPathName: "Passwords" },
    ],
  }),
}));

/* The campaign wizard's gallery (tested with it) as plain buttons. */
vi.mock("../../../StartCampaign/TrainingPathGallery", () => ({
  default: ({ selectedPathId, onSelect }) => (
    <div>
      {["TP-00001", "TP-00002"].map((id) => (
        <button
          key={id}
          type="button"
          aria-pressed={selectedPathId === id}
          onClick={() => onSelect({ TrainingPathID: id, TrainingPathName: id === "TP-00001" ? "Phishing 101" : "Passwords" })}
        >
          Select {id}
        </button>
      ))}
    </div>
  ),
}));

vi.mock("../../../../shared/dateTime", () => ({
  formatDateTime: (value) => (value === "2026-12-20T17:00" ? "12/20/2026 5:00 PM" : value),
}));

vi.mock("../../../../shared/SharedStyles", () => ({ PAGE_SCALE: 1 }));

/* The app's date picker (date only here) as a plain date input. */
vi.mock("../../../../GlobalComponents/DateTimeField", () => ({
  default: ({ value, onChange, ariaLabel, dateOnly }) => (
    <input
      type={dateOnly ? "date" : "datetime-local"}
      aria-label={ariaLabel}
      value={value || ""}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

vi.mock("../../../../GlobalComponents/Toast", () => ({
  default: ({ message }) => <div role="alert">{message}</div>,
}));

const KEY = "voisshield_active_announcement_draft";
const BODY = '<a href="{{ackLink}}?then=path">I acknowledge</a>';

const saveDraft = (draft) => localStorage.setItem(KEY, JSON.stringify(draft));
const saved = () => JSON.parse(localStorage.getItem(KEY));
const next = () => fireEvent.click(screen.getByRole("button", { name: /^next$/i }));

describe("AnnouncementsAttachTrainingPath", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T10:00:00"));
    saveDraft({ announcementEmailBody: BODY, announcementEndTime: "2026-12-20T17:00", announcementAcknowledged: 10 });
  });

  test("is step 3 of 4 and shows when the announcement ends", () => {
    render(<AnnouncementsAttachTrainingPath />);
    expect(screen.getByTestId("expiry-preview")).toHaveTextContent("Training Expiration Date will be: Not set yet");
    expect(screen.getByText("Attach Training")).toBeInTheDocument();
    expect(screen.getByText(/Announcement ends: 12\/20\/2026 5:00 PM/)).toBeInTheDocument();
  });

  test("asks for a path, Mandatory or not, then an expiry", () => {
    render(<AnnouncementsAttachTrainingPath />);
    next();
    expect(screen.getByRole("alert")).toHaveTextContent("Please select a Training Path");

    fireEvent.click(screen.getByRole("button", { name: "Select TP-00001" }));
    next();
    expect(screen.getByRole("alert")).toHaveTextContent(/Mandatory/);

    fireEvent.click(screen.getByRole("radio", { name: /^Mandatory/ }));
    next();
    expect(screen.getByRole("alert")).toHaveTextContent(/expires/);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  test("an expiry date: saved as mm/dd/yyyy, then on to Review", () => {
    render(<AnnouncementsAttachTrainingPath />);
    fireEvent.click(screen.getByRole("button", { name: "Select TP-00001" }));
    fireEvent.click(screen.getByRole("radio", { name: /^Mandatory/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Set Date" }));
    // only the chosen kind of expiry can be filled in
    expect(screen.getByLabelText("Days to complete the training")).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Training expiration date"), { target: { value: "2026-12-31" } });
    expect(screen.getByTestId("expiry-preview")).toHaveTextContent(
      "Training Expiration Date will be: Thu, 31 Dec 2026 (12/31/2026)",
    );
    next();

    expect(mockNavigate).toHaveBeenCalledWith("/announcements/review");
    expect(saved()).toMatchObject({
      training: "Yes",
      mandatory: "Yes",
      trainingPathAttached: "TP-00001",
      trainingPathName: "Phishing 101",
      trainingExpireType: "DATE",
      trainingExpireDate: "12/31/2026",
      announcementAcknowledged: 10,
    });
  });

  test("a number of days, Not Mandatory", () => {
    render(<AnnouncementsAttachTrainingPath />);
    fireEvent.click(screen.getByRole("button", { name: "Select TP-00002" }));
    fireEvent.click(screen.getByRole("radio", { name: /Not Mandatory/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Number of Days" }));
    fireEvent.change(screen.getByLabelText("Days to complete the training"), { target: { value: "3" } });
    // the announcement ends on 12/20, so the latest anyone's can expire is 3 days after
    expect(screen.getByTestId("expiry-preview")).toHaveTextContent(
      "Training Expiration Date will be: 3 days after each person acknowledges (at the latest Wed, 23 Dec 2026)",
    );
    next();

    expect(saved()).toMatchObject({
      mandatory: "No",
      trainingPathAttached: "TP-00002",
      trainingExpireType: "DAYS",
      trainingExpireDate: 3,
    });
  });

  test("a date in the past is refused", () => {
    render(<AnnouncementsAttachTrainingPath />);
    fireEvent.click(screen.getByRole("button", { name: "Select TP-00001" }));
    fireEvent.click(screen.getByRole("radio", { name: /Not Mandatory/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Set Date" }));
    fireEvent.change(screen.getByLabelText("Training expiration date"), { target: { value: "2026-11-30" } });
    next();
    expect(screen.getByRole("alert")).toHaveTextContent(/past/);
  });

  test("comes back filled in, and an older email's path is the first choice", () => {
    saveDraft({
      announcementEmailBody: BODY,
      training: "Yes",
      mandatory: "No",
      trainingPathAttached: "TP-00002",
      trainingExpireType: "DAYS",
      trainingExpireDate: 5,
    });
    const { unmount } = render(<AnnouncementsAttachTrainingPath />);
    expect(screen.getByRole("button", { name: "Select TP-00002" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("Days to complete the training")).toHaveValue(5);
    unmount();

    saveDraft({ announcementEmailBody: '<a href="{{ackLink}}?then=package&amp;path=TP-00001">Go</a>' });
    render(<AnnouncementsAttachTrainingPath />);
    expect(screen.getByRole("button", { name: "Select TP-00001" })).toHaveAttribute("aria-pressed", "true");
  });

  test("Back returns to the email; without the On-Click there is no step 3", () => {
    const { unmount } = render(<AnnouncementsAttachTrainingPath />);
    fireEvent.click(screen.getByRole("button", { name: /^back$/i }));
    expect(mockNavigate).toHaveBeenCalledWith("/announcements/email");
    unmount();

    saveDraft({ announcementEmailBody: '<a href="{{ackLink}}">OK</a>' });
    render(<AnnouncementsAttachTrainingPath />);
    expect(mockNavigate).toHaveBeenCalledWith("/announcements/review", { replace: true });
  });
});

test("warns when the expiry date is before the announcement ends", () => {
  localStorage.setItem(KEY, JSON.stringify({ announcementEmailBody: BODY, announcementEndTime: "2026-12-20T17:00" }));
  render(<AnnouncementsAttachTrainingPath />);
  fireEvent.click(screen.getByRole("radio", { name: "Set Date" }));
  fireEvent.change(screen.getByLabelText("Training expiration date"), { target: { value: "2026-12-10" } });
  expect(screen.getByText(/before the announcement ends/)).toBeInTheDocument();
});

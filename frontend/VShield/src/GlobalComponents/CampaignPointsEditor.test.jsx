import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom";

import CampaignPointsEditor from "./CampaignPointsEditor";

const mocks = vi.hoisted(() => ({ setPoints: vi.fn() }));

vi.mock("../services/api", () => ({ api: { campaigns: { setPoints: mocks.setPoints } } }));
vi.mock("../UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({ user: { role: "Campaign Creator", UserEMailID: "cara@x.example" } }),
}));

const OWN = { Opened: 5, Clicked: -10, Compromised: -20, Reported: 100, Trained: 40, Evaluated: 40 };
const campaign = { campaignId: "CMP-1", status: "DRAFT", createdBy: "cara@x.example", pointsRules: OWN, pointsVersion: 3 };

const field = (name) => screen.getByLabelText(name);

describe("CampaignPointsEditor", () => {
  beforeEach(() => vi.clearAllMocks());

  it("saves this campaign's points against the version it read", async () => {
    const onSaved = vi.fn();
    const onClose = vi.fn();
    mocks.setPoints.mockResolvedValue({ pointsRules: { ...OWN, Clicked: -25 }, pointsVersion: 4 });
    render(<CampaignPointsEditor campaign={campaign} onSaved={onSaved} onClose={onClose} />);
    expect(field("Clicked")).toHaveValue(-10);
    fireEvent.change(field("Clicked"), { target: { value: "-25" } });
    fireEvent.click(screen.getByRole("button", { name: /save points/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mocks.setPoints).toHaveBeenCalledWith("CMP-1", {
      points: { ...OWN, Clicked: -25 },
      pointsVersion: 3,
      actor: "cara@x.example",
      role: "Campaign Creator",
    });
    expect(onSaved).toHaveBeenCalledWith({ pointsRules: { ...OWN, Clicked: -25 }, pointsVersion: 4 });
  });

  it("when someone else saved first, shows their points and saves the next change against them", async () => {
    const theirs = { ...OWN, Reported: 60 };
    mocks.setPoints.mockRejectedValueOnce(
      Object.assign(new Error("Someone else changed this campaign's points. Reload to see them."), {
        status: 409,
        payload: { data: { pointsRules: theirs, pointsVersion: 4 } },
      }),
    );
    const onClose = vi.fn();
    render(<CampaignPointsEditor campaign={campaign} onClose={onClose} />);
    fireEvent.change(field("Clicked"), { target: { value: "-25" } });
    fireEvent.click(screen.getByRole("button", { name: /save points/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed");
    expect(field("Reported")).toHaveValue(60);
    expect(field("Clicked")).toHaveValue(-10); // theirs, not what was typed
    expect(onClose).not.toHaveBeenCalled();

    mocks.setPoints.mockResolvedValueOnce({ pointsRules: theirs, pointsVersion: 5 });
    fireEvent.click(screen.getByRole("button", { name: /save points/i }));
    await waitFor(() => expect(mocks.setPoints).toHaveBeenLastCalledWith("CMP-1", expect.objectContaining({ pointsVersion: 4 })));
  });

  it("refuses points that are not whole numbers before asking the API", () => {
    render(<CampaignPointsEditor campaign={campaign} />);
    fireEvent.change(field("Opened"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /save points/i }));
    expect(screen.getByRole("alert")).toHaveTextContent("Opened: enter a whole number");
    expect(mocks.setPoints).not.toHaveBeenCalled();
  });
});

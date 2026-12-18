import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom";

import GamificationPointsPopup from "./GamificationPointsPopup";

// the Gamification Engine screen itself has its own tests: here, what the pop-up gives it
vi.mock("./GamificationEngine", () => ({
  default: ({ campaignId, onClose, onSaved }) => (
    <div>
      <p>Engine screen for {campaignId || "the defaults"}</p>
      <button type="button" onClick={() => onSaved({ pointsRules: { Clicked: -5 }, pointsVersion: 2 })}>
        save
      </button>
      <button type="button" onClick={onClose}>
        Done
      </button>
    </div>
  ),
}));

describe("GamificationPointsPopup", () => {
  it("shows the Gamification Engine screen for this campaign over the page", async () => {
    const onSaved = vi.fn();
    render(<GamificationPointsPopup campaignId="CMP-1" onClose={vi.fn()} onSaved={onSaved} />);
    expect(await screen.findByText("Engine screen for CMP-1")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: /points for this campaign/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "save" }));
    expect(onSaved).toHaveBeenCalledWith({ pointsRules: { Clicked: -5 }, pointsVersion: 2 });
  });

  it("without a campaign it is the engine's defaults", async () => {
    render(<GamificationPointsPopup onClose={vi.fn()} />);
    expect(await screen.findByText("Engine screen for the defaults")).toBeInTheDocument();
  });

  it("closes with Done, Esc or a click outside, never a click inside", async () => {
    const onClose = vi.fn();
    render(<GamificationPointsPopup campaignId="CMP-1" onClose={onClose} />);
    await screen.findByText("Engine screen for CMP-1");
    fireEvent.click(screen.getByText("Engine screen for CMP-1"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("dialog").parentElement);
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});

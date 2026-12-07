import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CampaignList } from "./CampaignList";

const campaigns = [
  { id: "1", name: "Security Training", type: "Training" },
  { id: "2", name: "Phishing Campaign", type: "Phishing" },
];

const setup = (props = {}) => {
  const onSelect = vi.fn();

  render(
    <CampaignList
      campaigns={campaigns}
      selected="1"
      onSelect={onSelect}
      meta={(c) => c.type}
      isDark={false}
      label="Campaigns"
      {...props}
    />,
  );

  return { onSelect };
};

describe("CampaignList", () => {
  it("renders campaigns", () => {
    setup();

    expect(screen.getByText("Security Training")).toBeInTheDocument();
    expect(screen.getByText("Phishing Campaign")).toBeInTheDocument();
  });

  it("selects campaign", () => {
    const { onSelect } = setup();

    fireEvent.click(screen.getByText("Phishing Campaign"));

    expect(onSelect).toHaveBeenCalledWith("2");
  });

  it("searches campaigns", () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText("Search 2 campaigns"), {
      target: { value: "Phishing" },
    });

    expect(screen.getByText("Phishing Campaign")).toBeInTheDocument();
    expect(screen.queryByText("Security Training")).not.toBeInTheDocument();
  });

  it("shows no match message", () => {
    setup();

    fireEvent.change(screen.getByPlaceholderText("Search 2 campaigns"), {
      target: { value: "xyz" },
    });

    expect(screen.getByText(/No campaign matches/)).toBeInTheDocument();
  });

  it("selects organisation", () => {
    const { onSelect } = setup({
      org: {
        title: "Organisation",
        sub: "All campaigns",
        listLabel: "Campaigns",
      },
    });

    fireEvent.click(screen.getByText("Organisation"));

    expect(onSelect).toHaveBeenCalledWith("org");
  });
});

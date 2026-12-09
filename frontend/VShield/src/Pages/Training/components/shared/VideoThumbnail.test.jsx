import { render, screen } from "@testing-library/react";

import { describe, expect, it } from "vitest";

import { VideoThumbnail } from "./VideoThumbnail";

// ============================================================
// SETUP
// ============================================================

const setup = (props = {}) => render(<VideoThumbnail {...props} />);

// ============================================================
// TEST CASES
// ============================================================

describe("VideoThumbnail", () => {
  // ==========================================================
  // VIDEO RENDERING
  // ==========================================================

  it("renders video thumbnail when videoSrc is provided", () => {
    const { container } = setup({
      videoSrc: "/videos/security.mp4",
    });

    expect(container.querySelector("video")).toBeInTheDocument();
  });

  // ==========================================================
  // DEFAULT TIMESTAMP
  // ==========================================================

  it("adds default timestamp to video URL", () => {
    const { container } = setup({
      videoSrc: "/videos/security.mp4",
    });

    const video = container.querySelector("video");

    expect(video).toHaveAttribute("src", "/videos/security.mp4#t=3");
  });

  // ==========================================================
  // EXISTING TIMESTAMP
  // ==========================================================

  it("preserves existing timestamp", () => {
    const { container } = setup({
      videoSrc: "/videos/security.mp4#t=10",
    });

    const video = container.querySelector("video");

    expect(video).toHaveAttribute("src", "/videos/security.mp4#t=10");
  });

  // ==========================================================
  // FALLBACK ICON
  // ==========================================================

  it("renders fallback when videoSrc is missing", () => {
    const { container } = setup();

    expect(container.querySelector("video")).not.toBeInTheDocument();

    expect(container.querySelector("svg")).toBeInTheDocument();
  });

  // ==========================================================
  // DEFAULT CSS
  // ==========================================================

  it("applies default CSS classes", () => {
    const { container } = setup({
      videoSrc: "/videos/security.mp4",
    });

    expect(container.querySelector("video")).toHaveClass(
      "w-full",
      "h-full",
      "object-cover",
    );
  });

  // ==========================================================
  // CUSTOM CSS
  // ==========================================================

  it("applies custom CSS classes", () => {
    const { container } = setup({
      videoSrc: "/videos/security.mp4",
      className: "custom-video-thumbnail",
    });

    expect(container.querySelector("video")).toHaveClass(
      "custom-video-thumbnail",
    );
  });

  // ==========================================================
  // VIDEO ATTRIBUTES
  // ==========================================================

  it("sets video playback attributes", () => {
    const { container } = setup({
      videoSrc: "/videos/security.mp4",
    });

    const video = container.querySelector("video");

    expect(video).toBeInTheDocument();

    expect(video).toHaveAttribute("preload", "metadata");

    expect(video.muted).toBe(true);

    expect(video.playsInline).toBe(true);
  });
});

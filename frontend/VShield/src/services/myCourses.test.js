import { describe, expect, test } from "vitest";

import { courseStatus, coursePoints, courseSteps, isPublishedCourse, myCourses } from "./myCourses";

const course = (over = {}) => ({
  TrainingPathID: "TP-1",
  TrainingPathName: "Phishing Basics",
  Description: "Spot a phish",
  isAlwaysAvailable: true,
  status: "Published",
  TrainingVideoAttached: ["V1"],
  TrainingQuizAttached: ["Q1"],
  TrainingCertificateAttached: ["C1"],
  CompletionPoints: 40,
  ...over,
});

describe("myCourses", () => {
  test("only published All Courses courses, not learning paths or drafts", () => {
    expect(isPublishedCourse(course())).toBe(true);
    expect(isPublishedCourse(course({ status: undefined }))).toBe(true);
    expect(isPublishedCourse(course({ isAlwaysAvailable: false }))).toBe(false);
    expect(isPublishedCourse(course({ status: "Pending" }))).toBe(false);
    expect(isPublishedCourse(course({ status: "Rejected" }))).toBe(false);
    expect(isPublishedCourse(course({ deletedAt: "2026-01-01" }))).toBe(false);
  });

  test("points are 0..100, or null when the course has none", () => {
    expect(coursePoints(course())).toBe(40);
    expect(coursePoints(course({ CompletionPoints: "75" }))).toBe(75);
    expect(coursePoints(course({ CompletionPoints: 500 }))).toBe(100);
    expect(coursePoints(course({ CompletionPoints: -5 }))).toBe(0);
    expect(coursePoints(course({ CompletionPoints: undefined }))).toBeNull();
    expect(coursePoints(course({ CompletionPoints: "abc" }))).toBeNull();
  });

  test("status from My Training", () => {
    expect(courseStatus(undefined)).toBe("NOT_STARTED");
    expect(courseStatus({ trainingStatus: "pending" })).toBe("NOT_STARTED");
    expect(courseStatus({ trainingStatus: "ongoing" })).toBe("IN_PROGRESS");
    expect(courseStatus({ evalutionStatus: "passed" })).toBe("COMPLETED");
  });

  test("cards join the catalogue with the person's rows", () => {
    const cards = myCourses(
      [course(), course({ TrainingPathID: "TP-2", isAlwaysAvailable: false })],
      [{ TrainingPathID: "TP-1", evalutionStatus: "passed" }],
    );
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: "TP-1", status: "COMPLETED", points: 40, hasQuiz: true });
  });

  test("steps: videos and quiz, or a package; certificate only when attached", () => {
    const [videos] = myCourses([course()], []);
    expect(courseSteps(videos).map((s) => s.label)).toEqual([
      "Complete Watching Training Videos.",
      "Pass the Evaluation Round Successfully.",
      "Download Certificate.",
    ]);
    const [pkg] = myCourses([course({ isZipPath: true, TrainingCertificateAttached: [] })], []);
    expect(courseSteps(pkg).map((s) => s.label)).toEqual(["Complete the course."]);
  });
});

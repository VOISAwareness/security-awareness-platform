import { beforeAll, describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import * as certificateExport from "../../../services/certificateExport";
import { TrainingCertificateCard } from "./cards/TrainingCertificateCard";
import { CertificateViewerModal } from "./modals/CertificateViewerModal";
import { PathwaySequencePlayerModal } from "./modals/PathwaySequencePlayerModal";
import { CertificateCanvasEditor } from "../InvidualTrainings/IndividualCertificates/CertificateCanvasEditor";

vi.mock("@/UserTypeContext/UserTypeContext", () => ({
  useUserType: () => ({ user: { UserName: "Priya Sharma" } }),
}));

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

const SAMPLE_CERT = {
  TrainingCertificateID: "TC-10432",
  TrainingCertificateName: "Cyber Security Honors",
  Description: "Awarded for completing the phishing resilience course.",
  "Certificate(html)":
    "<!DOCTYPE html><html><head></head><body><div class='cert-card'>{{userName}} - {{certificateId}}</div></body></html>",
};

describe("Training LMS Certificate Export & PDF Preview Actions", () => {
  test("TrainingCertificateCard renders Export Certificate icon button next to other actions without bubbling click", () => {
    const onPreview = vi.fn();
    const onEdit = vi.fn();
    const exportSpy = vi
      .spyOn(certificateExport, "exportCertificateAsPdf")
      .mockResolvedValue(true);

    render(
      <TrainingCertificateCard
        certificate={SAMPLE_CERT}
        isDark={false}
        onPreview={onPreview}
        onEdit={onEdit}
      />,
    );

    const exportBtn = screen.getByRole("button", { name: "Export Certificate" });
    expect(exportBtn).toBeInTheDocument();
    expect(screen.getByTitle("Edit / Manage Certificate")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View Template" })).toBeInTheDocument();

    fireEvent.click(exportBtn);

    expect(exportSpy).toHaveBeenCalledTimes(1);
    expect(exportSpy).toHaveBeenCalledWith(SAMPLE_CERT, { userName: "Priya Sharma" });
    expect(onPreview).not.toHaveBeenCalled();
    expect(onEdit).not.toHaveBeenCalled();

    exportSpy.mockRestore();
  });

  test("CertificateViewerModal renders Download as PDF button in header and invokes PDF export", () => {
    const onClose = vi.fn();
    const exportSpy = vi
      .spyOn(certificateExport, "exportCertificateAsPdf")
      .mockResolvedValue(true);

    render(
      <CertificateViewerModal
        certificate={SAMPLE_CERT}
        trainingPathName="Phishing Awareness"
        onClose={onClose}
        isInline={true}
      />,
    );

    const downloadBtn = screen.getByRole("button", { name: /Download as PDF/i });
    expect(downloadBtn).toBeInTheDocument();

    fireEvent.click(downloadBtn);

    expect(exportSpy).toHaveBeenCalledTimes(1);
    expect(exportSpy).toHaveBeenCalledWith(
      SAMPLE_CERT,
      expect.objectContaining({
        userName: "Priya Sharma",
        trainingPathName: "Phishing Awareness",
      }),
    );

    exportSpy.mockRestore();
  });

  test("PathwaySequencePlayerModal shows Download as PDF in header when viewing the certificate step", () => {
    const onClose = vi.fn();
    const exportSpy = vi
      .spyOn(certificateExport, "exportCertificateAsPdf")
      .mockResolvedValue(true);

    const path = {
      TrainingPathID: "TP-100",
      TrainingPathName: "Core Phishing Defense",
      TrainingVideoAttached: [],
      TrainingQuizAttached: [],
      TrainingCertificateAttached: ["TC-10432"],
    };

    render(
      <PathwaySequencePlayerModal
        path={path}
        videos={[]}
        quizzes={[]}
        certificates={[SAMPLE_CERT]}
        isDark={true}
        onClose={onClose}
        isInline={true}
      />,
    );

    const downloadBtn = screen.getByRole("button", { name: /Download as PDF/i });
    expect(downloadBtn).toBeInTheDocument();

    fireEvent.click(downloadBtn);

    expect(exportSpy).toHaveBeenCalledTimes(1);
    expect(exportSpy).toHaveBeenCalledWith(
      SAMPLE_CERT,
      expect.objectContaining({
        userName: "Priya Sharma",
        trainingPathName: "Core Phishing Defense",
      }),
    );

    exportSpy.mockRestore();
  });

  test("CertificateCanvasEditor removes built-in border control and keeps shape border-style explicit in preview", () => {
    const htmlWithShape = `<!DOCTYPE html><html><head><style>.cert-card{width:842px;height:595px;background-color:#ffffff;}</style></head><body><div class="cert-card"><div class="vshield-page" data-page-width="842" data-min-height="595" style="position:relative;width:842px;height:595px;"><div class="vshield-canvas-item" data-type="shape" style="position:absolute;left:10px;top:10px;width:822px;height:575px;background-color:#ffffff;border-width:4px;border-color:#e60000;"></div></div></div></body></html>`;

    render(<CertificateCanvasEditor initialHtml={htmlWithShape} />);

    expect(screen.queryByTitle("Certificate frame border colour")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTitle("Preview certificate with sample recipient data"));

    const previewIframe = screen.getByTitle("Certificate Live Preview");
    expect(previewIframe).toBeInTheDocument();
    const srcDoc = previewIframe.getAttribute("srcdoc") || previewIframe.srcdoc || "";
    expect(srcDoc).toMatch(/border-style:\s*solid;/);
    expect(srcDoc).toContain("border-color: rgb(230, 0, 0)");
    expect(screen.getByRole("button", { name: /Download as PDF/i })).toBeInTheDocument();
  });
});

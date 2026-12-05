import { describe, expect, test } from "vitest";
import { LANDING_ELEMENTS, LANDING_FX, LANDING_TEMPLATES, landingElementHtml } from "./landingMaterials";

// Templates and elements reach the canvas with no On-Click: the author sets it.
const ON_CLICK = /data-action=|data-url=|\/my-training|#training|\{\{\s*(trainingLink|phishLink|ackLink)/;

describe("landing page materials", () => {
  test("the templates are grouped, named and carry no On-Click", () => {
    expect(LANDING_TEMPLATES.length).toBeGreaterThanOrEqual(10);
    for (const t of LANDING_TEMPLATES) {
      expect(t.id && t.name && t.section && t.html).toBeTruthy();
      expect(t.html).not.toMatch(ON_CLICK);
    }
    // sections stay together, so the menu heads each group once
    const sections = LANDING_TEMPLATES.map((t) => t.section).filter((s, i, all) => s !== all[i - 1]);
    expect(new Set(sections).size).toBe(sections.length);
  });

  test("the elements carry no On-Click", () => {
    expect(LANDING_ELEMENTS.map((e) => e.id)).toContain("training-cta");
    for (const el of LANDING_ELEMENTS) expect(landingElementHtml(el.id, `x-${el.id}`)).not.toMatch(ON_CLICK);
  });

  test("the fx are only the fields the tracking Lambda fills in", () => {
    expect(LANDING_FX.map((f) => f.label)).toEqual(["@UserName", "@UserEmailID", "@UserDepartment", "@UserCountry", "@CurrentDate"]);
  });
});

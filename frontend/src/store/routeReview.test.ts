// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { useRouteReview } from "./routeReview";

afterEach(() => { useRouteReview.getState().setEnabled(false); localStorage.clear(); });
it("guarda la preferencia local al activarla y permite desactivarla", () => {
  useRouteReview.getState().setEnabled(true);
  expect(useRouteReview.getState().enabled).toBe(true);
  expect(localStorage.getItem("nv.routeReviewMode")).toBe("1");
  useRouteReview.getState().setEnabled(false);
  expect(useRouteReview.getState().enabled).toBe(false);
  expect(localStorage.getItem("nv.routeReviewMode")).toBe("0");
});

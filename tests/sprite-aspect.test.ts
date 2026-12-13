import { describe, expect, it } from "vitest";
import { containSize } from "../src/ui/vfx/live-sprite";

describe("live sprite keeps the portrait's shape (object-fit: contain)", () => {
  it("fits a tall Q-version portrait into a near-square box without stretching it", () => {
    const [w, h] = containSize({ image: { naturalWidth: 380, naturalHeight: 640 } }, 118, 122);
    expect(h).toBeCloseTo(122);
    expect(w / h).toBeCloseTo(380 / 640);
  });
  it("fits a wide image by width", () => {
    const [w, h] = containSize({ image: { width: 512, height: 256 } }, 100, 100);
    expect(w).toBeCloseTo(100);
    expect(h).toBeCloseTo(50);
  });
  it("uses the box until the image has loaded", () => {
    expect(containSize({ image: undefined }, 118, 122)).toEqual([118, 122]);
    expect(containSize(null, 118, 122)).toEqual([118, 122]);
  });
});

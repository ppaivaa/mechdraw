import { describe, expect, it } from "vitest";
import { bestRotation, mul, rotX, rotY } from "./model3d";

const apply = (R: number[], p: number[]) => [0, 1, 2].map((i) => R[i * 3] * p[0] + R[i * 3 + 1] * p[1] + R[i * 3 + 2] * p[2]);

describe("3D model maths", () => {
  it("recovers a known rotation", () => {
    const R = mul(rotY(0.7), rotX(-0.4));
    const P = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0.5], [-1, 0.3, 0.2]];
    const Q = P.map((p) => apply(R, p));
    const got = bestRotation(P, Q);
    got.forEach((v, i) => expect(v).toBeCloseTo(R[i], 5));
  });
});

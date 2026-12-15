/**
 * LABSUS Phase D — Canonical Coordinate Convention Helpers (Production V3 Baseline).
 *
 * Single source of truth mirrored from `01b-param-schema.js` (@schema-json)
 * and aligned 1:1 with Python `engine/src/core/convention.py::V3_PRODUCTION_CONVENTION`:
 *   +X = outboard (+right on RHS wheel assembly), +Y = forward, +Z = up.
 */
import { PARAM_SCHEMA } from "./param-schema.js";

const fallbackConvention = {
  xAxis: "outboard",
  yAxis: "forward",
  zAxis: "up",
  origin: "axle_center_ground",
  camberPositive: "top_out",
  toePositive: "toe_in_positive",
  kpiPositive: "axis_top_inboard",
  casterPositive: "axis_top_rearward",
  scrubDefinition: "contact_outboard_of_kingpin_positive",
  trailDefinition: "kingpin_ground_ahead_of_contact_positive",
  rackPositive: "rack_toward_outboard_right",
  specRevision: "v3-production",
  legacyFrozenRevision: "v1-p2-0"
};

export const COORDINATE_CONVENTION = Object.freeze(
  Object.assign(
    {},
    fallbackConvention,
    (PARAM_SCHEMA && typeof PARAM_SCHEMA.getCoordinateConvention === "function")
      ? (PARAM_SCHEMA.getCoordinateConvention() || {})
      : {}
  )
);

export function isV3Convention(spec = COORDINATE_CONVENTION) {
  return !!(
    spec &&
    (spec.xAxis === "outboard" || spec.x_axis === "outboard") &&
    (spec.yAxis === "forward" || spec.y_axis === "forward") &&
    (spec.zAxis === "up" || spec.z_axis === "up")
  );
}

/**
 * Mirror a V3 right-hand suspension hardpoint [x, y, z] across the vehicle centerline (X=0).
 */
export function mirrorLeftV3(pt) {
  if (Array.isArray(pt)) return [-pt[0], pt[1], pt[2]];
  return { x: -pt.x, y: pt.y, z: pt.z };
}

/**
 * Convert production V3 coordinates (X=outboard, Y=forward, Z=up)
 * to legacy frozen V1 coordinates (X=forward, Y=right, Z=up).
 */
export function toV1Point(pt) {
  if (Array.isArray(pt)) return [pt[1], pt[0], pt[2]];
  return { x: pt.y, y: pt.x, z: pt.z };
}

/**
 * Convert legacy V1 coordinates (X=forward, Y=right, Z=up)
 * back into production V3 coordinates (X=outboard, Y=forward, Z=up).
 */
export function fromV1Point(pt) {
  if (Array.isArray(pt)) return [pt[1], pt[0], pt[2]];
  return { x: pt.y, y: pt.x, z: pt.z };
}

if (typeof globalThis !== "undefined") {
  globalThis.COORDINATE_CONVENTION = COORDINATE_CONVENTION;
  globalThis.mirrorLeftV3 = mirrorLeftV3;
  globalThis.toV1Point = toV1Point;
  globalThis.fromV1Point = fromV1Point;
}

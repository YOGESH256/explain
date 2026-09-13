# Motion and temporal constraints

This is a box-safety argument and an executable research prototype. The protected
objects are `solid` boxes; labels inside node boxes and decorative card backgrounds
are intentionally not separate colliders. This is not a claim that all painted marks
(including decorations) are pairwise disjoint. No layout is repaired after rendering.

## Existing entrances and camera

Let the solved, axis-aligned box of element i be B_i, with centre c_i. The layout
requires pairwise separation and viewport containment for newly entering solids.
The entrance uses p(t) in [0,1], opacity p(t), and scale s(t)=0.9+0.1p(t).
The text/rectangle envelope is c_i+s(t)(B_i-c_i), a subset of B_i because a rectangle
is convex. An invisible element (p=0) contributes no occupied region. A line/arrow
uses a clipped self-reveal inside its full final box; its verifier envelope must use
scale 1 because the painter does not apply entrance scaling to lines/arrows.

Solid shape paint (rectangles, lines, arrows) is clipped to its declared box in
element coordinates, before the camera. This makes the box assumption apply to
stroke caps and arrow heads. In particular an early arrow head can extend behind
its starting point without clipping. Clipping is an analytic self-reveal mask.

Text is NOT cropped to hide inaccurate measurement. Its envelope proof is about the
resolved text box; extending that proof to every glyph pixel requires the measurer
to include real ink bounds. E reports that Kohinoor Devanagari descenders can exceed
the current line-height box by about 0.1 em (`docs/requests/e.md`). That producer
obligation is recorded for A/E in `docs/requests/b.md`. The box oracle cannot certify
unrepresented glyph extents, and a passing box report must not be described as a
proof of complete raster text containment.

At time t, the camera maps every element by the SAME positive similarity
T_t(x)=q(t)(x-c(t))+(W/2,H/2), q(t)>0. An injective map preserves disjoint interiors;
it cannot create a collision between disjoint world-space boxes. The camera needs
no ordering solve per frame. Positive scale, a shared transform, and finite values
are essential assumptions; independent cameras or negative scale are outside this
argument. Camera easing uses one scalar parameter for centre and scale.

Containment is a separate obligation: a similarity can move a box off screen.
Existing `enter < 0` carried elements may leave the viewport during a zoom. Newly
entering elements must remain inside the transformed viewport while visible. The
zoom note enters after the camera stops and is solved inside that final viewport.
Scene fades cannot create spatial occupancy, and normal scenes never overlap in
time. These are the actual scope and preconditions of the existing guarantee.

`checkAll` samples rendered scene times, reports malformed geometry rather than
silently accepting NaN, and returns JSON-compatible `schemaVersion`, `ok`, `fps`,
`frames`, `seconds`, `violations` and `firstViolation`. Its legacy 0.5-pixel tolerance
is diagnostic slack, not a mathematical proof. Motion certification below uses
exact separation comparisons without that tolerance.

## Shared identity without changing the frozen scene contract

`planSceneMorph(from, to, identities, options)` consumes two solved layouts and
returns a separate, JSON-serializable `MotionPlan`. It does not add fields to
`ResolvedScene`, change the parser, or infer semantic identity from scene-local IDs.
For example:

```ts
const identities = [{
  id: 'dns.resolver',
  pairs: [{ from: 'node1', to: 'node1' }, { from: 'label1', to: 'label1' }],
}]
const plan = planSceneMorph(flow, zoom, identities, { duration: 1.5, fps: 60 })
const report = checkMotion(plan, 60)
// drawMotion(ctx, plan, time) consumes the same motionAt(plan, time) as the oracle.
```

A group gives the node and its label one scheduling identity. A shared non-solid
label must have a containing solid member in the same group at both endpoints;
the same affine interpolation then preserves that containment. Each member has a
stable key across keyframes. Matching must be explicit, unique, one-to-one, and
preserve element kind and solidity. Text keeps the same lines, font, weight and
alignment; text replacement belongs in a departure/arrival, not a glyph morph.
Colour/highlight changes take effect at the destination; boxes, font sizes, radii,
line endpoints and paint scale interpolate. Layout objects are copied, not mutated.

The endpoint snapshots are the settled layouts, with each camera baked into
screen-space geometry. Shared solids must be on screen at both endpoints. Unmatched
carried zoom elements keep their existing off-screen exemption while fading in
place. Departures fade first, shared groups move, then arrivals fade in their solved
boxes. A flow → zoom → flow fixture keeps `dns.resolver` through both transitions,
with a highlighted destination node, without editing A's `examples/`.

## Sampled checker, certificate, and fallback

`checkMotion` samples every requested frame, the exact endpoint and every keyframe.
It returns a JSON report with the first observed collision/off-screen event. Sampling
at 60 fps is an executable acceptance test, not a continuous-time proof: a sufficiently
brief collision can lie between samples.

`certifyMotion` checks every adjacent keyframe pair. It requires finite nonnegative
boxes and opacities, fixed member correspondence, positive duration and paint scale,
viewport containment for pinned visible solids, and a common separating direction
for each potentially co-visible solid pair. It is conservative: a safe curved or
axis-changing path may be rejected. There is no arbitrary tolerance for penetration.
`planSceneMorph` returns a path only after both its sample report and certificate pass.
The rejected simultaneous path's first sampled violation and certificate failures
are retained in `rejected` for diagnosis.

If simultaneous motion fails, the planner tries moving one identity group at a time,
choosing only moves whose whole segment is certified. This can find an order such
as moving the rightmost node into free space before its neighbour follows. Greedy
sequencing is incomplete and **is not always safe by itself**. Two nodes swapping
places in a narrow lane block both possible first moves.

The total fallback is therefore `fade-sequenced`: fade the shared groups out in
place, move each group while completely invisible, then reveal them at their solved
destinations. Departures and arrivals remain separate. Every visible stage is a
subset of a valid endpoint layout; hidden relocation occupies no region. Identity
metadata persists, but visible object permanence is interrupted. If continuous
visibility is required, this fallback must instead be reported as unsatisfied and
A must provide a certified route or intermediate solve. We do not claim that a
collision-free continuously visible route always exists.

## Adjacent-keyframe interpolation lemma

Let keyframes k and k+1 give boxes B_i^0=(x_i^0,y_i^0,w_i^0,h_i^0) and B_i^1
for the same finite set of solids. Assume nonnegative dimensions and viewport
containment at both endpoints. For EACH potentially co-visible pair i,j choose
ONE of these directed inequalities, satisfied at BOTH endpoints with gap g≥0:

- x_i+w_i+g ≤ x_j;
- x_j+w_j+g ≤ x_i;
- y_i+h_i+g ≤ y_j;
- y_j+h_j+g ≤ y_i.

Interpolate ALL box coordinates and dimensions with the SAME u in [0,1]:
B_i(u)=(1-u)B_i^0+uB_i^1. Then every box stays in the viewport, and each chosen
directed separation holds throughout the segment. Thus no pair has intersecting
interiors. The conclusion also holds for common easing u=e(t) in [0,1]. It does
not cover independent per-element easing, overshoot, rotation, or nonlinear box
size changes. At opacity zero at both endpoints an item stays invisible throughout
an affine segment; otherwise the certificate conservatively treats it as present.

Proof: for the first inequality, define d^r=x_j^r-x_i^r-w_i^r-g≥0, r∈{0,1}.
Then d(u)=(1-u)d^0+u d^1≥0. The other directions, dimensions, and viewport
halfspaces follow by the same convex-combination argument. Apply this to every
pair and concatenate the certified adjacent segments. A positive common camera
similarity preserves nonintersection, but viewport bounds must still be checked
in screen space. In floating point, producers should solve with a positive gap;
a failed comparison causes rejection, never a corrective nudge.

Solver-native consequence: A can add intermediate Kiwi solves using the SAME
required directed separation inequality for each pair at each adjacent pair of
keyframes. The feasible region for those inequalities is convex, so the straight
segment needs no framewise repair. Changing a pair's separating axis between
segments is valid only through a keyframe satisfying the neighbouring segments'
respective inequalities. B implements the certificate, not modifications to A's solver.

Counterexample excluded by the hypothesis: in one lane, A goes from [0,1] to [2,3]
and B from [2,3] to [0,1], both with y=[0,1]. Endpoints are disjoint, but at u=1/2
both are [1,2]×[0,1]. The left/right ordering reverses; there is no common directed
separation at the endpoints. Tests also cover endpoints separated on different
axes, an event missed by coarse sampling, and independently eased boxes that
collide despite having the same endpoint order.

## Ownership and remaining integration

The runnable example and counterexamples live in `tests/b-motion.test.ts`. They
verify the morph at 60 fps and can render a standalone HTML canvas demo and JSON
reports to a requested temporary directory. A DSL identity syntax, serialized
transition attachment, target timeline scheduling, intermediate solver keyframes,
and production opt-in policy for invisible relocation need agreement with A/D/I.
Requests are recorded in `docs/requests/b.md`; frozen contracts remain untouched.
Slide-in lanes, wipe, and counters are not implemented by this prototype.

## Integration into authoring (workstream J, 2026-09-14)

`src/core/transitions.ts` turns the prototype into a normal feature:

- DSL: `transition: morph | pan | cut [seconds]` on the incoming scene, or a `transitions:` header for all.
- Identity: equal text on flow nodes, grid cards, steps and list items in consecutive scenes; the owning box and the
  icon travel in the same group. Only identities visible at both endpoints are shared; the rest depart or arrive.
- Target endpoint is the next scene at its initial camera (a zoom's own camera move plays afterwards), so a
  flow → zoom morph is the identity and the zoom does the continuity.
- Shared elements of the incoming scene get `enter = -1`; non-shared arrivals are invisible for the whole plan and
  keep their own entrance and speech cue inside the scene.
- `planSceneMorph` certifies; `fade-sequenced` becomes a warning in `explain check` and in `report.html`.
  Any planner error degrades to a cut with a warning. Nothing is nudged.
- `pan` is a rigid common translation of both scenes (safe by construction, no identities needed).
- `src/core/timeline.ts` is the single clock: video frames, the web player, captions and audio offsets all derive
  from it, and scene fades are suppressed on the sides a transition replaces.
- `report.html` per build lists frames checked, each transition's mode, keyframes and certificate, and warnings.

Not done: intermediate solver keyframes for routes the direct/sequenced planner rejects; slide-in lanes and wipes.

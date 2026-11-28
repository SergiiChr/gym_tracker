const RADIUS = 22;
const IMPACT = "21 22";

// Each crack starts partway through the hold and runs from the impact point to the rim.
// The shard between this crack and the next flies out by `flight` (horizontal distance, lift, and turn).
const CRACKS = [
  { start: 0.55, points: ["23 15", "19 8", "22 0"], flight: [18, -32, 68] },
  { start: 0.73, points: ["29 19", "30 13", "39.6 8.8"], flight: [36, -19, -54] },
  { start: 0.79, points: ["29 24", "35 21", "43.2 28"], flight: [34, 10, 70] },
  { start: 0.60, points: ["26 27", "24 35", "31.6 41.8"], flight: [-2, 22, -74] },
  { start: 0.76, points: ["14 26", "13 33", "8.8 39.6"], flight: [-32, 9, 62] },
  { start: 0.68, points: ["14 19", "8 21", "1.2 14.8"], flight: [-30, -20, -60] },
] as const;

const cracks = CRACKS.map(({ start, points }) =>
  `<path class="circle-crack" pathLength="1" d="M${IMPACT}L${points.join(" ")}" style="--crack-start:${start}"/>`,
);

const shards = CRACKS.map(({ points, flight: [x, y, turn] }, i) => {
  const next = CRACKS[(i + 1) % CRACKS.length]!.points;
  const rim = `A${RADIUS} ${RADIUS} 0 0 1 ${next.at(-1)}`;
  const back = next.slice(0, -1).reverse().join(" ");
  return `<path class="circle-shard" d="M${IMPACT}L${points.join(" ")}${rim}L${back}Z"
    style="--shard-x:${x}px;--shard-y:${y}px;--shard-turn:${turn}deg"/>`;
});

export const CIRCLE_POP =
  `<svg class="circle-pop" viewBox="0 0 ${RADIUS * 2} ${RADIUS * 2}" aria-hidden="true">` +
  shards.join("") + cracks.join("") + "</svg>";

const RADIUS = 22;
const IMPACT = "21 22";

// Each crack runs from the impact point to the rim. The shard between this crack and the next flies out in `flight`.
const CRACKS = [
  { points: ["23 15", "19 8", "22 0"], flight: [18, -28, 68] },
  { points: ["29 19", "30 13", "39.6 8.8"], flight: [34, -8, -54] },
  { points: ["29 24", "35 21", "43.2 28"], flight: [31, 20, 70] },
  { points: ["26 27", "24 35", "31.6 41.8"], flight: [-2, 33, -74] },
  { points: ["14 26", "13 33", "8.8 39.6"], flight: [-33, 20, 62] },
  { points: ["14 19", "8 21", "1.2 14.8"], flight: [-27, -21, -60] },
] as const;

const cracks = CRACKS.map(({ points }) =>
  `<path class="circle-crack" pathLength="1" d="M${IMPACT}L${points.join(" ")}"/>`,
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

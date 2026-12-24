// The motion of split-flap tiles. A tile is an SVG <g> with two <text>
// halves, both showing its letter. One moving flap per tile size is drawn
// over whichever tile is turning.

const setLetter = (text, { ch, ink }) => { text.textContent = ch; text.setAttribute('class', `flap-${ink}`); };
export const tileOf = (g) => ({ ch: g.children[0].textContent, ink: g.children[0].getAttribute('class').replace('flap-', '') });

// A lane turns its queued tiles one after another, at most one at a time.
// When the queue is empty it waits `pause` ms, then `refill` gives the next
// turns: { tile, flap, half, ch, ink, ms }, where `half` is half a tile's height.
export function createLane(pause, refill) {
  let queue = [];
  let turn = null;
  let done = 0; // how far the current turn is, 0 to 1
  let wait = pause / 2;

  const land = () => {
    setLetter(turn.tile.children[1], turn);
    turn.flap.setAttribute('visibility', 'hidden');
    turn = null;
  };
  const fold = (el, scale) => {
    const { half } = turn;
    el.setAttribute('transform', `translate(0 ${half}) scale(1 ${Math.max(scale, 0.001).toFixed(3)}) translate(0 ${-half})`);
  };
  const begin = () => {
    turn = queue.shift();
    done = 0;
    const [upper, lower] = turn.flap.children;
    setLetter(upper.lastElementChild, tileOf(turn.tile));
    setLetter(lower.lastElementChild, turn);
    setLetter(turn.tile.children[0], turn);
    turn.flap.setAttribute('transform', turn.tile.getAttribute('transform'));
    turn.flap.setAttribute('visibility', 'visible');
  };

  return {
    step(ms) {
      if (!turn && !queue.length) {
        wait -= ms;
        if (wait > 0) return;
        queue = refill();
        wait = pause;
      }
      if (!turn && queue.length) begin();
      if (!turn) return;
      done += ms / turn.ms;
      const [upper, lower] = turn.flap.children;
      fold(upper, done < 0.5 ? Math.cos(done * Math.PI) : 0);
      fold(lower, done < 0.5 ? 0 : Math.sin((done - 0.5) * Math.PI));
      if (done >= 1) land();
    },
    // Ends mid-turn at the final letters.
    settle() {
      if (turn) land();
      queue.forEach((t) => [...t.tile.children].forEach((half) => setLetter(half, t)));
      queue = [];
    },
  };
}

// Runs lanes until the returned function is called. People who ask their
// device for less motion get a still board.
export function runLanes(lanes) {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let before = 0;
  const tick = (now) => {
    const ms = Math.min(now - before, 50);
    before = now;
    lanes.forEach((lane) => lane.step(ms));
    frame = requestAnimationFrame(tick);
  };
  const apply = () => {
    cancelAnimationFrame(frame);
    if (still.matches) lanes.forEach((lane) => lane.settle());
    else { before = performance.now(); frame = requestAnimationFrame(tick); }
  };
  still.addEventListener('change', apply);
  apply();
  return () => {
    cancelAnimationFrame(frame);
    still.removeEventListener('change', apply);
  };
}

import { memo, useEffect, useRef } from 'react';
import '@fontsource/barlow-condensed/600.css';
import './splitflap.css';
import { createLane, runLanes, tileOf } from './lanes';
import { COLUMNS, FIRST_ROWS, WIDTHS, nextTicket } from './tickets';
import { nameTiles } from './nameTiles';

const SIZES = {
  big: {
    half: 45, x: 30, y: 67, font: 62, ms: 200,
    upper: 'M9 4h42a6 6 0 0 1 6 6v35H3V10a6 6 0 0 1 6-6z', lower: 'M3 45h54v35a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6z',
  },
  small: {
    half: 22.5, x: 17, y: 33.5, font: 33, ms: 130,
    upper: 'M5.5 2h23a4 4 0 0 1 4 4v16.5h-31V6a4 4 0 0 1 4-4z', lower: 'M1.5 22.5h31V39a4 4 0 0 1-4 4h-23a4 4 0 0 1-4-4z',
  },
};

function Defs({ bigX = 0, smallX = 0 }) {
  return (
    <defs>
      {/* Every board repeats these; the ones drawn are the same whichever is found. */}
      <clipPath id="flap-big-upper"><path d="M0 0h60v45H0z" /></clipPath>
      <clipPath id="flap-big-lower"><path d="M0 45h60v45H0z" /></clipPath>
      <clipPath id="flap-small-upper"><path d="M0 0h34v22.5H0z" /></clipPath>
      <clipPath id="flap-small-lower"><path d="M0 22.5h34V45H0z" /></clipPath>
      <pattern id={`flap-big-${bigX}`} x={bigX} width="60" height="90" patternUnits="userSpaceOnUse"><rect x="3" y="4" width="54" height="82" rx="6" className="flap-tile" /></pattern>
      <pattern id={`flap-small-${smallX}`} x={smallX} width="34" height="45" patternUnits="userSpaceOnUse"><rect x="1.5" y="2" width="31" height="41" rx="4" className="flap-tile" /></pattern>
    </defs>
  );
}

function Half({ size, part, children, ink }) {
  return <text x={SIZES[size].x} y={SIZES[size].y} fontSize={SIZES[size].font} clipPath={`url(#flap-${size}-${part})`} className={`flap-${ink}`}>{children}</text>;
}

function Tile({ size = 'big', x, y, ch, ink, ...rest }) {
  return (
    <g transform={`translate(${x} ${y})`} data-size={size} {...rest}>
      <Half size={size} part="upper" ink={ink}>{ch}</Half>
      <Half size={size} part="lower" ink={ink}>{ch}</Half>
    </g>
  );
}

function Flap({ size = 'big' }) {
  return (
    <g data-flap={size} visibility="hidden">
      <g><path d={SIZES[size].upper} className="flap-turning" /><Half size={size} part="upper" ink="dim" /></g>
      <g><path d={SIZES[size].lower} className="flap-turning" /><Half size={size} part="lower" ink="dim" /></g>
    </g>
  );
}

const turn = (svg, tile, ch, ink, ms) => {
  const { size } = tile.dataset;
  return { tile, flap: svg.querySelector(`[data-flap=${size}]`), half: SIZES[size].half, ch, ink, ms: ms || SIZES[size].ms };
};

// The turns that make a row's field say `text`: only the letters that differ.
function turnsTo(svg, row, field, text, ink, ms) {
  return [...text.padEnd(WIDTHS[field])].flatMap((ch, i) => {
    const tile = svg.querySelector(`[data-tile="${row}-${COLUMNS[field] + i}"]`);
    const now = tileOf(tile);
    return now.ch === ch && (ch === ' ' || now.ink === ink) ? [] : [turn(svg, tile, ch, ink, ms)];
  });
}

function ticketLane(svg) {
  const rows = [...FIRST_ROWS];
  let last = -1;
  return createLane(700, () => {
    let index;
    do { index = Math.floor(Math.random() * rows.length); } while (index === last);
    last = index;
    const next = nextTicket(rows, index);
    rows[index] = next;
    return [
      ...turnsTo(svg, index, 'number', String(next.number), 'dim', 110),
      ...turnsTo(svg, index, 'subject', next.subject, 'dim', 110),
      ...turnsTo(svg, index, 'status', next.status, next.status.toLowerCase()),
    ];
  });
}

// The name keeps its letters; each sweep moves it to the next status color.
const NAME_INKS = ['name-open', 'name-waiting', 'name-closed'];
function nameLane(svg) {
  let sweep = 0;
  return createLane(1600, () => {
    if (!svg.getClientRects().length) return []; // the layout not in use
    sweep += 1;
    return [...svg.querySelectorAll('[data-size]')].map((tile) => turn(svg, tile, tileOf(tile).ch, NAME_INKS[sweep % NAME_INKS.length]));
  });
}

function NameRow({ name, tagline, narrow }) {
  const tiles = nameTiles(name, tagline, narrow);
  const bigCount = tiles.filter((t) => t.size === 'big').length;
  const smallStart = narrow ? 0 : (tiles.find((t) => t.size === 'small')?.x ?? 1440) - (bigCount ? 60 : 12);
  const [bigX, smallX] = narrow ? [9, 17] : [0, 12];
  return (
    <svg data-name viewBox={narrow ? '0 0 918 180' : '0 0 1440 90'} className={`flap-board absolute bottom-0 left-0 w-full ${narrow ? 'flap-narrow' : 'flap-wide'}`}>
      <Defs bigX={bigX} smallX={smallX} />
      {narrow ? (
        <>
          <rect width="918" height="90" fill={`url(#flap-big-${bigX})`} />
          <rect y="90" width="918" height="90" fill={`url(#flap-small-${smallX})`} />
        </>
      ) : (
        <>
          <rect width={smallStart} height="90" fill={`url(#flap-big-${bigX})`} />
          <rect x={smallStart} width={1440 - smallStart} height="90" fill={`url(#flap-small-${smallX})`} />
        </>
      )}
      {tiles.map((t) => <Tile key={`${t.x}-${t.y}`} {...t} ink={NAME_INKS[0]} />)}
      <Flap size="big" />
      <Flap size="small" />
      <path className="flap-hinge" strokeWidth={narrow ? 2 : 1.5} d={narrow ? 'M0 45H918M0 112.5H918M0 157.5H918' : `M0 45H${smallStart}M${smallStart} 22.5H1440M${smallStart} 67.5H1440`} />
    </svg>
  );
}

// The sign-in page's background: a split-flap departures board of made-up
// tickets, with the app's name along the bottom. Decoration only, so it is
// hidden from screen readers and never takes a click.
function SignInBoard({ name, tagline }) {
  const root = useRef(null);
  useEffect(() => {
    const [board, ...names] = root.current.querySelectorAll('svg');
    return runLanes([ticketLane(board), ...names.map(nameLane)]);
  }, []);

  return (
    <div ref={root} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice" className="flap-board absolute inset-0 h-full w-full">
        <Defs />
        <rect width="1440" height="900" fill="url(#flap-big-0)" />
        {FIRST_ROWS.flatMap((row, r) => Object.keys(COLUMNS).flatMap((field) => (
          [...String(row[field]).padEnd(WIDTHS[field])].map((ch, i) => {
            const c = COLUMNS[field] + i;
            return <Tile key={`${r}-${c}`} data-tile={`${r}-${c}`} x={c * 60} y={r * 90} ch={ch} ink={field === 'status' ? row.status.toLowerCase() : 'dim'} />;
          })
        )))}
        <Flap />
        <path className="flap-hinge" strokeWidth="3" d={Array.from({ length: 10 }, (_, r) => `M0 ${r * 90 + 45}H1440`).join('')} />
      </svg>
      <NameRow name={name} tagline={tagline} />
      <NameRow name={name} tagline={tagline} narrow />
    </div>
  );
}

// The motion changes the drawn letters itself, so React draws them once: a
// new name (settings just loaded) starts a new board.
const Board = memo(SignInBoard);
export default function KeyedSignInBoard({ name, tagline }) {
  return <Board key={`${name}\n${tagline}`} name={name} tagline={tagline} />;
}

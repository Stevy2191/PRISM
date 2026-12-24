const MAX_BIG = 12;
const TILE = 60;
const SMALL = 34;

// Up to two lines of at most `width` letters, as even as they get. What
// doesn't fit is left out, by whole words.
export function twoLines(text, width) {
  const words = text.split(/\s+/).filter(Boolean);
  for (let count = words.length; count > 0; count -= 1) {
    let best = null;
    for (let split = 1; split <= count; split += 1) {
      const lines = [words.slice(0, split).join(' '), words.slice(split, count).join(' ')];
      const longest = Math.max(lines[0].length, lines[1].length);
      if (longest <= width && (!best || longest < best.longest)) best = { lines, longest };
    }
    if (best) return best.lines;
  }
  return ['', ''];
}

const letters = (text, size, x, y) => [...text].map((ch, i) => ({ ch, size, x: x + i * (size === 'big' ? TILE : SMALL), y })).filter((t) => t.ch !== ' ');

// The board's bottom row: the app's name in large tiles and its tagline in
// small ones, beside it on a wide screen and below it on a narrow one. A name
// too long for large tiles takes the first small line.
export function nameTiles(name, tagline, narrow) {
  const big = name.toUpperCase();
  const small = tagline.toUpperCase();
  const start = big.length <= MAX_BIG ? (big.length + 2) * TILE : 12;
  if (narrow) {
    const lines = big.length <= MAX_BIG ? twoLines(small, 26) : twoLines(big, 26);
    return [...(big.length <= MAX_BIG ? letters(big, 'big', 9, 0) : []), ...lines.flatMap((line, i) => letters(line, 'small', 17, 90 + i * 45))];
  }
  const width = Math.floor((1440 - start) / SMALL);
  const lines = big.length <= MAX_BIG ? twoLines(small, width) : [big.slice(0, width), twoLines(small, width).join(' ').trim().slice(0, width)];
  return [...(big.length <= MAX_BIG ? letters(big, 'big', 0, 0) : []), ...lines.flatMap((line, i) => letters(line, 'small', start, i * 45))];
}

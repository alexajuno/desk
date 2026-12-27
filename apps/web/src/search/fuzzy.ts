const SCORE_MATCH = 16;
const SCORE_GAP_START = -3;
const SCORE_GAP_EXTENSION = -1;
const BONUS_BOUNDARY = SCORE_MATCH / 2;
const BONUS_NON_WORD = SCORE_MATCH / 2;
const BONUS_CAMEL_123 = BONUS_BOUNDARY + SCORE_GAP_EXTENSION;
const BONUS_CONSECUTIVE = -(SCORE_GAP_START + SCORE_GAP_EXTENSION);
const BONUS_FIRST_CHAR_MULTIPLIER = 2;
const BONUS_BOUNDARY_WHITE = BONUS_BOUNDARY + 2;
const BONUS_BOUNDARY_DELIMITER = BONUS_BOUNDARY + 1;

const WHITE = 0, NON_WORD = 1, DELIMITER = 2, LOWER = 3, UPPER = 4, LETTER = 5, NUMBER = 6;

function classOf(ch: string) {
  if (/\s/u.test(ch)) return WHITE;
  if ("/,:;|".includes(ch)) return DELIMITER;
  if (/\p{Ll}/u.test(ch)) return LOWER;
  if (/\p{Lu}/u.test(ch)) return UPPER;
  if (/\p{N}/u.test(ch)) return NUMBER;
  if (/\p{L}/u.test(ch)) return LETTER;
  return NON_WORD;
}

function bonusFor(prev: number, cls: number) {
  if (cls >= NON_WORD) {
    if (prev === WHITE) return BONUS_BOUNDARY_WHITE;
    if (prev === DELIMITER) return BONUS_BOUNDARY_DELIMITER;
    if (prev === NON_WORD) return BONUS_BOUNDARY;
  }
  if ((prev === LOWER && cls === UPPER) || (prev !== NUMBER && cls === NUMBER)) return BONUS_CAMEL_123;
  if (cls === NON_WORD || cls === DELIMITER) return BONUS_NON_WORD;
  if (cls === WHITE) return BONUS_BOUNDARY_WHITE;
  return 0;
}

const base = (ch: string) => ch.normalize("NFD")[0].toLowerCase();

export interface Match { score: number; positions: number[] }

export function fuzzy(query: string, text: string): Match | null {
  const p = Array.from(query, base), chars = Array.from(text), T = chars.map(base);
  const M = p.length, N = chars.length;
  if (M === 0) return { score: 0, positions: [] };
  if (M > N) return null;

  const B: number[] = [];
  let prevClass = WHITE;
  for (const ch of chars) {
    const cls = classOf(ch);
    B.push(bonusFor(prevClass, cls));
    prevClass = cls;
  }

  const F: number[] = [];
  for (let j = 0, i = 0; j < N && i < M; j++) if (T[j] === p[i]) F[i++] = j;
  if (F.length < M) return null;

  const H: number[][] = [], C: number[][] = [], fromMatch: boolean[][] = [];
  for (let i = 0; i < M; i++) {
    H.push(new Array<number>(N).fill(0));
    C.push(new Array<number>(N).fill(0));
    fromMatch.push(new Array<boolean>(N).fill(false));
    let inGap = false;
    for (let j = F[i]; j < N; j++) {
      const left = j > F[i] ? H[i][j - 1] : 0;
      const s2: number = left + (inGap ? SCORE_GAP_EXTENSION : SCORE_GAP_START);
      let s1: number = 0, consecutive = 0;
      if (T[j] === p[i]) {
        if (i === 0) {
          s1 = SCORE_MATCH + B[j] * BONUS_FIRST_CHAR_MULTIPLIER;
          consecutive = 1;
        } else {
          s1 = H[i - 1][j - 1] + SCORE_MATCH;
          let b = B[j];
          consecutive = C[i - 1][j - 1] + 1;
          if (consecutive > 1) {
            const fb = B[j - consecutive + 1];
            if (b >= BONUS_BOUNDARY && b > fb) consecutive = 1;
            else b = Math.max(b, BONUS_CONSECUTIVE, fb);
          }
          if (s1 + b < s2) {
            s1 += B[j];
            consecutive = 0;
          } else s1 += b;
        }
      }
      C[i][j] = consecutive;
      fromMatch[i][j] = T[j] === p[i] && s1 >= s2;
      inGap = s1 < s2;
      H[i][j] = Math.max(s1, s2, 0);
    }
  }

  let best = -1, end = -1;
  for (let j = F[M - 1]; j < N; j++)
    if (T[j] === p[M - 1] && fromMatch[M - 1][j] && H[M - 1][j] > best) { best = H[M - 1][j]; end = j; }

  const positions: number[] = [];
  for (let i = M - 1, j = end; i >= 0; j--) {
    if (fromMatch[i][j]) { positions.push(j); i--; }
  }
  return { score: best, positions: positions.reverse() };
}

const startsWord = (text: string, at: number) => at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1]);

const close = (text: string, { positions }: Match) =>
  positions.every((at, i) => startsWord(text, at) || (i > 0 && at - positions[i - 1] <= 2));

export function scoreWords(words: string[], name: string, also: (word: string) => boolean, loose: boolean): Match | null {
  let score = 0;
  const positions: number[] = [];
  for (const word of words) {
    const at = name.toLowerCase().indexOf(word.toLowerCase());
    const found = fuzzy(word, name);
    if (found && (loose || at >= 0 || close(name, found))) {
      score += found.score;
      positions.push(...found.positions);
    } else if (also(word)) score += (word.length * SCORE_MATCH) / 2;
    else return null;
  }
  return { score, positions };
}

export const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&#34;").replace(/'/g, "&#39;");

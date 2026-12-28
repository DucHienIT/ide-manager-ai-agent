// The Vietnamese lunar date of a day. Months begin on the day of the new moon in Hanoi (UTC+7). The
// month with the winter solstice is the 11th. If 13 months fit between two of those, the first one
// in which the sun enters no new sign repeats the number before it. The positions of sun and moon
// follow the short series in Jean Meeus, "Astronomical Algorithms" (chapters 25 and 49).

const HANOI = 7 / 24;
const sin = degrees => Math.sin((degrees * Math.PI) / 180);

/** A day as a number that goes up by one every midnight (the Julian day number at noon). */
const dayNumber = (year, month, day) => Math.round(Date.UTC(year, month - 1, day) / 86_400_000) + 2_440_588;

/** The day in Hanoi on which the k-th new moon since January 2000 falls. */
function newMoon(k) {
  const T = k / 1236.85;
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const M = 2.5534 + 29.1053567 * k - 0.0000014 * T * T;
  const m = 201.5643 + 385.81693528 * k + 0.0107582 * T * T;
  const F = 160.7108 + 390.67050284 * k - 0.0016118 * T * T;
  const node = 124.7746 - 1.56375588 * k + 0.0020672 * T * T;
  const time =
    2_451_550.09766 + 29.530588861 * k + 0.00015437 * T * T -
    0.4072 * sin(m) + 0.17241 * E * sin(M) + 0.01608 * sin(2 * m) + 0.01039 * sin(2 * F) +
    0.00739 * E * sin(m - M) - 0.00514 * E * sin(m + M) + 0.00208 * E * E * sin(2 * M) -
    0.00111 * sin(m - 2 * F) - 0.00057 * sin(m + 2 * F) + 0.00056 * E * sin(2 * m + M) -
    0.00042 * sin(3 * m) + 0.00042 * E * sin(M + 2 * F) + 0.00038 * E * sin(M - 2 * F) -
    0.00024 * E * sin(2 * m - M) - 0.00017 * sin(node);
  // The series is in the even time of astronomy, by now about 70 seconds ahead of clocks.
  return Math.floor(time - 0.0008 + 0.5 + HANOI);
}

/** Which twelfth of its yearly path the sun is in when a day begins in Hanoi: 0 from the March equinox on, 9 from the winter solstice on. */
function sunSign(day) {
  const T = (day - 0.5 - HANOI - 2_451_545) / 36_525;
  const M = 357.52911 + 35_999.05029 * T;
  const centre = (1.914602 - 0.004817 * T) * sin(M) + 0.019993 * sin(2 * M) + 0.000289 * sin(3 * M);
  const longitude = 280.46646 + 36_000.76983 * T + centre - 0.00569 - 0.00478 * sin(125.04 - 1934.136 * T);
  return Math.floor((((longitude % 360) + 360) % 360) / 30);
}

/** The month that a day is in, as the number of its new moon. */
function monthOf(day) {
  let k = Math.floor((day - 2_451_550) / 29.530588861);
  while (newMoon(k + 1) <= day) k++;
  while (newMoon(k) > day) k--;
  return k;
}

function monthOfSolstice(year) {
  let day = dayNumber(year, 12, 19);
  while (sunSign(day + 1) !== 9) day++;
  return monthOf(day);
}

/** Takes the date in the usual calendar; `leap` is true for a month that repeats the number before it. */
export function lunarDate(year, month, day) {
  const today = dayNumber(year, month, day);
  const wanted = monthOf(today);
  let first = monthOfSolstice(year);
  let next = year + 1;
  if (wanted < first) {
    first = monthOfSolstice(year - 1);
    next = year;
  }
  const withLeap = monthOfSolstice(next) - first === 13;
  let number = 11;
  let leap = false;
  let hadLeap = false;
  let lunarYear = next - 1;
  for (let k = first + 1; k <= wanted; k++) {
    leap = withLeap && !hadLeap && sunSign(newMoon(k)) === sunSign(newMoon(k + 1));
    if (leap) {
      hadLeap = true;
      continue;
    }
    number = (number % 12) + 1;
    if (number === 1) lunarYear = next;
  }
  return { day: today - newMoon(wanted) + 1, month: number, year: lunarYear, leap };
}

/** The year's name in the cycle of sixty, and its animal in English. */
const STEMS = ['Canh', 'Tân', 'Nhâm', 'Quý', 'Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ'];
const BRANCHES = ['Thân', 'Dậu', 'Tuất', 'Hợi', 'Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi'];
const ANIMALS = ['Monkey', 'Rooster', 'Dog', 'Pig', 'Rat', 'Buffalo', 'Tiger', 'Cat', 'Dragon', 'Snake', 'Horse', 'Goat'];
export const yearName = year => ({ vi: `${STEMS[year % 10]} ${BRANCHES[year % 12]}`, en: ANIMALS[year % 12] });

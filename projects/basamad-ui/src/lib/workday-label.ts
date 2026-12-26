/**
 * برچسب‌های روز کاری از روی زمان‌هایی که سرور برمی‌گرداند (periodStart/periodEnd و from/to ِ هر ستون).
 * مرز روز کاری «زمان اعلام جابجايي» ِ کارخانه است و سرور (WorkdayShift ِ BL) همان را در این زمان‌ها می‌گذارد؛
 * پس ساعت را از خود متن می‌خوانیم، نه ۱۷ ِ ثابت.
 * قرارداد سرور: مرز بعدازظهر (ساعت ۱۲ به بعد) = روز کاری به نامِ روزِ پایانش؛ مرز صبح = به نامِ روزِ شروعش.
 */

const faTime = new Intl.NumberFormat('fa-IR', { minimumIntegerDigits: 2, useGrouping: false });
const faHour = new Intl.NumberFormat('fa-IR', { useGrouping: false });

function parts(text: string): { y: number; m: number; d: number; hh: number; mm: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(text || '');
  if (!m) return null;
  return { y: +m[1], m: +m[2], d: +m[3], hh: m[4] === undefined ? 17 : +m[4], mm: m[5] === undefined ? 0 : +m[5] };
}

function day(y: number, m: number, d: number): string {
  const date = new Date(y, m - 1, d, 12);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** تاریخ (yyyy-MM-dd) ِ روز کاری‌ای که در این لحظه شروع می‌شود. */
export function workdayStartingAt(text: string): string {
  const p = parts(text);
  if (!p) return text;
  return day(p.y, p.m, p.d + (p.hh >= 12 ? 1 : 0));
}

/** تاریخ (yyyy-MM-dd) ِ روز کاری‌ای که در این لحظه تمام می‌شود. */
export function workdayEndingAt(text: string): string {
  const p = parts(text);
  if (!p) return text;
  return day(p.y, p.m, p.d - (p.hh >= 12 ? 0 : 1));
}

/** ساعت مرز به فارسی: «۱۸» یا «۱۸:۳۰». */
export function workdayHour(text: string): string {
  const p = parts(text);
  if (!p) return '';
  return p.mm ? `${faHour.format(p.hh)}:${faTime.format(p.mm)}` : faHour.format(p.hh);
}

/** ساعت و دقیقه‌ی مرز به فارسی: «۱۸:۰۰». */
export function workdayClock(text: string): string {
  const p = parts(text);
  if (!p) return '';
  return `${faTime.format(p.hh)}:${faTime.format(p.mm)}`;
}

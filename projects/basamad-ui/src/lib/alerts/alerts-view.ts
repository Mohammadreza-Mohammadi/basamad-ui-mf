import { faDigits } from '../tickets/ticket-api';

/** پاسخ ِ متد BL ِ GetActiveAlerts (کد منطق بسامد، ‎#region Alerts). متن‌ها این‌جا ساخته می‌شوند. */
export type KilnLinkState = 'ok' | 'late' | 'off' | 'catchup';
export type AlertKind = 'transmitter' | 'thermocouple' | 'valve' | 'feedback' | 'master';

export interface AlertKilnDto {
  id: string;
  typeId: string;
  number: number;
  factory: string;
  state: KilnLinkState;
  silentMinutes: number | null;
  plcOff: boolean;
}

export interface AlertDto {
  kilnId: string;
  kind: AlertKind;
  number: number;
  node: number;
  active: boolean;
  /** فعال: چند دقیقه است باز است؛ تکراری: آخرین بار چند دقیقه پیش بود. */
  minutes: number;
  /** تعداد دفعه‌ها در ۲۴ ساعت گذشته */
  episodes: number;
}

export interface AlertsDto {
  allFactories: boolean;
  kilns: AlertKilnDto[];
  alerts: AlertDto[];
}

export interface KilnRowVm {
  kiln: AlertKilnDto;
  title: string;
  status: string;
  tone: 'ok' | 'warn' | 'error';
}

export interface AlertRowVm {
  key: string;
  kiln: AlertKilnDto;
  title: string;
  detail: string;
}

export interface AlertsVm {
  headline: string;
  calm: boolean;
  kilns: KilnRowVm[];
  active: AlertRowVm[];
  recurring: AlertRowVm[];
}

/** از این تعداد به بعد، هشدارهای هم‌نوع ِ یک کوره یک ردیف می‌شوند. */
export const GROUP_FROM = 4;

const SINGLE: Record<AlertKind, (n: string) => string> = {
  transmitter: (n) => `ترنسمیتر نود ${n} قطع است`,
  thermocouple: (n) => `ترموکوپل نود ${n} شکسته است`,
  valve: (n) => `شیر ${n} قطع است`,
  feedback: (n) => `شیر ${n} طبق فرمان باز و بسته نمی‌شود`,
  master: (n) => `مستر ${n} قطع است`
};
const PLURAL: Record<AlertKind, (count: string) => string> = {
  transmitter: (c) => `${c} ترنسمیتر قطع است`,
  thermocouple: (c) => `${c} ترموکوپل شکسته است`,
  valve: (c) => `${c} شیر قطع است`,
  feedback: (c) => `${c} شیر طبق فرمان باز و بسته نمی‌شود`,
  master: (c) => `${c} مستر قطع است`
};

/** «۲۵ دقیقه»، «۳ ساعت»، «۲ روز» */
export function durationText(minutes: number): string {
  if (minutes < 60) {
    return `${faDigits(Math.max(1, Math.round(minutes)))} دقیقه`;
  }
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${faDigits(hours)} ساعت` : `${faDigits(Math.round(hours / 24))} روز`;
}

/** پلتفرم ممکن است long را رشته بفرستد. */
export function normalizeAlerts(raw: any): AlertsDto {
  return {
    allFactories: !!raw?.allFactories,
    kilns: (raw?.kilns ?? []).map((k: any) => ({
      ...k,
      number: Number(k.number),
      silentMinutes: k.silentMinutes === null || k.silentMinutes === undefined ? null : Number(k.silentMinutes)
    })),
    alerts: (raw?.alerts ?? []).map((a: any) => ({
      ...a,
      number: Number(a.number),
      node: Number(a.node),
      minutes: Number(a.minutes),
      episodes: Number(a.episodes)
    }))
  };
}

function kilnTitle(kiln: AlertKilnDto, withFactory: boolean): string {
  const title = `کوره ${faDigits(kiln.number)}`;
  return withFactory && kiln.factory ? `${kiln.factory} · ${title}` : title;
}

function kilnRow(kiln: AlertKilnDto, withFactory: boolean): KilnRowVm {
  const title = kilnTitle(kiln, withFactory);
  if (kiln.state === 'ok') {
    return { kiln, title, status: 'وصل', tone: 'ok' };
  }
  if (kiln.state === 'catchup') {
    return { kiln, title, status: 'وصل؛ در حال دریافت داده‌های عقب‌مانده', tone: 'warn' };
  }
  const silent = kiln.silentMinutes === null ? 'هنوز داده‌ای نیامده' : `${durationText(kiln.silentMinutes)} بدون داده`;
  return {
    kiln,
    title,
    status: kiln.plcOff ? `${silent}؛ PLC قطع است` : silent,
    tone: kiln.state === 'late' ? 'warn' : 'error'
  };
}

function alertDetail(alerts: AlertDto[], kiln: AlertKilnDto, withFactory: boolean): string {
  const parts = [kilnTitle(kiln, withFactory)];
  const [a] = alerts;
  if (alerts.length > 1) {
    const nodes = alerts.map((x) => x.node || x.number).sort((x, y) => x - y);
    parts.push(`${a.kind === 'master' ? 'شماره‌های' : 'نودهای'} ${nodes.map(faDigits).join('، ')}`);
  } else if (a.kind === 'valve' || a.kind === 'feedback') {
    parts.push(`نود ${faDigits(a.node)}`);
  }
  const longest = Math.max(...alerts.map((x) => x.minutes));
  if (a.active) {
    parts.push(`از ${durationText(longest)} پیش`);
    if (alerts.length === 1 && a.episodes > 1) {
      parts.push(`${faDigits(a.episodes)} بار در ۲۴ ساعت`);
    }
  } else {
    parts.push(`${faDigits(alerts.reduce((sum, x) => sum + x.episodes, 0))} بار در ۲۴ ساعت`);
    parts.push(`آخرین بار ${durationText(Math.min(...alerts.map((x) => x.minutes)))} پیش`);
  }
  return parts.join(' · ');
}

function alertRows(alerts: AlertDto[], kilns: Map<string, AlertKilnDto>, withFactory: boolean): AlertRowVm[] {
  const groups = new Map<string, AlertDto[]>();
  for (const alert of alerts) {
    const key = `${alert.kilnId}|${alert.kind}`;
    groups.set(key, [...(groups.get(key) ?? []), alert]);
  }
  const rows: AlertRowVm[] = [];
  for (const [key, group] of groups) {
    const kiln = kilns.get(group[0].kilnId);
    if (!kiln || !SINGLE[group[0].kind]) {
      continue;
    }
    if (group.length >= GROUP_FROM) {
      rows.push({
        key,
        kiln,
        title: PLURAL[group[0].kind](faDigits(group.length)),
        detail: alertDetail(group, kiln, withFactory)
      });
      continue;
    }
    for (const alert of group) {
      rows.push({
        key: `${key}|${alert.number}`,
        kiln,
        title: SINGLE[alert.kind](faDigits(alert.number)),
        detail: alertDetail([alert], kiln, withFactory)
      });
    }
  }
  return rows;
}

export function buildAlertsView(dto: AlertsDto): AlertsVm {
  const byId = new Map(dto.kilns.map((k) => [k.id, k] as const));
  const kilns = dto.kilns.map((k) => kilnRow(k, dto.allFactories));
  const active = alertRows(dto.alerts.filter((a) => a.active), byId, dto.allFactories);
  const recurring = alertRows(dto.alerts.filter((a) => !a.active), byId, dto.allFactories);
  const problems = kilns.filter((k) => k.tone === 'error').length + active.length;
  const calm = problems === 0;
  let headline = `${faDigits(problems)} مورد نیاز به بررسی دارد`;
  if (!kilns.length) {
    headline = 'کوره‌ی فعالی تعریف نشده است';
  } else if (calm) {
    headline = recurring.length || kilns.some((k) => k.tone === 'warn') ? 'الان هشدار فعالی نیست' : 'همه‌چیز عادی است';
  }
  return { headline, calm, kilns, active, recurring };
}

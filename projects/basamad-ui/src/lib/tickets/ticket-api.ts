import { PortalService } from 'barsa-novin-ray-core';

/**
 * کلاینت ِ متدهای BL ِ «#region Ticketing» در کد منطق بسامد (RunBlMethodAsync). هر متد رشته‌ی JSON برمی‌گرداند؛
 * شناسه‌ها رمزشده‌اند و همان‌طور به متد بعدی برمی‌گردند (پلتفرم پارامتر long را خودش رمزگشایی می‌کند).
 */

export type TicketStatusKey = 'open' | 'review' | 'waiting' | 'closed';
export type TicketScope = 'mine' | 'queue';
export type TicketState = 'open' | 'closed';
export type TicketAction = 'close' | 'reopen' | 'take';

export interface TicketStatus {
  key: TicketStatusKey;
  id: string;
  title: string;
  /** رنگ ِ «وضعيت تيكت»: 1 اطلاع، 2 هشدار، 3 خطا، 4 موفق. */
  color: number;
}

export interface TicketOption {
  value: number;
  title: string;
}

/** مقدار ِ فیلد شمارشی ِ «دسته» (نه شناسه‌ی رکورد). */
export interface TicketCategory {
  value: number;
  title: string;
}

export interface TicketInit {
  isSupport: boolean;
  statuses: TicketStatus[];
  priorities: TicketOption[];
  categories: TicketCategory[];
}

export interface TicketSummary {
  id: string;
  number: string;
  subject: string;
  status: TicketStatusKey;
  priority: number;
  category: string;
  assignee: string;
  creator: string;
  mine: boolean;
  createdAt: string | null;
  lastActivity: string | null;
  /** نوبت کاربر جاری است (ثبت‌کننده: منتظر پاسخ او؛ پشتیبانی: باز یا در حال بررسی). */
  needsMe: boolean;
}

export interface TicketReply {
  id: string;
  text: string;
  createdAt: string | null;
  author: string;
  mine: boolean;
  fromSupport: boolean;
}

export interface TicketDetail {
  ticket: TicketSummary;
  description: string;
  replies: TicketReply[];
  can: { reply: boolean; close: boolean; reopen: boolean; take: boolean };
}

export interface TicketCounts {
  open: number;
  waiting: number;
  isSupport: boolean;
  queue: number;
  unassigned: number;
  /** فقط پشتیبانی: آدرس ِ صفحه‌ی تیکت‌ها در میزکار. */
  pageRoute?: string | null;
}

export interface NewTicket {
  subject: string;
  description: string;
  priority: number;
  /** مقدار ِ «دسته»؛ 0 یعنی بدون دسته. */
  category: number;
}

export class TicketApi {
  constructor(private readonly _portal: PortalService) {}

  init(): Promise<TicketInit> {
    return this._call<TicketInit>('Ticket_Init', []);
  }

  list(scope: TicketScope, state: TicketState): Promise<TicketSummary[]> {
    return this._call<{ items: TicketSummary[] }>('Ticket_List', [scope, state]).then((r) => r.items ?? []);
  }

  get(id: string): Promise<TicketDetail> {
    return this._call<TicketDetail>('Ticket_Get', [id]);
  }

  create(t: NewTicket): Promise<TicketSummary> {
    return this._call<{ ticket: TicketSummary }>('Ticket_Create', [t.subject, t.description, t.priority, t.category || 0]).then(
      (r) => r.ticket
    );
  }

  reply(id: string, text: string): Promise<TicketDetail> {
    return this._call<TicketDetail>('Ticket_Reply', [id, text]);
  }

  action(id: string, action: TicketAction): Promise<TicketDetail> {
    return this._call<TicketDetail>('Ticket_Action', [id, action]);
  }

  counts(): Promise<TicketCounts> {
    return this._call<TicketCounts>('Ticket_Counts', []);
  }

  private async _call<T>(method: string, args: unknown[]): Promise<T> {
    let raw: unknown;
    try {
      raw = await this._portal.RunBlMethodAsync<string>(method, args as any[]);
    } catch (err) {
      throw new Error(ticketErrorMessage(err));
    }
    const data = (typeof raw === 'string' ? JSON.parse(raw) : raw) as any;
    // خطای کاربری ِ سرور به‌صورت {"error": "…"} می‌آید (متن استثنا را پلتفرم پنهان می‌کند)
    if (data && typeof data.error === 'string') {
      throw new Error(data.error);
    }
    return normalizeNumbers(data) as T;
  }
}

/** پلتفرم long را رشته می‌فرستد ("2")؛ این کلیدها عددی‌اند. */
const NUMERIC_KEYS = new Set(['priority', 'value', 'color', 'open', 'waiting', 'queue', 'unassigned']);
function normalizeNumbers(v: any): any {
  if (Array.isArray(v)) {
    return v.map(normalizeNumbers);
  }
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) {
      v[k] = NUMERIC_KEYS.has(k) && typeof v[k] === 'string' && v[k] !== '' && !isNaN(+v[k]) ? +v[k] : normalizeNumbers(v[k]);
    }
  }
  return v;
}

/** متن خطا از هر شکلی که FailFn یا سرور بدهد؛ کُد ِ «CODE:…» ِ پلتفرم پیام کاربر نیست. */
export function ticketErrorMessage(err: unknown): string {
  const e = err as any;
  const text: string =
    (typeof e === 'string' && e) || e?.message || e?.Message || e?.ExceptionMessage || e?.Exception?.Message || '';
  return text.trim() && !/^CODE:/.test(text.trim()) ? text.trim() : 'ارتباط با سرور ناموفق بود. دوباره تلاش کنید.';
}

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
export function faDigits(text: string | number): string {
  return String(text).replace(/\d/g, (d) => PERSIAN_DIGITS[+d]);
}

/** «۵ دقیقه پیش»، «دیروز»، یا تاریخ شمسی کوتاه. */
export function relativeTime(iso: string | null, now = Date.now()): string {
  if (!iso) {
    return '';
  }
  const t = new Date(iso).getTime();
  if (isNaN(t)) {
    return '';
  }
  const minutes = Math.round((now - t) / 60000);
  if (minutes < 1) {
    return 'همین حالا';
  }
  if (minutes < 60) {
    return `${faDigits(minutes)} دقیقه پیش`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${faDigits(hours)} ساعت پیش`;
  }
  const days = Math.round(hours / 24);
  if (days === 1) {
    return 'دیروز';
  }
  if (days < 7) {
    return `${faDigits(days)} روز پیش`;
  }
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric' }).format(t);
}

export function clockTime(iso: string | null): string {
  if (!iso) {
    return '';
  }
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? ''
    : new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
}

export const STATUS_TITLES: Record<TicketStatusKey, string> = {
  open: 'باز',
  review: 'در حال بررسی',
  waiting: 'منتظر پاسخ شما',
  closed: 'بسته شده'
};

export const PRIORITY_TITLES: Record<number, string> = { 1: 'کم', 2: 'معمولی', 3: 'فوری' };

/** مسیر صفحه‌ی تیکت‌ها در پورتال. */
export const DEFAULT_TICKETS_PAGE_ROUTE = '/home/tickets';

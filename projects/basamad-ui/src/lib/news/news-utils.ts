import { BarsaApi, getImagePath, MetaobjectDataModel, MoReportValuePipe } from 'barsa-novin-ray-core';

/** یک خبر آماده‌ی نمایش؛ از ردیف گزارش «خبر» ساخته می‌شود. */
export interface NewsItem {
  id: string;
  title: string;
  brief: string;
  date: string;
  author: string;
  pictureFileId: string | null;
  /** لینک ویدیو (آپارات) دارد؛ روی تصویر نشان پخش می‌آید. ویدیو خودش در فرم «نمايش خبر» پخش می‌شود. */
  hasVideo: boolean;
  /** خبر در هفت روز اخیر منتشر شده؛ نشان «تازه» فقط برای این‌ها. */
  isRecent: boolean;
  mo: MetaobjectDataModel;
}

const RECENT_NEWS_DAYS = 7;

/** زمان خام خبر (ISO یا Date) ⇒ آیا در RECENT_NEWS_DAYS روز اخیر است. */
function isRecentDate(value: unknown): boolean {
  const date = value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null;
  if (!date || isNaN(date.getTime())) {
    return false;
  }
  return Date.now() - date.getTime() <= RECENT_NEWS_DAYS * 24 * 60 * 60 * 1000;
}

/** نمایی که خبر با آن باز می‌شود؛ فرمان «مشاهده خبر» ِ سرور نمای ناموجود «نماي مشاهده خبر» را صدا می‌زند. */
export const DEFAULT_NEWS_VIEW = 'نمايش خبر';
/** صفحه‌ی فهرست اخبار در پورتال. */
export const DEFAULT_NEWS_PAGE_ROUTE = '/home/news';

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** ی/ي، ک/ك و نیم‌فاصله یکی می‌شوند تا عنوان ستون در هر دو املا پیدا شود. */
function normalize(text: string | undefined | null): string {
  return (text || '').replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/‌/g, ' ').trim();
}

/** نام ستون گزارش را با عنوان (یا Name/Alias) پیدا می‌کند؛ اولین عنوانی که پیدا شود برنده است. */
export function findColumnName(columns: any[] | null | undefined, ...captions: string[]): string | null {
  const list = Array.isArray(columns) ? columns : [];
  for (const caption of captions) {
    const wanted = normalize(caption);
    const column = list.find(
      (c) => normalize(c?.Caption) === wanted || normalize(c?.Name) === wanted || normalize(c?.Alias) === wanted
    );
    if (column?.Name) {
      return column.Name;
    }
  }
  return null;
}

export function toPersianDigits(text: string): string {
  return text.replace(/\d/g, (d) => PERSIAN_DIGITS[+d]);
}

/** تاریخ شمسی کوتاه (۱۴۰۵/۸/۲۹)؛ مقدار متنی ِ قالب‌خورده‌ی سرور فقط بخش تاریخش می‌ماند. */
export function formatNewsDate(value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return '';
  }
  const asDate =
    value instanceof Date
      ? value
      : typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)
      ? new Date(value)
      : null;
  if (asDate && !isNaN(asDate.getTime())) {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'numeric', day: 'numeric' }).format(
      asDate
    );
  }
  const text = String(value).trim();
  return toPersianDigits(text.split(/\s+/)[0]);
}

/** FileId ِ تصویر خبر؛ فیلد تصویر ممکن است شیء FileInfo، فهرست تصاویر یا خود شناسه باشد. */
function pictureFileId(value: any): string | null {
  if (!value) {
    return null;
  }
  if (typeof value === 'string') {
    return value;
  }
  return value.FileId || value.Images?.[0]?.FileId || null;
}

export function newsPictureUrl(fileId: string | null, width: number, height: number): string | null {
  return fileId ? getImagePath('GetPictureFromFileInfo', null, fileId, '', width, height) : null;
}

/**
 * نام فیلدهای «خبر» در ردیف گزارش وقتی ستون‌ها در دست نیست (اجرای گزارش با نام از صفحه):
 * سرور مقدار را با نام انگلیسی فیلد می‌فرستد و متن نمایشی را با پسوند `$Caption`.
 */
const NEWS_FIELD_KEYS = {
  title: ['Title'],
  brief: ['Breif', 'Brief'],
  date: ['CreationDate'],
  author: ['CreatorUser'],
  picture: ['Image'],
  video: ['VideoLinkUrl']
};

/** مقدار یک فیلد: اول با ستون گزارش (عنوان فارسی)، وگرنه با نام انگلیسی ِ ردیف. */
function readField(
  mo: MetaobjectDataModel,
  column: string | null,
  fallbackKeys: string[],
  columns: any[],
  rval: MoReportValuePipe | null,
  caption: boolean
): any {
  if (column && rval) {
    return rval.transform(column, mo, columns, caption);
  }
  for (const key of fallbackKeys) {
    const value = caption ? mo[key + '$Caption'] ?? mo[key]?.$Caption ?? mo[key] : mo[key];
    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return null;
}

/**
 * ردیف‌های گزارش خبر (هر گزارشی روی موجودیت «خبر») را به NewsItem تبدیل می‌کند.
 * با ستون‌ها (نمای گزارش) یا بدون آن‌ها (اجرای گزارش با نام).
 */
export function toNewsItems(
  moDataList: MetaobjectDataModel[] | null | undefined,
  columns: any[] | null | undefined,
  rval: MoReportValuePipe | null
): NewsItem[] {
  const rows = Array.isArray(moDataList) ? moDataList : [];
  const cols = Array.isArray(columns) ? columns : [];
  const titleCol = findColumnName(cols, 'عنوان');
  const briefCol = findColumnName(cols, 'مختصر', 'خلاصه');
  const dateCol = findColumnName(cols, 'زمان ايجاد', 'تاريخ نشر', 'زمان ایجاد');
  const authorCol = findColumnName(cols, 'كاربر ايجاد كننده', 'کاربر ایجاد کننده');
  const pictureCol = findColumnName(cols, 'تصوير', 'تصویر');
  const videoCol = findColumnName(cols, 'VideoLinkUrl', 'لینک ویدیو', 'لينك ويديو', 'ویدیو');
  return rows.map((mo) => ({
    id: mo.Id,
    title: String(readField(mo, titleCol, NEWS_FIELD_KEYS.title, cols, rval, true) ?? mo.$Caption ?? ''),
    brief: String(readField(mo, briefCol, NEWS_FIELD_KEYS.brief, cols, rval, true) ?? ''),
    date: formatNewsDate(readField(mo, dateCol, NEWS_FIELD_KEYS.date, cols, rval, true)),
    author: String(readField(mo, authorCol, NEWS_FIELD_KEYS.author, cols, rval, true) ?? ''),
    pictureFileId: pictureFileId(readField(mo, pictureCol, NEWS_FIELD_KEYS.picture, cols, rval, false)),
    hasVideo: String(readField(mo, videoCol, NEWS_FIELD_KEYS.video, cols, rval, false) ?? '').trim().length > 0,
    isRecent: isRecentDate(readField(mo, dateCol, NEWS_FIELD_KEYS.date, cols, rval, false)),
    mo
  }));
}

/** خبر را با نمای نمایشی باز می‌کند (نه با فرمان «مشاهده خبر» که نمای ناموجود را می‌خواهد). */
export function openNews(item: NewsItem, viewName: string = DEFAULT_NEWS_VIEW): void {
  const mo = item.mo as any;
  BarsaApi.Bw.Form.Show({
    MoId: item.id,
    // ردیف گزارش نوع را در `$TypeDefId` دارد، رکورد کامل در `TypeDefId`.
    TypeDefId: mo.$TypeDefId ?? mo.TypeDefId,
    MoContext: { ViewName: viewName }
  });
}

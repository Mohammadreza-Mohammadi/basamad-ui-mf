import { BarsaApi, getImagePath, MetaobjectDataModel, MoReportValuePipe } from 'barsa-novin-ray-core';

/** یک خبر آماده‌ی نمایش؛ از ردیف گزارش «خبر» ساخته می‌شود. */
export interface NewsItem {
  id: string;
  title: string;
  brief: string;
  date: string;
  author: string;
  pictureFileId: string | null;
  mo: MetaobjectDataModel;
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

/** ستون‌های گزارش خبر (هر گزارشی روی موجودیت «خبر») را به NewsItem تبدیل می‌کند. */
export function toNewsItems(
  moDataList: MetaobjectDataModel[] | null | undefined,
  columns: any[],
  rval: MoReportValuePipe
): NewsItem[] {
  const rows = Array.isArray(moDataList) ? moDataList : [];
  const titleCol = findColumnName(columns, 'عنوان');
  const briefCol = findColumnName(columns, 'مختصر', 'خلاصه');
  const dateCol = findColumnName(columns, 'زمان ايجاد', 'تاريخ نشر', 'زمان ایجاد');
  const authorCol = findColumnName(columns, 'كاربر ايجاد كننده', 'کاربر ایجاد کننده');
  const pictureCol = findColumnName(columns, 'تصوير', 'تصویر');
  const read = (col: string | null, mo: MetaobjectDataModel, caption = true): any =>
    col ? rval.transform(col, mo, columns, caption) : null;
  return rows.map((mo) => ({
    id: mo.Id,
    title: String(read(titleCol, mo) ?? mo.$Caption ?? ''),
    brief: String(read(briefCol, mo) ?? ''),
    date: formatNewsDate(read(dateCol, mo)),
    author: String(read(authorCol, mo) ?? ''),
    pictureFileId: pictureFileId(read(pictureCol, mo, false)),
    mo
  }));
}

/** خبر را با نمای نمایشی باز می‌کند (نه با فرمان «مشاهده خبر» که نمای ناموجود را می‌خواهد). */
export function openNews(item: NewsItem, viewName: string = DEFAULT_NEWS_VIEW): void {
  BarsaApi.Bw.Form.Show({
    MoId: item.id,
    TypeDefId: item.mo.TypeDefId,
    MoContext: { ViewName: viewName }
  });
}

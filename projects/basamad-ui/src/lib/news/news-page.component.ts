import { ChangeDetectionStrategy, Component, DoCheck, Input, OnInit, inject, signal } from '@angular/core';
import { BaseComponent, MetaobjectDataModel, PortalService } from 'barsa-novin-ray-core';

import { DEFAULT_NEWS_VIEW, NewsItem, newsPictureUrl, openNews, toNewsItems } from './news-utils';

/** گزارشی که صفحه وقتی ردیفی به آن داده نشده، خودش با نام اجرا می‌کند. */
export const DEFAULT_NEWS_REPORT = 'خبرها كارتي';

/**
 * صفحه‌ی اخبار. دو جور وصل می‌شود:
 * - ماژول ِ صفحه‌ی پورتال (مثل CookingCharts): خودش گزارش خبر را با نام (`reportName`) اجرا می‌کند؛
 * - اگر میزبان ردیف‌های گزارش را بدهد (`moDataList`، و اختیاری `allColumns`)، همان‌ها را نشان می‌دهد.
 * از ReportViewBaseComponent ارث نمی‌برد، چون آن سرویس‌های ظرف گزارش را لازم دارد و روی صفحه‌ی خالی NG0201 می‌داد.
 * اولین خبر کارت بزرگ با تصویر است و بقیه ردیف‌های فشرده؛ کلیک ⇒ نمای «نمايش خبر».
 */
@Component({
  selector: 'bu-news-page',
  templateUrl: './news-page.component.html',
  styleUrls: ['./news-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false
})
export class NewsPageComponent extends BaseComponent implements OnInit, DoCheck {
  @Input() moDataList: MetaobjectDataModel[] | null = null;
  @Input() allColumns: any[] | null = null;
  @Input() reportName = DEFAULT_NEWS_REPORT;
  @Input() newsViewName = DEFAULT_NEWS_VIEW;

  private readonly _portal = inject(PortalService);
  readonly items = signal<NewsItem[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');
  private _lastRows: unknown = null;
  private _lastCount = -1;

  override ngOnInit(): void {
    super.ngOnInit();
    if (!this.moDataList) {
      this._load();
    }
  }

  // میزبان ممکن است moDataList را در جا پر کند؛ با مرجع و طول تغییر را می‌بینیم.
  ngDoCheck(): void {
    const rows = this.moDataList;
    if (!rows) {
      return;
    }
    if (rows !== this._lastRows || rows.length !== this._lastCount) {
      this._lastRows = rows;
      this._lastCount = rows.length;
      this.items.set(toNewsItems(rows, this.allColumns, null));
    }
  }

  picture(item: NewsItem, width: number, height: number): string | null {
    return newsPictureUrl(item.pictureFileId, width, height);
  }

  onOpen(item: NewsItem): void {
    openNews(item, this.newsViewName || DEFAULT_NEWS_VIEW);
  }

  private async _load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const data = await this._portal.ReportExecutePromise(this.reportName || DEFAULT_NEWS_REPORT);
      this.items.set(toNewsItems(data?.MoDataList, null, null));
    } catch {
      this.error.set('بارگذاری اخبار ناموفق بود.');
    } finally {
      this.loading.set(false);
    }
  }
}

import {
  ChangeDetectionStrategy,
  Component,
  DoCheck,
  Input,
  OnInit,
  SimpleChanges,
  inject,
  signal
} from '@angular/core';
import { Router } from '@angular/router';
import { BaseComponent, MetaobjectDataModel, PortalService } from 'barsa-novin-ray-core';

import { DEFAULT_NEWS_PAGE_ROUTE, DEFAULT_NEWS_VIEW, NewsItem, openNews, toNewsItems } from './news-utils';

/** گزارشی که کارت وقتی ردیفی به آن داده نشده، خودش با نام اجرا می‌کند (جدیدترین خبر اول). */
export const DEFAULT_LATEST_NEWS_REPORT = 'تايل خبر اول';

/**
 * کارت «آخرین خبر» ِ صفحه‌ی خانه. مثل NewsPage هم با ردیف‌های داده‌شده (`moDataList`) کار می‌کند و هم بدون آن،
 * که خودش گزارش را با نام اجرا می‌کند. اولین ردیف را نشان می‌دهد؛ کلیک ⇒ خود خبر، «همه» ⇒ صفحه‌ی اخبار.
 */
@Component({
  selector: 'bu-news-card',
  templateUrl: './news-card.component.html',
  styleUrls: ['./news-card.component.scss'],
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false
})
export class NewsCardComponent extends BaseComponent implements OnInit, DoCheck {
  @Input() moDataList: MetaobjectDataModel[] | null = null;
  @Input() allColumns: any[] | null = null;
  @Input() reportName = DEFAULT_LATEST_NEWS_REPORT;
  @Input() newsPageRoute = DEFAULT_NEWS_PAGE_ROUTE;
  @Input() newsViewName = DEFAULT_NEWS_VIEW;

  private readonly _router = inject(Router);
  private readonly _portal = inject(PortalService);
  readonly latest = signal<NewsItem | null>(null);
  readonly loaded = signal(false);
  private _lastRows: unknown = null;
  private _lastCount = -1;

  override ngOnInit(): void {
    super.ngOnInit();
    if (!this.moDataList) {
      this._load();
    }
  }

  /**
   * به‌عنوان نمای گزارش (report-view-renderer) ردیف‌های تازه فقط با `ngOnChanges(changes)` می‌رسند و خود ورودی
   * مقدار نمی‌گیرد (BaseComponent برخلاف ReportViewBaseComponent آن را نمی‌نویسد)؛ اینجا نوشته می‌شود تا ngDoCheck ببیند.
   */
  override ngOnChanges(changes: SimpleChanges): void {
    super.ngOnChanges(changes);
    const { moDataList, allColumns } = changes;
    if (allColumns) {
      this.allColumns = allColumns.currentValue;
    }
    if (moDataList) {
      this.moDataList = moDataList.currentValue;
    }
  }

  ngDoCheck(): void {
    const rows = this.moDataList;
    if (!rows) {
      return;
    }
    if (rows !== this._lastRows || rows.length !== this._lastCount) {
      this._lastRows = rows;
      this._lastCount = rows.length;
      this.latest.set(toNewsItems(rows, this.allColumns, null)[0] ?? null);
      this.loaded.set(true);
    }
  }

  onOpen(event?: Event): void {
    // داخل کاشی گزارش، کلیک به کاشی هم می‌رسد و فرمان برنامه‌ی کاشی را هم اجرا می‌کند.
    event?.stopPropagation();
    const item = this.latest();
    if (item) {
      openNews(item, this.newsViewName || DEFAULT_NEWS_VIEW);
    }
  }

  onAll(event: Event): void {
    event.stopPropagation();
    this._router.navigateByUrl(this.newsPageRoute || DEFAULT_NEWS_PAGE_ROUTE);
  }

  private async _load(): Promise<void> {
    try {
      const data = await this._portal.ReportExecutePromise(this.reportName || DEFAULT_LATEST_NEWS_REPORT);
      this.latest.set(toNewsItems(data?.MoDataList, null, null)[0] ?? null);
    } catch {
      this.latest.set(null);
    } finally {
      this.loaded.set(true);
    }
  }
}

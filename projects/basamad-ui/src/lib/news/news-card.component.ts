import { ChangeDetectionStrategy, Component, DoCheck, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ReportViewBaseComponent, UiReportViewBaseSetting } from 'barsa-novin-ray-core';

import { DEFAULT_NEWS_PAGE_ROUTE, DEFAULT_NEWS_VIEW, NewsItem, openNews, toNewsItems } from './news-utils';

/** تنظیم اختیاری نمای گزارش؛ خالی ⇒ پیش‌فرض‌ها. */
export interface NewsCardSettings extends UiReportViewBaseSetting {
  NewsPageRoute?: string;
  NewsViewName?: string;
}

/**
 * کارت «آخرین خبر» ِ صفحه‌ی خانه — نمای گزارشی روی گزارش خبر (مثل «تايل خبر اول»).
 * اولین ردیف گزارش را نشان می‌دهد؛ کلیک ⇒ خود خبر، «همه» ⇒ صفحه‌ی اخبار.
 */
@Component({
  selector: 'bu-news-card',
  templateUrl: './news-card.component.html',
  styleUrls: ['./news-card.component.scss'],
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false
})
export class NewsCardComponent extends ReportViewBaseComponent<NewsCardSettings> implements DoCheck {
  private readonly _router = inject(Router);
  latest: NewsItem | null = null;
  private _lastRows: unknown = null;
  private _lastCount = -1;

  // برسا ممکن است moDataList را در جا پر کند؛ با مرجع و طول تغییر را می‌بینیم.
  ngDoCheck(): void {
    const rows = this.moDataList;
    const count = Array.isArray(rows) ? rows.length : 0;
    if (rows !== this._lastRows || count !== this._lastCount) {
      this._lastRows = rows;
      this._lastCount = count;
      this.latest = toNewsItems(rows, this.allColumns, this._rval)[0] ?? null;
    }
  }

  onOpen(): void {
    if (this.latest) {
      openNews(this.latest, this.viewSetting?.NewsViewName || DEFAULT_NEWS_VIEW);
    }
  }

  onAll(event: Event): void {
    event.stopPropagation();
    this._router.navigateByUrl(this.viewSetting?.NewsPageRoute || DEFAULT_NEWS_PAGE_ROUTE);
  }
}

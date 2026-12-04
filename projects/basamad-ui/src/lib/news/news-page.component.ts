import { ChangeDetectionStrategy, Component, DoCheck } from '@angular/core';
import { ReportViewBaseComponent, UiReportViewBaseSetting } from 'barsa-novin-ray-core';

import { DEFAULT_NEWS_VIEW, NewsItem, newsPictureUrl, openNews, toNewsItems } from './news-utils';

export interface NewsPageSettings extends UiReportViewBaseSetting {
  NewsViewName?: string;
}

/**
 * صفحه‌ی اخبار — نمای گزارشی روی گزارش خبرها (جدیدترین اول).
 * اولین خبر کارت بزرگ با تصویر است و بقیه ردیف‌های فشرده با تصویر کوچک؛ کلیک ⇒ نمای «نمايش خبر».
 */
@Component({
  selector: 'bu-news-page',
  templateUrl: './news-page.component.html',
  styleUrls: ['./news-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false
})
export class NewsPageComponent extends ReportViewBaseComponent<NewsPageSettings> implements DoCheck {
  items: NewsItem[] = [];
  private _lastRows: unknown = null;
  private _lastCount = -1;

  ngDoCheck(): void {
    const rows = this.moDataList;
    const count = Array.isArray(rows) ? rows.length : 0;
    if (rows !== this._lastRows || count !== this._lastCount) {
      this._lastRows = rows;
      this._lastCount = count;
      this.items = toNewsItems(rows, this.allColumns, this._rval);
    }
  }

  picture(item: NewsItem, width: number, height: number): string | null {
    return newsPictureUrl(item.pictureFileId, width, height);
  }

  onOpen(item: NewsItem): void {
    openNews(item, this.viewSetting?.NewsViewName || DEFAULT_NEWS_VIEW);
  }
}

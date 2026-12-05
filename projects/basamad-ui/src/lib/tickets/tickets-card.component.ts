import { ChangeDetectionStrategy, Component, Input, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { BaseComponent, PortalService } from 'barsa-novin-ray-core';

import { DEFAULT_TICKETS_PAGE_ROUTE, TicketApi, TicketCounts, faDigits } from './ticket-api';

/**
 * کارت «تیکت‌ها» ِ صفحه‌ی خانه: تعداد تیکت‌های باز و منتظر پاسخ (برای پشتیبانی: صف)، کلیک ⇒ صفحه‌ی تیکت‌ها،
 * «جدید» ⇒ همان صفحه با فرم تیکت تازه. مثل NewsCard هم ماژول ِ مستقل است و هم نمای گزارش (ردیف‌ها را لازم ندارد).
 */
@Component({
  selector: 'bu-tickets-card',
  templateUrl: './tickets-card.component.html',
  styleUrls: ['./tickets-card.component.scss'],
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false
})
export class TicketsCardComponent extends BaseComponent implements OnInit {
  @Input() ticketsPageRoute = DEFAULT_TICKETS_PAGE_ROUTE;

  private readonly _router = inject(Router);
  private readonly _api = new TicketApi(inject(PortalService));
  readonly counts = signal<TicketCounts | null>(null);
  readonly failed = signal(false);

  readonly summary = computed(() => {
    const c = this.counts();
    if (!c) {
      return '';
    }
    if (c.isSupport) {
      if (!c.queue) {
        return 'صف پشتیبانی خالی است';
      }
      return c.unassigned
        ? `${faDigits(c.queue)} تیکت در صف · ${faDigits(c.unassigned)} بدون پاسخ‌گو`
        : `${faDigits(c.queue)} تیکت در صف`;
    }
    if (!c.open) {
      return 'تیکت بازی ندارید';
    }
    return c.waiting
      ? `${faDigits(c.open)} باز · ${faDigits(c.waiting)} منتظر پاسخ شما`
      : `${faDigits(c.open)} تیکت باز`;
  });

  readonly attention = computed(() => {
    const c = this.counts();
    return !!c && (c.waiting > 0 || (c.isSupport && c.unassigned > 0));
  });

  override ngOnInit(): void {
    super.ngOnInit();
    this._load();
  }

  /** کاشی‌های خانه در حالت ویرایش این را صدا می‌زنند (tile-renderer)؛ کارت حالت ویرایش ندارد. */
  setEditHome(_edit: boolean): void {}

  onOpen(event?: Event): void {
    // داخل کاشی، کلیک به فرمان کاشی نرسد
    event?.stopPropagation();
    // پشتیبانی در میزکار است و /home ندارد: صفحه‌ی منوی میزکار (آدرس از سرور، وگرنه از لینک همان منو)
    if (this.counts()?.isSupport) {
      const route = this.counts()?.pageRoute || this._menuRoute();
      if (route) {
        this._router.navigateByUrl(route);
        return;
      }
    }
    this._router.navigateByUrl(this.ticketsPageRoute || DEFAULT_TICKETS_PAGE_ROUTE);
  }

  /** لینک ِ «تیکت‌های پشتیبانی» در منوی میزکار (#/application/report/…)؛ null اگر در صفحه نیست. */
  private _menuRoute(): string | null {
    const title = 'تیکت‌های پشتیبانی';
    const link = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href*="/report/"]')).find(
      (a) => a.textContent?.trim() === title || decodeURIComponent(a.getAttribute('href') || '').includes('__' + title)
    );
    const href = link?.getAttribute('href');
    return href && href.startsWith('#') ? decodeURIComponent(href.substring(1)) : null;
  }

  onNew(event: Event): void {
    event.stopPropagation();
    this._router.navigate([this.ticketsPageRoute || DEFAULT_TICKETS_PAGE_ROUTE], { queryParams: { new: 1 } });
  }

  private async _load(): Promise<void> {
    try {
      this.counts.set(await this._api.counts());
    } catch {
      this.failed.set(true);
    }
  }
}

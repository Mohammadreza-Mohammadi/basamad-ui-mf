import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { BarsaApi, BaseComponent, PortalService } from 'barsa-novin-ray-core';

import { ticketErrorMessage } from '../tickets/ticket-api';
import { AlertKilnDto, AlertsDto, buildAlertsView, normalizeAlerts } from './alerts-view';

const REFRESH_MS = 60_000;
/** همان نمایی که «مشاهده کوره» ِ کارت‌های داشبورد باز می‌کند. */
const KILN_VIEW = 'پشتيباني-نماي آنلاين كوره';

/**
 * تب «هشدارها» ِ صفحه‌ی خانه: ارتباط هر کوره و هشدارهای فعال دستگاه‌ها، همین الان. کاشی ِ مستقل است (مثل TicketsCard) و هر
 * دقیقه، تا وقتی دیده می‌شود، تازه می‌شود.
 */
@Component({
  selector: 'bu-alerts-panel',
  templateUrl: './alerts-panel.component.html',
  styleUrls: ['./alerts-panel.component.scss'],
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false
})
export class AlertsPanelComponent extends BaseComponent implements OnInit, OnDestroy {
  private readonly _portal = inject(PortalService);
  private _timer: ReturnType<typeof setInterval> | null = null;
  private _loading = false;

  // نام `data` (و edit، deviceSize، listMode، groupType، setToStorage، navigateBackOnClick) آزاد نیست: tile-renderer ِ پورتال
  // آن‌ها را روی هر کاشی می‌نویسد.
  readonly answer = signal<AlertsDto | null>(null);
  readonly error = signal('');
  readonly view = computed(() => {
    const answer = this.answer();
    return answer ? buildAlertsView(answer) : null;
  });

  override ngOnInit(): void {
    super.ngOnInit();
    this.load();
    this._timer = setInterval(() => this._refreshIfVisible(), REFRESH_MS);
    document.addEventListener('visibilitychange', this._refreshIfVisible);
  }

  override ngOnDestroy(): void {
    if (this._timer) {
      clearInterval(this._timer);
    }
    document.removeEventListener('visibilitychange', this._refreshIfVisible);
    super.ngOnDestroy();
  }

  /** کاشی‌های خانه در حالت ویرایش این را صدا می‌زنند (tile-renderer)؛ این کاشی حالت ویرایش ندارد. */
  setEditHome(_edit: boolean): void {}

  async load(event?: Event): Promise<void> {
    event?.stopPropagation();
    if (this._loading) {
      return;
    }
    this._loading = true;
    try {
      const raw = await this._portal.RunBlMethodAsync<string>('GetActiveAlerts', []);
      this.answer.set(normalizeAlerts(typeof raw === 'string' ? JSON.parse(raw) : raw));
      this.error.set('');
    } catch (err) {
      // داده‌ی قبلی پاک می‌شود: وضعیت کهنه را «الان» نشان ندهیم.
      this.answer.set(null);
      this.error.set(ticketErrorMessage(err));
    } finally {
      this._loading = false;
    }
  }

  onOpenKiln(kiln: AlertKilnDto, event: Event): void {
    // داخل کاشی، کلیک به فرمان کاشی نرسد
    event.stopPropagation();
    BarsaApi.Bw.Form.Show({ MoId: kiln.id, TypeDefId: kiln.typeId, MoContext: { ViewName: KILN_VIEW } });
  }

  private readonly _refreshIfVisible = (): void => {
    if (!document.hidden && (this._el.nativeElement as HTMLElement).offsetParent !== null) {
      this.load();
    }
  };
}

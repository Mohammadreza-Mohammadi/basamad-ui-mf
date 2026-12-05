import { ChangeDetectionStrategy, Component } from '@angular/core';

import { TicketsPageComponent } from './tickets-page.component';

/**
 * نمای ِ یک تیکت: همان صفحه‌ی تیکت‌ها در حالت «ticket»، برای نشستن به‌جای فرم ِ «نماي مشاهده تيكت».
 * باز کردن تیکت از اعلان یا از گزارش‌های قدیمی همین را نشان می‌دهد؛ رکورد تازه ⇒ فرم ثبت.
 */
@Component({
  selector: 'bu-ticket-view',
  templateUrl: './tickets-page.component.html',
  styleUrls: ['./tickets-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false
})
export class TicketViewComponent extends TicketsPageComponent {
  override hostMode: 'page' | 'ticket' = 'ticket';
}

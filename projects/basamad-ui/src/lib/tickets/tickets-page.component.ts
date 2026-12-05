import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Input,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { NEVER, Observable } from 'rxjs';
import { BaseComponent, PortalService } from 'barsa-novin-ray-core';

import {
  NewTicket,
  PRIORITY_TITLES,
  STATUS_TITLES,
  TicketAction,
  TicketApi,
  TicketDetail,
  TicketInit,
  TicketScope,
  TicketState,
  TicketSummary,
  clockTime,
  faDigits,
  relativeTime,
  ticketErrorMessage
} from './ticket-api';

type View = 'list' | 'detail' | 'new';

/**
 * صفحه‌ی تیکت‌ها (ماژول ِ صفحه‌ی پورتال، مثل NewsPage): فهرست (تیکت‌های من / صف پشتیبانی، باز / بسته)،
 * جزئیات با گفتگوی «پاسخ تيكت»، و فرم تیکت تازه. داده از متدهای BL ِ Ticketing می‌آید.
 * `?ticket=<شناسه‌ی رمزشده>` در آدرس، همان تیکت را باز می‌کند.
 */
@Component({
  selector: 'bu-tickets-page',
  templateUrl: './tickets-page.component.html',
  styleUrls: ['./tickets-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.Default,
  standalone: false
})
export class TicketsPageComponent extends BaseComponent implements OnInit {
  /** با «new» صفحه مستقیم روی فرم تیکت تازه باز می‌شود. */
  @Input() startView: View | '' = '';
  /**
   * «page»: صفحه‌ی تیکت‌ها (منو، صفحه‌ی پورتال، فرم «صفحه تيكت»).
   * «ticket»: داخل فرم ِ خود ِ یک تیکت (نمای «نماي مشاهده تيكت»): همان تیکت، یا فرم تیکت تازه اگر رکورد جدید است.
   */
  @Input() hostMode: 'page' | 'ticket' = 'page';

  // وقتی این کامپوننت به‌جای فرم ِ یک نما نشسته، فرم این‌ها را می‌دهد و این سه را می‌خواند.
  FormPanelCtrlr: any;
  context: any;
  readonly mo$: Observable<unknown> = NEVER;
  readonly title$: Observable<string> = NEVER;
  readonly forceClose$: Observable<void> = NEVER;

  @ViewChild('thread') private _thread?: ElementRef<HTMLElement>;

  private readonly _api = new TicketApi(inject(PortalService));
  private readonly _route = inject(ActivatedRoute, { optional: true });
  private readonly _router = inject(Router);

  /** در میزکار (#/application/…، مثل منوی پشتیبانی) صفحه دکمه‌ی بازگشت خودش را لازم دارد؛ در خانه‌ی موبایل منوی پایین هست. */
  readonly inWorkspace = signal(typeof location !== 'undefined' && (location.hash || '').startsWith('#/application'));

  readonly view = signal<View>('list');
  readonly meta = signal<TicketInit | null>(null);
  readonly scope = signal<TicketScope>('mine');
  readonly state = signal<TicketState>('open');
  readonly items = signal<TicketSummary[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly detail = signal<TicketDetail | null>(null);
  readonly detailLoading = signal(false);
  readonly busy = signal(false);
  readonly actionError = signal('');
  readonly replyText = signal('');
  readonly draft = signal<NewTicket>({ subject: '', description: '', priority: 2, category: 0 });

  readonly isSupport = computed(() => this.meta()?.isSupport === true);
  readonly needsMeCount = computed(() => this.items().filter((t) => t.needsMe).length);

  readonly priorityTitles = PRIORITY_TITLES;
  readonly fa = faDigits;
  readonly ago = relativeTime;
  readonly clock = clockTime;

  override ngOnInit(): void {
    super.ngOnInit();
    this._start();
  }

  statusTitle(t: TicketSummary): string {
    // برای پشتیبانی «منتظر پاسخ شما» یعنی منتظر ثبت‌کننده
    return t.status === 'waiting' && !t.mine ? 'منتظر پاسخ کاربر' : STATUS_TITLES[t.status];
  }

  async setScope(scope: TicketScope): Promise<void> {
    if (this.scope() !== scope) {
      this.scope.set(scope);
      await this.reload();
    }
  }

  async setState(state: TicketState): Promise<void> {
    if (this.state() !== state) {
      this.state.set(state);
      await this.reload();
    }
  }

  async reload(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      this.items.set(await this._api.list(this.scope(), this.state()));
    } catch (err) {
      this.error.set(ticketErrorMessage(err));
    } finally {
      this.loading.set(false);
    }
  }

  async open(t: TicketSummary | string): Promise<void> {
    const id = typeof t === 'string' ? t : t.id;
    this.view.set('detail');
    this.actionError.set('');
    this.replyText.set('');
    this.detail.set(null);
    this.detailLoading.set(true);
    try {
      this._setDetail(await this._api.get(id));
    } catch (err) {
      this.actionError.set(ticketErrorMessage(err));
    } finally {
      this.detailLoading.set(false);
    }
  }

  /** خروج از صفحه‌ی تیکت‌ها در میزکار: صفحه‌ی قبل، وگرنه خانه‌ی میزکار. */
  leave(): void {
    if (history.length > 1) {
      history.back();
    } else {
      this._router.navigateByUrl('/application');
    }
  }

  back(): void {
    this.view.set('list');
    this.detail.set(null);
    this.reload();
  }

  async send(): Promise<void> {
    const d = this.detail();
    const text = this.replyText().trim();
    if (!d || !text || this.busy()) {
      return;
    }
    await this._run(async () => {
      this._setDetail(await this._api.reply(d.ticket.id, text));
      this.replyText.set('');
    });
  }

  async act(action: TicketAction): Promise<void> {
    const d = this.detail();
    if (!d || this.busy()) {
      return;
    }
    await this._run(async () => this._setDetail(await this._api.action(d.ticket.id, action)));
  }

  newTicket(): void {
    this.draft.set({ subject: '', description: '', priority: 2, category: 0 });
    this.actionError.set('');
    this.view.set('new');
  }

  patchDraft(patch: Partial<NewTicket>): void {
    this.draft.update((d) => ({ ...d, ...patch }));
  }

  async submit(): Promise<void> {
    const draft = this.draft();
    if (!draft.subject.trim() || this.busy()) {
      return;
    }
    await this._run(async () => {
      const t = await this._api.create(draft);
      this.scope.set('mine');
      this.state.set('open');
      await this.open(t.id);
    });
  }

  onComposerKey(e: KeyboardEvent): void {
    // Enter می‌فرستد، Shift+Enter خط تازه
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.send();
    }
  }

  private async _start(): Promise<void> {
    try {
      this.meta.set(await this._api.init());
    } catch (err) {
      this.error.set(ticketErrorMessage(err));
      this.loading.set(false);
      return;
    }
    const query = this._route?.snapshot.queryParamMap;
    let wanted = query?.get('ticket') || null;
    let startNew = this.startView === 'new' || query?.get('new') === '1';
    if (this.hostMode === 'ticket') {
      // رکورد ِ فرم میزبان: ذخیره‌شده ⇒ همان تیکت؛ تازه ⇒ فرم ثبت
      const id = this._hostMoId();
      if (id) {
        wanted = id;
      } else {
        startNew = true;
      }
    } else if (this.meta()?.isSupport && !wanted) {
      this.scope.set('queue');
    }
    if (startNew) {
      this.newTicket();
    }
    await this.reload();
    if (wanted) {
      await this.open(wanted);
    }
  }

  /** شناسه‌ی رکورد ِ فرم میزبان (رمزشده)؛ null برای رکورد تازه. */
  private _hostMoId(): string | null {
    const candidates = [
      this.FormPanelCtrlr?.Mo,
      this.FormPanelCtrlr?.Data?.Mo,
      this.context?.Mo,
      this.context?.Data?.Mo,
      this.context?.Setting?.Mo
    ];
    for (const mo of candidates) {
      const id = mo?.Id ?? mo?.$Id;
      if (id && String(id) !== '0' && !String(id).startsWith('-') && mo.IsNew !== true) {
        return String(id);
      }
    }
    // فرم ِ پورتال شناسه را در آدرس دارد: …(main:show;id=<شناسه>;tyid=…)
    const m = /[;(]id=([^;)]+)/.exec(decodeURIComponent(location.hash || ''));
    return m && m[1] && m[1] !== '0' ? m[1] : null;
  }

  private _setDetail(d: TicketDetail): void {
    this.detail.set(d);
    // آخرین پیام دیده شود
    setTimeout(() => {
      const el = this._thread?.nativeElement;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    });
  }

  private async _run(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.actionError.set('');
    try {
      await work();
    } catch (err) {
      this.actionError.set(ticketErrorMessage(err));
    } finally {
      this.busy.set(false);
    }
  }
}

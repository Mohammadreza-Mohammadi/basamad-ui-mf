import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  DoCheck,
  ElementRef,
  inject,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { PortalService, ReportViewBaseComponent, UiReportViewBaseSetting } from 'barsa-novin-ray-core';
import * as echarts from 'echarts';

type PeriodMode = 0 | 1 | 2;
type Tone = 'good' | 'warning' | 'danger' | 'neutral';

interface MovementBucket {
  index: number;
  label: string;
  from: string;
  to: string;
  started: boolean;
  complete: boolean;
  actual: number;
  target: number;
}

interface MovementKiln {
  id: string;
  number: number;
  title: string;
  dailyTarget: number;
  buckets: MovementBucket[];
}

interface MovementPeriod {
  factory: string;
  mode: PeriodMode;
  persianYear: number;
  persianMonth: number;
  periodStart: string;
  periodEnd: string;
  isComplete: boolean;
  kilns: MovementKiln[];
}

interface Summary {
  actual: number;
  /** هدف تا این لحظه (بازه‌ی جاری) یا هدف کل (بازه‌ی تمام‌شده) */
  target: number;
  fullTarget: number;
  ratio: number | null;
  tone: Tone;
  status: string;
  targetLabel: string;
}

interface KilnRow {
  id: string;
  name: string;
  actual: number;
  target: number;
  ratio: number | null;
  tone: Tone;
}

// تنظیم نمای گزارش برسا: ۰ هفته (روزبه‌روز)، ۱ ماه (هفته‌به‌هفته)، ۲ سال (ماه‌به‌ماه).
interface ChartJabejaySettings extends UiReportViewBaseSetting {
  PeriodMode?: number | string;
  'نوع نمایش'?: number | string;
  'نوع نمايش'?: number | string;
}

const EMPTY_SUMMARY: Summary = { actual: 0, target: 0, fullTarget: 0, ratio: null, tone: 'neutral', status: '', targetLabel: '' };

@Component({
  selector: 'bu-chart-jabejay',
  templateUrl: './chart-jabejay.component.html',
  styleUrls: ['./chart-jabejay.component.scss'],
  standalone: false,
})
export class ChartJabejayComponent extends ReportViewBaseComponent<ChartJabejaySettings>
  implements OnChanges, DoCheck, AfterViewInit, OnDestroy {
  @ViewChild('chartsHost') private chartsHost?: ElementRef<HTMLElement>;

  private readonly portal = inject(PortalService);
  private readonly viewRef = inject(ChangeDetectorRef);
  private readonly hostRef = inject(ElementRef) as ElementRef<HTMLElement>;
  private viewReady = false;
  private destroyed = false;
  private readonly charts: echarts.ECharts[] = [];
  private resizeObserver?: ResizeObserver;
  private requestNumber = 0;
  private reportKilnIds: string[] = [];
  private readonly faNumber = new Intl.NumberFormat('fa-IR');
  private readonly monthNames = [
    'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
    'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
  ];

  readonly modes: { value: PeriodMode; label: string }[] = [
    { value: 0, label: 'هفته' },
    { value: 1, label: 'ماه' },
    { value: 2, label: 'سال' },
  ];
  mode: PeriodMode = 0;
  private settingMode: PeriodMode | null = null;
  periodsAgo = 0;
  loading = false;
  error = '';
  period: MovementPeriod | null = null;
  visibleKilns: MovementKiln[] = [];
  summary: Summary = EMPTY_SUMMARY;
  kilnRows: KilnRow[] = [];

  override ngOnChanges(changes: SimpleChanges): void {
    super.ngOnChanges(changes);
    let reload = false;
    if (changes['viewSetting'] || changes['moDataList']) {
      // تنظیم گزارش فقط مقدار پیش‌فرض است؛ انتخاب کاربر با تغییر داده‌ها بازنویسی نمی‌شود.
      const settingMode = this.readMode();
      if (settingMode !== this.settingMode) {
        this.settingMode = settingMode;
        if (settingMode !== this.mode) {
          this.mode = settingMode;
          this.periodsAgo = 0;
          reload = true;
        }
      }
    }
    if (this.syncKilnIds()) reload = true;
    if (reload) void this.loadPeriod();
  }

  // برسا ممکن است آرایهٔ moDataList را بعد از اولین bind و بدون تغییر مرجع پر کند؛
  // ngOnChanges آن را نمی‌بیند، پس در هر چک شناسه‌ی کوره‌ها دوباره مقایسه می‌شود.
  ngDoCheck(): void {
    if (this.syncKilnIds()) void this.loadPeriod();
  }

  override ngAfterViewInit(): void {
    super.ngAfterViewInit();
    this.viewReady = true;
    if (this.chartsHost && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resizeCharts());
      this.resizeObserver.observe(this.chartsHost.nativeElement);
    }
    this.renderCharts();
  }

  // کلاس پایه بعد از اولین اندازه‌گیری، گزارش را visible می‌کند؛ چارت‌هایی که قبل از آن
  // با اندازهٔ صفر ساخته شده‌اند باید دوباره اندازه بگیرند.
  override onVisible(): void {
    super.onVisible();
    this.resizeCharts();
    requestAnimationFrame(() => this.resizeCharts());
  }

  override ngOnDestroy(): void {
    this.destroyed = true;
    this.requestNumber++;
    this.resizeObserver?.disconnect();
    this.clearCharts();
    super.ngOnDestroy();
  }

  previousPeriod(): void {
    if (this.periodsAgo >= this.maxPeriodsAgo || this.loading) return;
    this.periodsAgo++;
    void this.loadPeriod();
  }

  nextPeriod(): void {
    if (this.periodsAgo <= 0 || this.loading) return;
    this.periodsAgo--;
    void this.loadPeriod();
  }

  setMode(mode: PeriodMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.periodsAgo = 0;
    void this.loadPeriod();
  }

  scrollToKiln(id: string): void {
    const el = this.chartsHost?.nativeElement.querySelector<HTMLElement>(`[data-kiln="${CSS.escape(id)}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  get maxPeriodsAgo(): number { return this.mode === 0 ? 520 : this.mode === 1 ? 240 : 100; }
  get periodName(): string { return this.mode === 0 ? 'هفته' : this.mode === 1 ? 'ماه' : 'سال'; }
  private get targetPeriodName(): string { return this.mode === 0 ? 'هفتگی' : this.mode === 1 ? 'ماهانه' : 'سالانه'; }

  get periodTitle(): string {
    const p = this.period;
    if (!p) return '';
    if (this.mode === 1) return `${this.monthNames[p.persianMonth - 1]} ${this.faYear(p.persianYear)}`;
    if (this.mode === 2) return `سال ${this.faYear(p.persianYear)}`;
    // روز کاری نام روزِ پایانش را دارد: اولین روز = روزِ بعد از شروع بازه، آخرین روز = روزِ پایان بازه
    const a = this.jalali(this.addDays(p.periodStart, 1));
    const b = this.jalali(p.periodEnd);
    if (!a || !b) return '';
    if (a.month === b.month && a.year === b.year) return `${a.day} تا ${b.day} ${b.month} ${b.year}`;
    if (a.year === b.year) return `${a.day} ${a.month} تا ${b.day} ${b.month} ${b.year}`;
    return `${a.day} ${a.month} ${a.year} تا ${b.day} ${b.month} ${b.year}`;
  }

  get boundaryTitle(): string {
    if (!this.period) return '';
    const factory = (this.period.factory || '').trim();
    return `${factory ? factory + ' · ' : ''}روز کاری ۱۷ تا ۱۷`;
  }

  fa(value: number): string { return this.faNumber.format(Math.round(Number(value) || 0)); }
  pct(ratio: number | null): string { return ratio === null ? '' : `${this.faNumber.format(Math.round(ratio * 100))}٪`; }
  meter(ratio: number | null): number { return ratio === null ? 0 : Math.max(0, Math.min(100, ratio * 100)); }

  private readMode(): PeriodMode {
    const setting = this.viewSetting;
    const value = Number(setting?.PeriodMode ?? setting?.['نوع نمایش'] ?? setting?.['نوع نمايش'] ?? 0);
    return value === 1 || value === 2 ? value : 0;
  }

  private async loadPeriod(): Promise<void> {
    const request = ++this.requestNumber;
    if (!this.reportKilnIds.length) {
      this.period = null;
      this.visibleKilns = [];
      this.summary = EMPTY_SUMMARY;
      this.kilnRows = [];
      this.error = '';
      this.loading = false;
      this.clearCharts();
      this.viewRef.markForCheck();
      return;
    }
    this.loading = true;
    this.error = '';
    // این بخش هم‌زمان با چرخهٔ تشخیص تغییر (ngDoCheck/ngOnChanges) اجرا می‌شود؛ detectChanges ممنوع.
    this.viewRef.markForCheck();
    try {
      const raw = await this.portal.RunBlMethodAsync<string>('GetMovementChart',
        [this.reportKilnIds[0], this.mode, this.periodsAgo]);
      if (request !== this.requestNumber) return;
      const result = (typeof raw === 'string' ? JSON.parse(raw) : raw) as MovementPeriod;
      if (!result || +result.mode !== this.mode || !Array.isArray(result.kilns))
        throw new Error('پاسخ نمودار معتبر نیست.');
      const visible = new Set(this.reportKilnIds);
      this.period = result;
      this.visibleKilns = result.kilns.filter((kiln) => visible.has(String(kiln.id)))
        .map((kiln) => ({ ...kiln, buckets: [...kiln.buckets].sort((a, b) => a.index - b.index) }))
        .sort((a, b) => a.number - b.number);
      if (!this.visibleKilns.length) this.error = 'کوره‌های گزارش در پاسخ سرور پیدا نشدند.';
      this.computeSummary();
      this.loading = false;
      this.refreshView();
      this.renderCharts();
    } catch (error) {
      if (request !== this.requestNumber) return;
      this.period = null;
      this.visibleKilns = [];
      this.summary = EMPTY_SUMMARY;
      this.kilnRows = [];
      this.error = error instanceof Error ? error.message : 'دریافت دادهٔ جابجایی ناموفق بود.';
      this.loading = false;
      this.clearCharts();
      this.refreshView();
    } finally {
      if (request === this.requestNumber && this.loading) {
        this.loading = false;
        this.refreshView();
      }
    }
  }

  // ---------------------------------------------------------------- خلاصه
  /** هدفِ یک بازه تا این لحظه: بازه‌ی تمام‌شده کامل، بازه‌ی جاری به نسبت زمانِ گذشته، بازه‌ی آینده صفر. */
  private targetSoFar(bucket: MovementBucket): number {
    const target = Number(bucket.target) || 0;
    if (!bucket.started || target <= 0) return 0;
    if (bucket.complete) return target;
    const from = this.parse(bucket.from)?.getTime();
    const to = this.parse(bucket.to)?.getTime();
    if (!from || !to || to <= from) return target;
    return target * Math.max(0, Math.min(1, (Date.now() - from) / (to - from)));
  }

  private toneOf(ratio: number | null): Tone {
    if (ratio === null) return 'neutral';
    return ratio >= 0.9 ? 'good' : ratio >= 0.7 ? 'warning' : 'danger';
  }

  private computeSummary(): void {
    const complete = !!this.period?.isComplete;
    let actual = 0;
    let target = 0;
    let fullTarget = 0;
    this.kilnRows = this.visibleKilns.map((kiln) => {
      let a = 0;
      let t = 0;
      for (const bucket of kiln.buckets) {
        a += Number(bucket.actual) || 0;
        t += this.targetSoFar(bucket);
        fullTarget += Number(bucket.target) || 0;
      }
      actual += a;
      target += t;
      const ratio = t > 0 ? a / t : null;
      return { id: String(kiln.id), name: this.kilnName(kiln), actual: a, target: Math.round(t), ratio, tone: this.toneOf(ratio) };
    });
    const ratio = target > 0 ? actual / target : null;
    const tone = this.toneOf(ratio);
    let status: string;
    if (ratio === null) status = complete ? 'هدف تعریف نشده' : `${this.periodName} هنوز شروع نشده`;
    else if (complete) status = tone === 'good' ? 'تحقق هدف' : tone === 'warning' ? 'نزدیک هدف' : 'دور از هدف';
    else status = tone === 'good' ? 'طبق برنامه' : tone === 'warning' ? 'کمی عقب از برنامه' : 'عقب از برنامه';
    this.summary = {
      actual,
      target: Math.round(target),
      fullTarget,
      ratio,
      tone,
      status,
      targetLabel: complete ? `هدف ${this.targetPeriodName}` : 'هدف تا این لحظه',
    };
  }

  private kilnName(kiln: MovementKiln): string {
    return kiln.number ? `کوره ${this.fa(kiln.number)}` : (kiln.title || 'کوره');
  }

  // کلاس پایه OnPush است و پاسخ سرور بیرون از چرخهٔ تشخیص تغییر می‌رسد؛ بدون این فراخوانی
  // متن «در حال دریافت» و خلاصه در صفحه به‌روز نمی‌شوند.
  private refreshView(): void {
    this.viewRef.markForCheck();
    if (this.viewReady && !this.destroyed) this.viewRef.detectChanges();
  }

  // شناسهٔ کوره‌های گزارش را از moDataList می‌خواند؛ اگر عوض شده باشد true برمی‌گرداند.
  private syncKilnIds(): boolean {
    const rows: any[] = Array.isArray(this.moDataList) ? this.moDataList : [];
    const ids = rows.map((row) => row?.Koreh?.Id ?? row?.Id)
      .filter((id) => id !== null && id !== undefined && String(id).length > 0)
      .map((id) => String(id));
    const nextIds = [...new Set(ids)];
    if (nextIds.join('|') === this.reportKilnIds.join('|')) return false;
    this.reportKilnIds = nextIds;
    return true;
  }

  // ---------------------------------------------------------------- نمودارها
  private themeColors(): Record<'good' | 'warn' | 'bad' | 'brand' | 'muted' | 'text' | 'line', string> {
    const style = getComputedStyle(this.hostRef.nativeElement);
    const read = (name: string, fallback: string): string => {
      const value = style.getPropertyValue(name).trim();
      return value && !value.startsWith('color-mix') ? value : fallback;
    };
    return {
      good: read('--mv-good', '#2e7d32'),
      warn: read('--mv-warn', '#c77700'),
      bad: read('--mv-bad', '#c62828'),
      brand: read('--mv-brand', '#b55a13'),
      muted: read('--mv-muted', '#6b6259'),
      text: read('--mv-text', '#2e2e2e'),
      line: read('--mv-line', '#e5e0da'),
    };
  }

  /** برچسب محور: هفته «ش / ۱۴»، ماه «هفته ۱ / ۸–۱۴»، سال نام ماه. */
  private axisLabel(bucket: MovementBucket): string {
    if (this.mode === 0) {
      const end = this.jalali(bucket.to);
      return `${(bucket.label || '').charAt(0)}\n${end?.day ?? ''}`;
    }
    if (this.mode === 1) {
      const a = this.jalali(this.addDays(bucket.from, 1));
      const b = this.jalali(bucket.to);
      return `هفته ${this.fa(bucket.index + 1)}\n${a?.day ?? ''}–${b?.day ?? ''}`;
    }
    return bucket.label;
  }

  private renderCharts(): void {
    const host = this.chartsHost?.nativeElement;
    if (!host) return;
    this.clearCharts();
    const c = this.themeColors();
    const fontFamily = getComputedStyle(this.hostRef.nativeElement).fontFamily || 'inherit';
    const rows = new Map(this.kilnRows.map((row) => [row.id, row]));

    for (const kiln of this.visibleKilns) {
      const card = document.createElement('article');
      card.className = 'mv-kiln';
      card.dataset['kiln'] = String(kiln.id);
      const head = document.createElement('div');
      head.className = 'mv-kiln-head';
      const name = document.createElement('b');
      name.textContent = this.kilnName(kiln);
      const meta = document.createElement('span');
      const row = rows.get(String(kiln.id));
      meta.textContent = row
        ? `${this.fa(row.actual)} از ${this.fa(row.target)}${row.ratio !== null ? ' · ' + this.pct(row.ratio) : ''}`
        : '';
      head.append(name, meta);
      const div = document.createElement('div');
      div.className = 'mv-kiln-chart';
      card.append(head, div);
      host.appendChild(card);

      const chart = echarts.init(div);
      this.charts.push(chart);
      const buckets = kiln.buckets;
      const flatTarget = buckets.length > 0 && buckets[0].target > 0
        && buckets.every((bucket) => bucket.target === buckets[0].target) ? buckets[0].target : 0;

      chart.setOption({
        textStyle: { fontFamily, color: c.text },
        animationDuration: 300,
        grid: { top: 22, left: 8, right: 8, bottom: 4, containLabel: true },
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          confine: true,
          formatter: (params: any) => {
            const points = Array.isArray(params) ? params : [params];
            const bucket = buckets[points[0]?.dataIndex];
            if (!bucket) return '';
            const state = !bucket.started ? 'هنوز شروع نشده' : !bucket.complete ? 'در جریان' : bucket.target > 0
              ? `تحقق ${this.pct(bucket.actual / bucket.target)}` : 'بدون هدف';
            const range = `${this.persianDate(bucket.from)} ۱۷:۰۰ تا ${this.persianDate(bucket.to)} ۱۷:۰۰`;
            return `<div dir="rtl" style="text-align:right"><b>${bucket.label}</b><br/>${range}<br/>`
              + `جابجایی: ${this.fa(bucket.actual)} از ${this.fa(bucket.target)}<br/>${state}</div>`;
          },
        },
        xAxis: {
          type: 'category',
          data: buckets.map((bucket) => this.axisLabel(bucket)),
          axisTick: { show: false },
          axisLine: { lineStyle: { color: c.line } },
          axisLabel: { interval: 0, color: c.muted, fontSize: 11, lineHeight: 14, hideOverlap: false },
        },
        yAxis: {
          // خط هدف (markLine) بیرون از بازه‌ی محور دیده نمی‌شود؛ سقف محور بالای هدف و با گام‌های گرد.
          type: 'value', min: 0, minInterval: 1, splitNumber: 3,
          ...(flatTarget ? this.niceAxis(Math.max(flatTarget, ...buckets.map((b) => Number(b.actual) || 0)), flatTarget) : {}),
          axisLabel: { color: c.muted, fontSize: 10, formatter: (v: number) => this.fa(v) },
          splitLine: { lineStyle: { color: c.line, type: 'dashed' } },
        },
        series: [
          {
            name: 'جابجایی', type: 'bar', barMaxWidth: 28, barCategoryGap: '30%',
            data: buckets.map((bucket) => {
              // بازه‌ی آینده: بی ستون و بی «۰»
              if (!bucket.started) return { value: null };
              const inProgress = !bucket.complete;
              const ratio = bucket.target > 0 ? bucket.actual / bucket.target : null;
              const color = inProgress ? c.brand
                : ratio === null ? c.brand : ratio >= 0.9 ? c.good : ratio >= 0.7 ? c.warn : c.bad;
              // ستونِ صفر با گوشه‌ی گرد یک نقطه می‌کشد؛ صفر بی گوشه و بی حاشیه.
              const radius = bucket.actual > 0 ? [6, 6, 0, 0] : 0;
              return {
                value: bucket.actual,
                // برچسب «۰» با formatter ِ خالی هم کشیده می‌شد؛ روی ستون صفر خاموش است.
                label: { show: bucket.actual > 0 },
                itemStyle: inProgress && bucket.actual > 0
                  ? { color: this.alpha(color, 0.35), borderColor: color, borderWidth: 1.5, borderType: 'dashed', borderRadius: radius }
                  : { color, borderRadius: radius, borderWidth: 0 },
              };
            }),
            label: {
              show: true, position: 'top', fontSize: 11, color: c.text,
              formatter: (p: any) => (p.value ? this.fa(p.value) : ''),
            },
          },
          {
            // هدف: اگر همه‌ی بازه‌ها هدف یکسان دارند (نمای هفته) یک خط افقی، وگرنه پله‌ای.
            name: 'هدف', type: 'line', step: flatTarget ? false : 'middle', symbol: 'none', silent: true,
            data: flatTarget ? [] : buckets.map((bucket) => bucket.target),
            lineStyle: { type: 'dashed', width: 1.5, color: c.muted },
            z: 5,
            markLine: flatTarget ? {
              silent: true, symbol: 'none',
              lineStyle: { type: 'dashed', width: 1.5, color: c.muted },
              label: { position: 'insideStartTop', formatter: `هدف ${this.fa(flatTarget)}`, color: c.muted, fontSize: 10 },
              data: [{ yAxis: flatTarget }],
            } : undefined,
          },
        ],
      });
    }
    requestAnimationFrame(() => this.resizeCharts());
  }

  /** محور ۰ تا بالای هدف با ۳–۴ گام گرد (۱، ۲، ۵ × ۱۰ⁿ)؛ هدف به سقف نمی‌چسبد. */
  private niceAxis(dataMax: number, target: number): { max: number; interval: number } {
    const raw = Math.max(1, dataMax / 3);
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = Math.max(1, ([1, 2, 5, 10].find((m) => m * pow >= raw) ?? 10) * pow);
    let max = Math.ceil(dataMax / step) * step;
    if (max - target < step * 0.3) max += step;
    return { max, interval: step };
  }

  /** #rrggbb یا rgb(...) را با شفافیت برمی‌گرداند؛ هر شکل دیگری بی تغییر. */
  private alpha(color: string, a: number): string {
    const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
    if (hex) {
      let h = hex[1];
      if (h.length === 3) h = h.split('').map((x) => x + x).join('');
      const n = parseInt(h, 16);
      return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
    }
    const rgb = /^rgba?\(([^)]+)\)$/i.exec(color.trim());
    if (rgb) {
      const [r, g, b] = rgb[1].split(/[\s,\/]+/).filter(Boolean);
      return `rgba(${r}, ${g}, ${b}, ${a})`;
    }
    return color;
  }

  // ---------------------------------------------------------------- تاریخ
  private parse(text: string): Date | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(text || '');
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 12), +(m[5] ?? 0), +(m[6] ?? 0));
  }

  private jalali(text: string): { day: string; month: string; year: string } | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text || '');
    if (!m) return null;
    const date = new Date(+m[1], +m[2] - 1, +m[3], 12);
    const parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return { day: get('day'), month: get('month'), year: get('year') };
  }

  private faYear(year: number): string {
    return new Intl.NumberFormat('fa-IR', { useGrouping: false }).format(year);
  }

  private persianDate(text: string): string {
    const j = this.jalali(text);
    return j ? `${j.day} ${j.month}` : text;
  }

  private addDays(text: string, days: number): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
    if (!match) return text;
    const date = new Date(+match[1], +match[2] - 1, +match[3] + days, 12);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  private resizeCharts(): void {
    for (const chart of this.charts) {
      chart.resize();
      // نمای سال: ۱۲ نام ماه در عرض کم روی هم می‌افتند؛ کج می‌شوند.
      if (this.mode === 2) {
        const narrow = chart.getWidth() / 12 < 46;
        chart.setOption({ xAxis: { axisLabel: { rotate: narrow ? 45 : 0, fontSize: narrow ? 10 : 11 } } });
      }
    }
  }

  private clearCharts(): void {
    this.charts.forEach((chart) => chart.dispose());
    this.charts.length = 0;
    this.chartsHost?.nativeElement.replaceChildren();
  }
}

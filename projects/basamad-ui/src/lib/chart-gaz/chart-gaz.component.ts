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

interface GasBucket {
  index: number;
  label: string;
  from: string;
  to: string;
  started: boolean;
  complete: boolean;
  total: number;
  readings: number;
}

interface GasPeriod {
  factory: string;
  mode: PeriodMode;
  persianYear: number;
  persianMonth: number;
  periodStart: string;
  periodEnd: string;
  isComplete: boolean;
  previousStart: string;
  previousTo: string;
  total: number;
  readings: number;
  previousTotal: number;
  previousReadings: number;
  elapsedDays: number;
  allReadings: number;
  lastReadingAt: string | null;
  lastReadingAmount: number;
  readingTypeId: string;
  buckets: GasBucket[];
}

interface Summary {
  total: number;
  readings: number;
  tone: Tone;
  deltaText: string;
  previousText: string;
  dailyText: string;
  lastText: string;
}

interface ChartGazSettings extends UiReportViewBaseSetting {
  PeriodMode?: number | string;
  'نوع نمایش'?: number | string;
  'نوع نمايش'?: number | string;
}

const EMPTY_SUMMARY: Summary = { total: 0, readings: 0, tone: 'neutral', deltaText: '', previousText: '', dailyText: '', lastText: '' };
const UNIT = 'متر مکعب';

@Component({
  selector: 'bu-chart-gaz',
  templateUrl: './chart-gaz.component.html',
  styleUrls: ['./chart-gaz.component.scss'],
  standalone: false,
})
export class ChartGazComponent extends ReportViewBaseComponent<ChartGazSettings>
  implements OnChanges, DoCheck, AfterViewInit, OnDestroy {
  @ViewChild('chartHost') private chartHost?: ElementRef<HTMLElement>;

  private readonly portal = inject(PortalService);
  private readonly viewRef = inject(ChangeDetectorRef);
  private readonly hostRef = inject(ElementRef) as ElementRef<HTMLElement>;
  private viewReady = false;
  private destroyed = false;
  private chart?: echarts.ECharts;
  private resizeObserver?: ResizeObserver;
  private requestNumber = 0;
  private factoryId = '';
  private recordOpen = false;
  private readonly faNumber = new Intl.NumberFormat('fa-IR');
  private readonly faOneDecimal = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 });
  private readonly monthNames = [
    'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
    'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
  ];

  readonly unit = UNIT;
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
  period: GasPeriod | null = null;
  summary: Summary = EMPTY_SUMMARY;

  override ngOnChanges(changes: SimpleChanges): void {
    super.ngOnChanges(changes);
    let reload = false;
    if (changes['viewSetting'] || changes['moDataList']) {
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
    if (this.syncFactoryId()) reload = true;
    if (reload) void this.loadPeriod();
  }

  // برسا ممکن است moDataList را بعد از اولین bind و بدون تغییر مرجع پر کند.
  ngDoCheck(): void {
    if (this.syncFactoryId()) void this.loadPeriod();
  }

  override ngAfterViewInit(): void {
    super.ngAfterViewInit();
    this.viewReady = true;
    if (this.chartHost && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resizeChart());
      this.resizeObserver.observe(this.chartHost.nativeElement);
    }
    this.renderChart();
  }

  override onVisible(): void {
    super.onVisible();
    this.resizeChart();
    requestAnimationFrame(() => this.resizeChart());
    // برگشت از فرم ثبت قرائت (اگر رویداد ذخیره نرسید)
    if (this.recordOpen) {
      this.recordOpen = false;
      void this.loadPeriod();
    }
  }

  override ngOnDestroy(): void {
    this.destroyed = true;
    this.requestNumber++;
    this.resizeObserver?.disconnect();
    this.disposeChart();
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

  get canRecord(): boolean {
    const bw = (window as any).Bw;
    return !!this.period?.readingTypeId && typeof bw?.Form?.Show === 'function';
  }

  /** فرم تازه‌ی «مصرف گاز» (ثبت قرائت)؛ بعد از ذخیره یا بستن، نمودار دوباره خوانده می‌شود. */
  recordReading(): void {
    const bw = (window as any).Bw;
    const typeDefId = this.period?.readingTypeId;
    if (!typeDefId || typeof bw?.Form?.Show !== 'function') return;
    const events = (window as any).Ul?.FormPanelCtrlr?.EventEnum ?? {};
    const reload = (): void => {
      this.recordOpen = false;
      setTimeout(() => { if (!this.destroyed) void this.loadPeriod(); }, 400);
    };
    const handlers: Record<string, () => void> = {};
    if (events.AfterSave) handlers[events.AfterSave] = reload;
    if (events.AfterClose) handlers[events.AfterClose] = reload;
    this.recordOpen = true;
    bw.Form.Show({ TypeDefId: typeDefId, EventHandlers: handlers });
  }

  get maxPeriodsAgo(): number { return this.mode === 0 ? 520 : this.mode === 1 ? 240 : 100; }
  get periodName(): string { return this.mode === 0 ? 'هفته' : this.mode === 1 ? 'ماه' : 'سال'; }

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

  get noReadingsAtAll(): boolean { return !!this.period && !(Number(this.period.allReadings) > 0); }

  fa(value: number): string { return this.faNumber.format(Math.round(Number(value) || 0)); }
  pct(ratio: number): string { return `${this.faNumber.format(Math.round(ratio * 100))}٪`; }

  /** ۴۲٬۵۰۰ → «۴۲٫۵ هزار»؛ Intl ِ compact در lib ِ این پروژه نیست. */
  private compact(value: number): string {
    const v = Math.round(Number(value) || 0);
    if (Math.abs(v) >= 1e6) return `${this.faOneDecimal.format(v / 1e6)} میلیون`;
    if (Math.abs(v) >= 1e3) return `${this.faOneDecimal.format(v / 1e3)} هزار`;
    return this.faNumber.format(v);
  }

  private readMode(): PeriodMode {
    const setting = this.viewSetting;
    const value = Number(setting?.PeriodMode ?? setting?.['نوع نمایش'] ?? setting?.['نوع نمايش'] ?? 0);
    return value === 1 || value === 2 ? value : 0;
  }

  private async loadPeriod(): Promise<void> {
    const request = ++this.requestNumber;
    if (!this.factoryId) {
      this.reset('');
      this.loading = false;
      this.viewRef.markForCheck();
      return;
    }
    this.loading = true;
    this.error = '';
    // هم‌زمان با چرخهٔ تشخیص تغییر اجرا می‌شود؛ detectChanges ممنوع.
    this.viewRef.markForCheck();
    try {
      const raw = await this.portal.RunBlMethodAsync<string>('GetGasChart', [this.factoryId, this.mode, this.periodsAgo]);
      if (request !== this.requestNumber) return;
      const result = (typeof raw === 'string' ? JSON.parse(raw) : raw) as GasPeriod;
      if (!result || +result.mode !== this.mode || !Array.isArray(result.buckets))
        throw new Error('پاسخ نمودار معتبر نیست.');
      result.buckets = [...result.buckets].sort((a, b) => a.index - b.index);
      this.period = result;
      this.computeSummary();
      this.loading = false;
      this.refreshView();
      this.renderChart();
    } catch (error) {
      if (request !== this.requestNumber) return;
      this.reset(error instanceof Error ? error.message : 'دریافت دادهٔ مصرف گاز ناموفق بود.');
      this.loading = false;
      this.refreshView();
    } finally {
      if (request === this.requestNumber && this.loading) {
        this.loading = false;
        this.refreshView();
      }
    }
  }

  private reset(error: string): void {
    this.period = null;
    this.summary = EMPTY_SUMMARY;
    this.error = error;
    this.disposeChart();
  }

  // ---------------------------------------------------------------- خلاصه
  private computeSummary(): void {
    const p = this.period;
    if (!p) { this.summary = EMPTY_SUMMARY; return; }
    const total = Number(p.total) || 0;
    const previous = Number(p.previousTotal) || 0;
    const previousName = `${this.periodName} قبل`;

    // گاز: کمتر بهتر است؛ بیش از ۱۰٪ افزایش هشدار جدی.
    let tone: Tone = 'neutral';
    let deltaText = '';
    if (previous > 0) {
      const delta = (total - previous) / previous;
      const size = this.pct(Math.abs(delta));
      tone = delta <= 0 ? 'good' : delta <= 0.1 ? 'warning' : 'danger';
      deltaText = Math.abs(delta) < 0.005 ? `هم‌اندازه‌ی ${previousName}`
        : `${size} ${delta > 0 ? 'بیشتر' : 'کمتر'} از ${previousName}`;
    } else if (total > 0) {
      deltaText = `${previousName} مصرفی ثبت نشد`;
    }
    const previousText = previous > 0 || total > 0
      ? `${previousName}${p.isComplete ? '' : ' تا همین زمان'}: ${this.fa(previous)} ${UNIT}`
      : '';
    const days = Number(p.elapsedDays) || 0;
    const dailyText = total > 0 && days >= 1 ? `میانگین روزانه ${this.fa(total / days)} ${UNIT}` : '';
    const lastText = p.lastReadingAt
      ? `آخرین قرائت: ${this.persianDateTime(p.lastReadingAt)} · ${this.fa(p.lastReadingAmount)} ${UNIT}`
      : '';
    this.summary = { total, readings: Number(p.readings) || 0, tone, deltaText, previousText, dailyText, lastText };
  }

  // کلاس پایه OnPush است و پاسخ سرور بیرون از چرخهٔ تشخیص تغییر می‌رسد.
  private refreshView(): void {
    this.viewRef.markForCheck();
    if (this.viewReady && !this.destroyed) this.viewRef.detectChanges();
  }

  /** ردیف‌های گزارش ِ رابطه‌ی کارخانه؛ اولین ردیف کارخانه‌ی صفحه است. */
  private syncFactoryId(): boolean {
    const rows: any[] = Array.isArray(this.moDataList) ? this.moDataList : [];
    const id = rows.map((row) => row?.Karkhaneh?.Id ?? row?.Id)
      .find((value) => value !== null && value !== undefined && String(value).length > 0);
    const next = id === undefined ? '' : String(id);
    if (next === this.factoryId) return false;
    this.factoryId = next;
    return true;
  }

  // ---------------------------------------------------------------- نمودار
  private themeColors(): Record<'brand' | 'muted' | 'text' | 'line' | 'card', string> {
    const style = getComputedStyle(this.hostRef.nativeElement);
    const read = (name: string, fallback: string): string => {
      const value = style.getPropertyValue(name).trim();
      return value && !value.startsWith('color-mix') ? value : fallback;
    };
    return {
      brand: read('--mv-brand', '#b55a13'),
      muted: read('--mv-muted', '#6b6259'),
      text: read('--mv-text', '#2e2e2e'),
      line: read('--mv-line', '#e5e0da'),
      card: read('--mv-card', '#ffffff'),
    };
  }

  /** برچسب محور: هفته «ش / ۱۴»، ماه «هفته ۱ / ۸–۱۴»، سال نام ماه. */
  private axisLabel(bucket: GasBucket): string {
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

  private renderChart(): void {
    const host = this.chartHost?.nativeElement;
    if (!host) return;
    this.disposeChart();
    const p = this.period;
    if (!p) return;
    const c = this.themeColors();
    const fontFamily = getComputedStyle(this.hostRef.nativeElement).fontFamily || 'inherit';
    const buckets = p.buckets;
    this.chart = echarts.init(host);
    const anyValue = buckets.some((b) => (Number(b.total) || 0) > 0);

    this.chart.setOption({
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
          const range = `${this.persianDate(bucket.from)} ۱۷:۰۰ تا ${this.persianDate(bucket.to)} ۱۷:۰۰`;
          const state = !bucket.started ? 'هنوز شروع نشده' : !bucket.complete ? 'در جریان' : '';
          const count = bucket.readings ? ` · ${this.fa(bucket.readings)} قرائت` : ' · بی قرائت';
          return `<div dir="rtl" style="text-align:right"><b>${bucket.label}</b><br/>${range}<br/>`
            + `<b>${this.fa(bucket.total)} ${UNIT}</b>${count}${state ? '<br/>' + state : ''}</div>`;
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
        type: 'value', min: 0, minInterval: 1, splitNumber: 3,
        ...(anyValue ? {} : { max: 1 }),
        axisLabel: { color: c.muted, fontSize: 10, formatter: (v: number) => this.compact(v) },
        splitLine: { lineStyle: { color: c.line, type: 'dashed' } },
      },
      series: [
        {
          name: 'مصرف گاز', type: 'bar', barMaxWidth: 28, barCategoryGap: '30%',
          data: buckets.map((bucket) => {
            if (!bucket.started) return { value: null };
            const v = Number(bucket.total) || 0;
            const radius = v > 0 ? [4, 4, 0, 0] : 0;
            return {
              value: v,
              itemStyle: !bucket.complete && v > 0
                ? { color: this.alpha(c.brand, 0.35), borderColor: c.brand, borderWidth: 1.5, borderType: 'dashed', borderRadius: radius }
                : { color: c.brand, borderRadius: radius, borderWidth: 0 },
            };
          }),
        },
        {
          // برچسب مقدار در سری جدا و بالاتر از ستون‌ها، مثل نمودار تولید.
          name: 'جمع', type: 'scatter', symbolSize: 0, silent: true, z: 10, tooltip: { show: false },
          labelLayout: { hideOverlap: true },
          data: buckets.map((bucket) => (bucket.started && Number(bucket.total) > 0 ? Number(bucket.total) : null)),
          label: {
            show: true, position: 'top', distance: 4, fontSize: 11, color: c.text,
            textBorderColor: c.card, textBorderWidth: 2,
            formatter: (q: any) => this.compact(Number(q.value) || 0),
          },
        },
      ],
    });
    requestAnimationFrame(() => this.resizeChart());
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
  private jalali(text: string): { day: string; month: string; year: string } | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text || '');
    if (!m) return null;
    const date = new Date(+m[1], +m[2] - 1, +m[3], 12);
    const parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(date);
    const get = (type: string) => parts.find((x) => x.type === type)?.value ?? '';
    return { day: get('day'), month: get('month'), year: get('year') };
  }

  private faYear(year: number): string {
    return new Intl.NumberFormat('fa-IR', { useGrouping: false }).format(year);
  }

  private persianDate(text: string): string {
    const j = this.jalali(text);
    return j ? `${j.day} ${j.month}` : text;
  }

  private persianDateTime(text: string): string {
    const j = this.jalali(text);
    const t = /[ T](\d{2}):(\d{2})/.exec(text || '');
    const time = t ? ` ${new Intl.NumberFormat('fa-IR', { minimumIntegerDigits: 2, useGrouping: false }).format(+t[1])}:`
      + new Intl.NumberFormat('fa-IR', { minimumIntegerDigits: 2, useGrouping: false }).format(+t[2]) : '';
    return j ? `${j.day} ${j.month} ${j.year}${time}` : text;
  }

  private addDays(text: string, days: number): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
    if (!match) return text;
    const date = new Date(+match[1], +match[2] - 1, +match[3] + days, 12);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  private resizeChart(): void {
    const chart = this.chart;
    if (!chart) return;
    chart.resize();
    // نمای سال: ۱۲ نام ماه در عرض کم روی هم می‌افتند؛ کج می‌شوند.
    if (this.mode === 2) {
      const narrow = chart.getWidth() / 12 < 46;
      chart.setOption({ xAxis: { axisLabel: { rotate: narrow ? 45 : 0, fontSize: narrow ? 10 : 11 } } });
    }
  }

  private disposeChart(): void {
    this.chart?.dispose();
    this.chart = undefined;
  }
}

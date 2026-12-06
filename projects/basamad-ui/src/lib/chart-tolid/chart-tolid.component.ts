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

interface ProductionPart {
  /** اندیس در products پاسخ (ترتیب ثابت محصولات کارخانه) */
  p: number;
  bricks: number;
}

interface ProductionBucket {
  index: number;
  label: string;
  from: string;
  to: string;
  started: boolean;
  complete: boolean;
  bricks: number;
  chambers: number;
  unresolved: number;
  products: ProductionPart[];
}

interface ProductionKiln {
  id: string;
  number: number;
  title: string;
  previousBricks: number;
  buckets: ProductionBucket[];
}

interface ProductionPeriod {
  factory: string;
  mode: PeriodMode;
  persianYear: number;
  persianMonth: number;
  periodStart: string;
  periodEnd: string;
  isComplete: boolean;
  previousStart: string;
  previousTo: string;
  products: { name: string; perChamber: number }[];
  kilns: ProductionKiln[];
}

interface Summary {
  bricks: number;
  chambers: number;
  unresolved: number;
  tone: Tone;
  deltaText: string;
  previousText: string;
}

interface ShareRow {
  id: string;
  name: string;
  bricks: number;
  chambers: number;
  share: number;
  color: string;
}

interface ChartTolidSettings extends UiReportViewBaseSetting {
  PeriodMode?: number | string;
  'نوع نمایش'?: number | string;
  'نوع نمايش'?: number | string;
}

const EMPTY_SUMMARY: Summary = { bricks: 0, chambers: 0, unresolved: 0, tone: 'neutral', deltaText: '', previousText: '' };

// رنگ محصولات به ترتیب ثابت (اولی رنگ سازمان)؛ با validate_palette ِ dataviz سنجیده شده.
const PRODUCT_COLORS = ['#b55a13', '#2a78d6', '#1baf7a', '#eda100', '#6250d6', '#e87ba4'];

@Component({
  selector: 'bu-chart-tolid',
  templateUrl: './chart-tolid.component.html',
  styleUrls: ['./chart-tolid.component.scss'],
  standalone: false,
})
export class ChartTolidComponent extends ReportViewBaseComponent<ChartTolidSettings>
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
  private readonly faOneDecimal = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 });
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
  period: ProductionPeriod | null = null;
  visibleKilns: ProductionKiln[] = [];
  summary: Summary = EMPTY_SUMMARY;
  kilnRows: ShareRow[] = [];
  productRows: ShareRow[] = [];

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
    if (this.syncKilnIds()) reload = true;
    if (reload) void this.loadPeriod();
  }

  // برسا ممکن است moDataList را بعد از اولین bind و بدون تغییر مرجع پر کند.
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
    if (!this.reportKilnIds.length) {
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
      const raw = await this.portal.RunBlMethodAsync<string>('GetProductionChart',
        [this.reportKilnIds[0], this.mode, this.periodsAgo]);
      if (request !== this.requestNumber) return;
      const result = (typeof raw === 'string' ? JSON.parse(raw) : raw) as ProductionPeriod;
      if (!result || +result.mode !== this.mode || !Array.isArray(result.kilns))
        throw new Error('پاسخ نمودار معتبر نیست.');
      result.products = Array.isArray(result.products) ? result.products : [];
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
      this.reset(error instanceof Error ? error.message : 'دریافت دادهٔ تولید ناموفق بود.');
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
    this.visibleKilns = [];
    this.summary = EMPTY_SUMMARY;
    this.kilnRows = [];
    this.productRows = [];
    this.error = error;
    this.clearCharts();
  }

  // ---------------------------------------------------------------- خلاصه
  private productColor(index: number): string {
    return index === 0 ? this.themeColors().brand : PRODUCT_COLORS[index % PRODUCT_COLORS.length];
  }

  private productName(index: number): string {
    return this.period?.products[index]?.name || 'محصول';
  }

  private computeSummary(): void {
    const p = this.period;
    let bricks = 0;
    let chambers = 0;
    let unresolved = 0;
    let previous = 0;
    const byProduct = new Map<number, number>();
    const kilns = this.visibleKilns.map((kiln) => {
      let b = 0;
      let c = 0;
      for (const bucket of kiln.buckets) {
        b += Number(bucket.bricks) || 0;
        c += Number(bucket.chambers) || 0;
        unresolved += Number(bucket.unresolved) || 0;
        for (const part of bucket.products || []) byProduct.set(part.p, (byProduct.get(part.p) ?? 0) + (Number(part.bricks) || 0));
      }
      bricks += b;
      chambers += c;
      previous += Number(kiln.previousBricks) || 0;
      return { id: String(kiln.id), name: this.kilnName(kiln), bricks: b, chambers: c, share: 0, color: '' };
    });
    const maxKiln = Math.max(0, ...kilns.map((k) => k.bricks));
    this.kilnRows = kilns.map((k) => ({ ...k, share: maxKiln > 0 ? k.bricks / maxKiln : 0 }));
    this.productRows = [...byProduct.entries()].filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([index, value]) => ({
        id: String(index), name: this.productName(index), bricks: value, chambers: 0,
        share: bricks > 0 ? value / bricks : 0, color: this.productColor(index),
      }));

    // مقایسه با بازه‌ی قبل (برای بازه‌ی جاری تا همین لحظه‌ی آن)
    const previousName = `${this.periodName} قبل`;
    const sameTime = p && !p.isComplete;
    let tone: Tone = 'neutral';
    let deltaText = '';
    if (previous > 0) {
      const delta = (bricks - previous) / previous;
      const size = this.pct(Math.abs(delta));
      tone = delta >= 0 ? 'good' : delta >= -0.1 ? 'warning' : 'danger';
      deltaText = Math.abs(delta) < 0.005 ? `هم‌اندازه‌ی ${previousName}`
        : `${size} ${delta > 0 ? 'بیشتر' : 'کمتر'} از ${previousName}`;
    } else if (bricks > 0) {
      deltaText = `${previousName} تولیدی ثبت نشد`;
    }
    const previousText = previous > 0 || bricks > 0
      ? `${previousName}${sameTime ? ' تا همین زمان' : ''}: ${this.fa(previous)} قالب`
      : '';
    this.summary = { bricks, chambers, unresolved, tone, deltaText, previousText };
  }

  private kilnName(kiln: ProductionKiln): string {
    return kiln.number ? `کوره ${this.fa(kiln.number)}` : (kiln.title || 'کوره');
  }

  // کلاس پایه OnPush است و پاسخ سرور بیرون از چرخهٔ تشخیص تغییر می‌رسد.
  private refreshView(): void {
    this.viewRef.markForCheck();
    if (this.viewReady && !this.destroyed) this.viewRef.detectChanges();
  }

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
  private axisLabel(bucket: ProductionBucket): string {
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
      meta.textContent = row ? `${this.fa(row.bricks)} قالب · ${this.fa(row.chambers)} قمیر` : '';
      head.append(name, meta);
      const div = document.createElement('div');
      div.className = 'mv-kiln-chart';
      card.append(head, div);
      host.appendChild(card);

      const chart = echarts.init(div);
      this.charts.push(chart);
      const buckets = kiln.buckets;
      const value = (bucket: ProductionBucket, index: number): number =>
        Number(bucket.products?.find((part) => part.p === index)?.bricks) || 0;
      // فقط محصولاتی که در این کوره و این بازه تولید دارند؛ ترتیب ثابت = رنگ ثابت.
      const usedSet = new Set<number>();
      for (const bucket of buckets) for (const part of bucket.products || []) usedSet.add(part.p);
      const used = [...usedSet].sort((a, b) => a - b);
      // بالاترین تکه‌ی هر ستون گوشه‌ی گرد می‌گیرد.
      const topOf = buckets.map((bucket) => [...used].reverse().find((index) => value(bucket, index) > 0));

      const series: any[] = used.map((productIndex) => {
        const color = this.productColor(productIndex);
        return {
          name: this.productName(productIndex), type: 'bar', stack: 'bricks', barMaxWidth: 28, barCategoryGap: '30%',
          data: buckets.map((bucket, i) => {
            if (!bucket.started) return { value: null };
            const v = value(bucket, productIndex);
            const radius = topOf[i] === productIndex ? [4, 4, 0, 0] : 0;
            return {
              value: v || null,
              itemStyle: !bucket.complete
                ? { color: this.alpha(color, 0.35), borderColor: color, borderWidth: 1.5, borderType: 'dashed', borderRadius: radius }
                : { color, borderColor: c.card, borderWidth: 1, borderRadius: radius },
            };
          }),
        };
      });
      if (!series.length) {
        // بی تولید: محور خالی با «۰» تا کاربر بداند بازه خالی است، نه خراب.
        series.push({ name: 'تولید', type: 'bar', data: buckets.map((b) => (b.started ? 0 : null)), itemStyle: { color: c.brand } });
      } else {
        // برچسب جمع در سری جدا و بالاتر از همه‌ی ستون‌ها (z): در کارت باریک ِ نمای سال «۲٫۲ میلیون» زیر ستون بلندترِ
        // کناری می‌رفت. برچسبِ هم‌پوشان با برچسب دیگر پنهان می‌شود؛ عدد در tooltip هست.
        series.push({
          name: 'جمع', type: 'scatter', symbolSize: 0, silent: true, z: 10, tooltip: { show: false },
          labelLayout: { hideOverlap: true },
          data: buckets.map((bucket) => (bucket.started && bucket.bricks > 0 ? bucket.bricks : null)),
          label: {
            show: true, position: 'top', distance: 4, fontSize: 11, color: c.text,
            textBorderColor: c.card, textBorderWidth: 2,
            formatter: (p: any) => this.compact(Number(p.value) || 0),
          },
        });
      }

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
            const range = `${this.persianDate(bucket.from)} ۱۷:۰۰ تا ${this.persianDate(bucket.to)} ۱۷:۰۰`;
            const state = !bucket.started ? 'هنوز شروع نشده' : !bucket.complete ? 'در جریان' : '';
            const lines = used.map((index) => ({ index, v: value(bucket, index) })).filter((x) => x.v > 0)
              .map((x) => `<span style="display:inline-block;width:8px;height:8px;border-radius:2px;margin-left:6px;background:${this.productColor(x.index)}"></span>`
                + `${this.productName(x.index)}: ${this.fa(x.v)}`);
            const extra = bucket.unresolved ? `<br/>${this.fa(bucket.unresolved)} قمیر بی محصول مشخص` : '';
            return `<div dir="rtl" style="text-align:right"><b>${bucket.label}</b><br/>${range}<br/>`
              + `${lines.length ? lines.join('<br/>') + '<br/>' : ''}`
              + `<b>جمع: ${this.fa(bucket.bricks)} قالب</b> · ${this.fa(bucket.chambers)} قمیر${extra}`
              + `${state ? '<br/>' + state : ''}</div>`;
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
          axisLabel: { color: c.muted, fontSize: 10, formatter: (v: number) => this.compact(v) },
          splitLine: { lineStyle: { color: c.line, type: 'dashed' } },
        },
        series,
      });
    }
    requestAnimationFrame(() => this.resizeCharts());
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

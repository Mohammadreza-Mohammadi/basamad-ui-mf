import { ChangeDetectionStrategy, Component, OnChanges, OnInit, SimpleChanges } from '@angular/core';
import { SafeResourceUrl } from '@angular/platform-browser';
import { FieldBaseComponent } from 'barsa-novin-ray-core';
import { takeUntil } from 'rxjs/operators';

/**
 * کنترل فیلد «لینک ویدیو»: لینک آپارات ⇒ پخش‌کننده‌ی آپارات.
 * در حالت ویرایش جعبه‌ی لینک + پیش‌نمایش؛ در حالت فقط‌خواندنی فقط پخش‌کننده.
 * آدرس قاب فقط از «شناسه‌ی ویدیو»ی سنجیده ساخته می‌شود، نه از متن خام کاربر.
 */
@Component({
  selector: 'bu-aparat-video',
  templateUrl: './aparat-video.component.html',
  styleUrls: ['./aparat-video.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class AparatVideoComponent extends FieldBaseComponent implements OnInit, OnChanges {
  locked = false;
  text = '';
  embedUrl: SafeResourceUrl | null = null;
  invalid = false;

  /** لینک صفحه‌ی ویدیو، لینک embed یا کد embed ِ آپارات ⇒ شناسه‌ی ویدیو. */
  static aparatHash(input: unknown): string | null {
    const s = String(input ?? '').trim();
    if (!s) return null;
    const patterns = [
      /aparat\.com\/v\/([A-Za-z0-9]+)/i,
      /videohash\/([A-Za-z0-9]+)/i,
      /aparat\.com\/embed\/([A-Za-z0-9]+)/i,
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(s);
      if (match && /^[A-Za-z0-9]{1,40}$/.test(match[1])) return match[1];
    }
    return null;
  }

  override ngOnInit(): void {
    super.ngOnInit();
    this.disableOrReadonly$.pipe(takeUntil(this._onDestroy$)).subscribe((locked) => {
      this.locked = !!locked;
      this._cdr.markForCheck();
    });
    this.compute(this.value);
  }

  override ngOnChanges(changes: SimpleChanges): void {
    super.ngOnChanges(changes);
    if (changes['value']) this.compute(this.value);
  }

  onChange(event: Event): void {
    if (this.locked) return;
    const next = (event.target as HTMLInputElement).value.trim();
    this.compute(next);
    this.valueChange.emit(next || null);
  }

  protected override _setValue(value: any): void {
    this.compute(value);
    super._setValue(value);
  }

  private compute(value: unknown): void {
    this.text = value === null || value === undefined ? '' : String(value);
    const hash = AparatVideoComponent.aparatHash(this.text);
    this.invalid = !!this.text.trim() && !hash;
    this.embedUrl = hash
      ? this._domSanitizer.bypassSecurityTrustResourceUrl(`https://www.aparat.com/video/video/embed/videohash/${hash}/vt/frame`)
      : null;
    this._cdr.markForCheck();
  }
}

import { Component } from '@angular/core';
import { ChartGazComponent } from '../chart-gaz/chart-gaz.component';

/** صفحه‌ی «مصرف برق»: همان نمودار مصرف گاز، از BL ِ GetElectricityChart (ركوردهاي «مصرف برق»). */
@Component({
  selector: 'bu-chart-bargh',
  templateUrl: '../chart-gaz/chart-gaz.component.html',
  styleUrls: ['../chart-gaz/chart-gaz.component.scss'],
  standalone: false,
})
export class ChartBarghComponent extends ChartGazComponent {
  protected override blMethod = 'GetElectricityChart';
  override kindName = 'مصرف برق';
  override unit = 'کیلووات‌ساعت';
}

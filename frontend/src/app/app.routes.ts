import { Routes } from '@angular/router';
import { authGuard } from './core/auth.guard';
import { ShellComponent } from './layout/shell.component';
import { LandingComponent } from './pages/landing/landing.component';
import { LoginComponent } from './pages/login/login.component';
import { DashboardComponent } from './pages/dashboard/dashboard.component';
import { CsvAnalyzerComponent } from './pages/csv-analyzer/csv-analyzer.component';
import { MonitoringComponent } from './pages/monitoring/monitoring.component';
import { SimulatorComponent } from './pages/simulator/simulator.component';
import { QualityComponent } from './pages/quality/quality.component';
import { IncidentsComponent } from './pages/incidents/incidents.component';
import { RecoveryComponent } from './pages/recovery/recovery.component';
import { QuarantineComponent } from './pages/quarantine/quarantine.component';
import { AssistantComponent } from './pages/assistant/assistant.component';
import { AlertsComponent } from './pages/alerts/alerts.component';
import { ReportsComponent } from './pages/reports/reports.component';
import { IntegrationsComponent } from './pages/integrations/integrations.component';
import { StubComponent } from './pages/stub/stub.component';

export const routes: Routes = [
  { path: '', component: LandingComponent },
  { path: 'login', component: LoginComponent },
  {
    path: '', component: ShellComponent, canActivate: [authGuard],
    children: [
      { path: 'dashboard', component: DashboardComponent },
      { path: 'pipelines', component: StubComponent, data: { title: 'Pipelines', icon: 'git-branch' } },
      { path: 'monitoring', component: MonitoringComponent },
      { path: 'csv-analyzer', component: CsvAnalyzerComponent },
      { path: 'quality', component: QualityComponent },
      { path: 'incidents', component: IncidentsComponent },
      { path: 'assistant', component: AssistantComponent },
      { path: 'recovery', component: RecoveryComponent },
      { path: 'quarantine', component: QuarantineComponent },
      { path: 'alerts', component: AlertsComponent },
      { path: 'analytics', component: StubComponent, data: { title: 'Analytics', icon: 'bar-chart' } },
      { path: 'reports', component: ReportsComponent },
      { path: 'history', component: StubComponent, data: { title: 'History', icon: 'history' } },
      { path: 'simulator', component: SimulatorComponent },
      { path: 'integrations', component: IntegrationsComponent },
      { path: 'settings', component: StubComponent, data: { title: 'Settings', icon: 'settings' } },
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
    ],
  },
  { path: '**', redirectTo: '' },
];

import type {TelemetrySnapshot} from '../types.ts';

export interface SystemAlertItem {
  severity: 'error' | 'warning';
  title: string;
  detail: string;
}

export interface SystemAlertsSummary {
  errorCount: number;
  warningCount: number;
  totalCount: number;
  statusLabel: 'CRITICAL' | 'WARNING' | 'ALL CLEAR';
  items: SystemAlertItem[];
}

export function collectSystemAlerts(telemetry?: TelemetrySnapshot | null): SystemAlertsSummary {
  if (!telemetry) {
    return {
      errorCount: 0,
      warningCount: 0,
      totalCount: 0,
      statusLabel: 'ALL CLEAR',
      items: [],
    };
  }

  const items: SystemAlertItem[] = [];

  if (telemetry.array && !telemetry.array.parityValid) {
    items.push({
      severity: 'error',
      title: 'Storage Parity / Pool Attention',
      detail: `Array state: ${telemetry.array.state}`,
    });
  }

  for (const pool of telemetry.zfsPools ?? []) {
    if (pool.health !== 'ONLINE') {
      items.push({
        severity: pool.health === 'FAULTED' ? 'error' : 'warning',
        title: `ZFS Pool ${pool.name}`,
        detail: `Health: ${pool.health}`,
      });
    }
  }

  for (const disk of telemetry.disks ?? []) {
    if (disk.smartStatus === 'FAILED' || disk.errors > 0) {
      items.push({
        severity: 'error',
        title: `Drive ${disk.name} (${disk.device})`,
        detail: `${disk.smartStatus} · ${disk.errors} errors`,
      });
    } else if (disk.smartStatus === 'WARNING') {
      items.push({
        severity: 'warning',
        title: `Drive ${disk.name} SMART Warning`,
        detail: `${disk.model || disk.device} · ${disk.tempC}°C`,
      });
    } else if (disk.spinState !== 'standby' && disk.tempC >= 52) {
      items.push({
        severity: disk.tempC >= 60 ? 'error' : 'warning',
        title: `Drive ${disk.name} High Temp`,
        detail: `${disk.tempC}°C`,
      });
    }
  }

  if (telemetry.ups?.connected && telemetry.ups.status === 'ONBATT') {
    items.push({
      severity: 'error',
      title: 'UPS Running On Battery',
      detail: `${telemetry.ups.batteryPercent}% · ${telemetry.ups.runtimeMinutes}m left`,
    });
  }

  if ((telemetry.system?.cpuTempC ?? 0) >= 85) {
    items.push({
      severity: telemetry.system.cpuTempC >= 95 ? 'error' : 'warning',
      title: 'High CPU Temperature',
      detail: `${telemetry.system.cpuTempC}°C`,
    });
  }

  const hostAlerts = Math.max(0, telemetry.alertsCount ?? 0);
  if (hostAlerts > 0 && items.length < hostAlerts) {
    items.push({
      severity: 'warning',
      title: `${hostAlerts} Active Host Alert${hostAlerts === 1 ? '' : 's'}`,
      detail: telemetry.sourceLabel || 'Check NAS system notifications',
    });
  }

  const errorCount = items.filter((i) => i.severity === 'error').length;
  const warningCount = items.filter((i) => i.severity === 'warning').length;
  const totalCount = Math.max(items.length, hostAlerts);

  return {
    errorCount,
    warningCount,
    totalCount,
    statusLabel: errorCount > 0 ? 'CRITICAL' : totalCount > 0 ? 'WARNING' : 'ALL CLEAR',
    items,
  };
}

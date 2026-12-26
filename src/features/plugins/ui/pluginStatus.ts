import type { PluginSummary } from '@/engine/plugins/types';
import type { StatusTone } from '@/shared/ui/StatusPill';

/**
 * Canonical status label/tone for plugin surfaces. The manager and detail
 * screens share these so the same registry state never reads differently
 * depending on where the user sees it.
 */
export function pluginStatusTone(summary: PluginSummary): StatusTone {
  if (summary.legacy || summary.status === 'error') {
    return 'danger';
  }

  switch (summary.status) {
    case 'running':
      return 'success';
    case 'available':
      return 'accent';
    case 'installed':
    case 'enabled':
      return 'info';
    case 'enabling':
    case 'starting':
    case 'stopping':
    case 'updating':
    case 'installing':
    case 'uninstalling':
      return 'warning';
    default:
      return 'neutral';
  }
}

export function pluginStatusLabel(summary: PluginSummary): string {
  if (summary.legacy) {
    return 'Legacy';
  }

  switch (summary.status) {
    case 'enabling':
      return 'Enabling…';
    case 'starting':
      return 'Starting…';
    case 'stopping':
      return 'Stopping…';
    case 'updating':
      return 'Updating…';
    case 'installing':
      return 'Installing…';
    case 'uninstalling':
      return 'Uninstalling…';
    case 'enabled':
      return 'Enabled';
    case 'discovered':
      return 'Discovered';
    case 'running':
      return 'Running';
    case 'disabled':
      return 'Disabled';
    case 'error':
      return 'Error';
    case 'available':
      return 'Available';
    case 'installed':
      return 'Installed';
    default:
      return summary.status;
  }
}

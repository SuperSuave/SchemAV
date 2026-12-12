import React, { useState } from 'react';
import {
  LocationGroup,
  LocationZoneBorderStyle,
  LocationZoneKind,
  PlacedDevice,
} from '../types/cad';
import {
  LOCATION_ZONE_DEFAULT_COLOR,
  LOCATION_ZONE_KIND_LABELS,
  LOCATION_ZONE_SWATCHES,
} from '../utils/locationGroups';
import { renderLocationKindIcon } from './LocationZoneLayer';
import {
  Lock,
  Maximize2,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  Button,
  Input,
  Label,
  Surface,
  Switch,
  ToggleButton,
  ToggleButtonGroup,
} from '@heroui/react';
import { AppSelect } from './ui/HeroHelpers';

interface LocationZoneInspectorPanelProps {
  zone: LocationGroup;
  enclosedDevices: PlacedDevice[];
  onUpdateZone: (
    id: string,
    updates: Partial<LocationGroup>,
    options?: { syncMemberLocations?: boolean }
  ) => void;
  onFitToEnclosed: (id: string) => void;
  onDeleteZone: (id: string) => void;
  onSelectDevice: (deviceId: string) => void;
  onClose: () => void;
}

const KIND_OPTIONS: Array<{ value: LocationZoneKind; label: string }> = (
  Object.keys(LOCATION_ZONE_KIND_LABELS) as LocationZoneKind[]
).map((key) => ({
  value: key,
  label: LOCATION_ZONE_KIND_LABELS[key],
}));

export const LocationZoneInspectorPanel: React.FC<LocationZoneInspectorPanelProps> = ({
  zone,
  enclosedDevices,
  onUpdateZone,
  onFitToEnclosed,
  onDeleteZone,
  onSelectDevice,
  onClose,
}) => {
  const [syncMemberLocations, setSyncMemberLocations] = useState(true);
  const activeColor = zone.color || LOCATION_ZONE_DEFAULT_COLOR;

  return (
    <Surface
      data-testid="location-zone-inspector"
      data-canvas-hud="true"
      className="absolute top-4 right-4 bg-surface/95 border border-border rounded-xl p-3.5 shadow-2xl w-80 max-h-[calc(100%-2rem)] overflow-y-auto z-35 text-xs backdrop-blur-md"
    >
      {/* Header */}
      <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-separator gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span style={{ color: activeColor }} className="shrink-0">
            {renderLocationKindIcon(zone.kind, 'w-3.5 h-3.5')}
          </span>
          <div className="min-w-0">
            <div className="font-semibold text-foreground truncate">Location Zone</div>
            <div className="text-[10px] font-mono tabular-nums text-muted">
              {enclosedDevices.length} {enclosedDevices.length === 1 ? 'device' : 'devices'} ·{' '}
              {zone.width}×{zone.height}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            isIconOnly
            size="sm"
            variant="danger-soft"
            onPress={() => onDeleteZone(zone.id)}
            aria-label="Delete Location Zone (Keep Devices)"
            className="h-7 w-7 min-w-7"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            onPress={onClose}
            aria-label="Close Location Zone Inspector"
            className="h-7 w-7 min-w-7 text-muted"
          >
            <X className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      <div className="space-y-3">
        {/* Zone Name */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label className="text-[11px] font-medium text-muted">Location Name</Label>
            {enclosedDevices.length > 0 && (
              <label className="flex items-center gap-1.5 text-[10px] text-muted cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={syncMemberLocations}
                  onChange={(e) => setSyncMemberLocations(e.target.checked)}
                  className="accent-sky-400 rounded"
                />
                <span>Sync devices</span>
              </label>
            )}
          </div>
          <Input
            type="text"
            aria-label="Location Zone Name"
            value={zone.name}
            onChange={(e) =>
              onUpdateZone(
                zone.id,
                { name: e.target.value },
                { syncMemberLocations }
              )
            }
            placeholder="e.g. AV Rack 01, Instructor Lectern"
            className="w-full h-8 text-xs px-2.5 font-medium"
          />
        </div>

        {/* Subtitle / Room Reference & Zone Type */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label className="text-[11px] font-medium text-muted block mb-1">
              Room / Ref Note
            </Label>
            <Input
              type="text"
              aria-label="Location Room or Reference Note"
              value={zone.subtitle || ''}
              onChange={(e) => onUpdateZone(zone.id, { subtitle: e.target.value })}
              placeholder="e.g. IDF 104B"
              className="w-full h-7.5 text-xs px-2 font-mono"
            />
          </div>
          <div>
            <Label className="text-[11px] font-medium text-muted block mb-1">
              Location Type
            </Label>
            <AppSelect
              ariaLabel="Location Zone Type"
              value={zone.kind}
              onChange={(val) => onUpdateZone(zone.id, { kind: val as LocationZoneKind })}
              options={KIND_OPTIONS}
              size="xs"
            />
          </div>
        </div>

        {/* Boundary Line Style */}
        <div className="space-y-1.5">
          <Label className="text-[11px] font-medium text-muted block">
            AVIXA Boundary Line
          </Label>
          <ToggleButtonGroup
            aria-label="Location Boundary Line Style"
            selectionMode="single"
            disallowEmptySelection
            isDetached
            size="sm"
            selectedKeys={new Set([zone.borderStyle || 'dashed'])}
            onSelectionChange={(keys) => {
              const style = Array.from(keys)[0] as LocationZoneBorderStyle | undefined;
              if (style) onUpdateZone(zone.id, { borderStyle: style });
            }}
            className="w-full grid grid-cols-4 bg-background p-1 gap-1 rounded-lg border border-border [&_.toggle-button]:rounded-md [&_.toggle-button]:[--toggle-button-bg:transparent] [&_.toggle-button]:[--toggle-button-bg-hover:rgba(30,41,59,0.7)] [&_.toggle-button]:[--toggle-button-fg:var(--muted)]"
          >
            <ToggleButton
              id="dashed"
              className="h-6.5 px-1 text-[10.5px] justify-center whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(2,132,199,0.22)] [--toggle-button-fg-selected:#7dd3fc]"
            >
              Dashed
            </ToggleButton>
            <ToggleButton
              id="dash-dot"
              className="h-6.5 px-1 text-[10.5px] justify-center whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(2,132,199,0.22)] [--toggle-button-fg-selected:#7dd3fc]"
            >
              Dash-Dot
            </ToggleButton>
            <ToggleButton
              id="dotted"
              className="h-6.5 px-1 text-[10.5px] justify-center whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(2,132,199,0.22)] [--toggle-button-fg-selected:#7dd3fc]"
            >
              Dotted
            </ToggleButton>
            <ToggleButton
              id="solid"
              className="h-6.5 px-1 text-[10.5px] justify-center whitespace-nowrap hover:text-foreground [--toggle-button-bg-selected:rgba(2,132,199,0.22)] [--toggle-button-fg-selected:#7dd3fc]"
            >
              Solid
            </ToggleButton>
          </ToggleButtonGroup>
        </div>

        {/* Accent Swatch */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label className="text-[11px] font-medium text-muted">Boundary Color</Label>
            <span className="text-[10px] font-mono text-muted">
              {LOCATION_ZONE_SWATCHES.find((s) => s.hex === activeColor)?.label || activeColor}
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {LOCATION_ZONE_SWATCHES.map((swatch) => {
              const isSelected = activeColor.toLowerCase() === swatch.hex.toLowerCase();
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  title={swatch.label}
                  aria-label={`Set location zone color to ${swatch.label}`}
                  onClick={() => onUpdateZone(zone.id, { color: swatch.hex })}
                  style={{ backgroundColor: swatch.hex }}
                  className={`w-5 h-5 rounded-full border-2 transition-transform cursor-pointer ${
                    isSelected
                      ? 'border-white scale-110 shadow-sm'
                      : 'border-transparent hover:scale-105'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Behavior & Display Toggles */}
        <div className="pt-2 border-t border-separator space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-foreground">Subtle Zone Tint</span>
            <Switch
              isSelected={zone.showFill !== false}
              onChange={(val) => onUpdateZone(zone.id, { showFill: val })}
              aria-label="Toggle subtle zone fill tint"
              size="sm"
            >
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs text-foreground">Auto-Assign on Drop</span>
            <Switch
              isSelected={zone.autoAssignOnDrop !== false}
              onChange={(val) => onUpdateZone(zone.id, { autoAssignOnDrop: val })}
              aria-label="Automatically assign device location when dropped into zone"
              size="sm"
            >
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch>
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {zone.locked ? (
                <Lock className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Unlock className="w-3.5 h-3.5 text-muted" />
              )}
              <span className="text-xs text-foreground">Lock Boundary Frame</span>
            </div>
            <Switch
              isSelected={Boolean(zone.locked)}
              onChange={(val) => onUpdateZone(zone.id, { locked: val })}
              aria-label="Lock location zone boundary position and size"
              size="sm"
            >
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
            </Switch>
          </div>
        </div>

        {/* Quick Fit Action */}
        <div className="pt-2 border-t border-separator flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            fullWidth
            isDisabled={enclosedDevices.length === 0 || Boolean(zone.locked)}
            onPress={() => onFitToEnclosed(zone.id)}
            className="h-7.5 text-[11px] font-medium rounded-lg border border-border bg-background hover:bg-surface-tertiary gap-1.5 whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>Fit to Enclosed Devices</span>
          </Button>
        </div>

        {/* Enclosed Member Devices */}
        <div className="pt-2 border-t border-separator space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-muted">Enclosed Equipment</span>
            <span className="font-mono tabular-nums text-muted">
              {enclosedDevices.length}
            </span>
          </div>

          {enclosedDevices.length === 0 ? (
            <div className="text-[11px] text-muted py-2">
              No devices inside this boundary yet. Drag any device into the frame to assign it.
            </div>
          ) : (
            <div className="divide-y divide-separator/70 max-h-40 overflow-y-auto border-t border-separator/50">
              {enclosedDevices.map((dev) => (
                <button
                  key={dev.id}
                  type="button"
                  onClick={() => onSelectDevice(dev.id)}
                  className="w-full py-1.5 px-1 flex items-center justify-between gap-2 text-left hover:bg-surface-secondary/70 rounded transition-colors cursor-pointer"
                >
                  <div className="min-w-0 flex items-center gap-1.5">
                    <span className="font-mono text-[10.5px] font-semibold text-sky-300 shrink-0">
                      {dev.deviceTag || 'DEV'}
                    </span>
                    <span className="text-[11px] text-foreground truncate">
                      {dev.customName || dev.productName || dev.model}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-muted truncate max-w-[96px] shrink-0">
                    {dev.location || 'Unassigned'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <p className="text-[10px] text-muted pt-1 border-t border-separator/60">
          Hold <span className="font-mono text-foreground/80">Alt</span> while dragging the boundary to move only the frame. Deleting the zone keeps all devices.
        </p>
      </div>
    </Surface>
  );
};

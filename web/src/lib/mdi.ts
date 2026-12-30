// Curated Material Design Icons (@mdi/js, Apache-2.0) for floor plans and the icon row. Only these names are
// bundled (tree-shaken); an unknown name from an imported HA dashboard falls back to the entity kind's icon.
// Names are HA's (`mdi:lamp`); the server only checks the pattern, so adding one here needs no backend change.
import {
  mdiInboxOutline, mdiGiftOutline, mdiImageOutline,
  mdiCartOutline,
  mdiNoteOutline,
  mdiCalendarBlankOutline,
  mdiTimerOutline,
  mdiCheckCircleOutline,
  mdiAccountGroupOutline,
  mdiViewGridOutline,
  mdiChartLine,
  mdiLamp,
  mdiLightbulb,
  mdiLightbulbOutline,
  mdiLightbulbMultiple,
  mdiLightbulbGroup,
  mdiFloorPlan,
  mdiCctv,
  mdiCeilingLight,
  mdiFloorLamp,
  mdiDeskLamp,
  mdiWallSconce,
  mdiStringLights,
  mdiLedStripVariant,
  mdiLightSwitch,
  mdiToggleSwitchVariant,
  mdiToggleSwitchVariantOff,
  mdiPowerSocketEu,
  mdiPowerPlug,
  mdiCoffee,
  mdiCoffeeMaker,
  mdiKettle,
  mdiFridge,
  mdiStove,
  mdiWashingMachine,
  mdiTumbleDryer,
  mdiDishwasher,
  mdiMicrowave,
  mdiFan,
  mdiAirConditioner,
  mdiAirPurifier,
  mdiRadiator,
  mdiHeatPump,
  mdiThermostat,
  mdiThermometer,
  mdiWaterPercent,
  mdiWaterBoiler,
  mdiWater,
  mdiFlash,
  mdiLightningBolt,
  mdiBattery,
  mdiBrightness5,
  mdiWeatherSunny,
  mdiTelevision,
  mdiTelevisionBox,
  mdiSpeaker,
  mdiCast,
  mdiMonitor,
  mdiDesktopTower,
  mdiRouterWireless,
  mdiPrinter,
  mdiPineTree,
  mdiFlower,
  mdiWateringCanOutline,
  mdiMirrorRectangle,
  mdiHome,
  mdiHomeHeart,
  mdiSofa,
  mdiBed,
  mdiShower,
  mdiToilet,
  mdiDoor,
  mdiDoorOpen,
  mdiWindowClosed,
  mdiWindowOpen,
  mdiGarage,
  mdiMotionSensor,
  mdiHomeAccount,
  mdiSmokeDetector,
  mdiFire,
  mdiSnowflake,
  mdiTimerSand,
  mdiStarCircle,
  mdiPalette,
  mdiCheckboxMarkedCircleOutline,
  mdiRobotVacuum,
  mdiBlinds,
  mdiCurtains,
  mdiCamera,
  mdiBell,
  mdiGamepadVariant,
  mdiGoogle,
  mdiPlus,
  mdiCarElectric,
  mdiSolarPower,
  mdiTransmissionTower,
  mdiHomeLightningBolt,
  mdiLock,
  mdiLockOpenVariant,
  mdiBatteryCharging,
} from '@mdi/js';

export const MDI: Record<string, string> = {
  'lamp': mdiLamp,
  'lightbulb': mdiLightbulb,
  'lightbulb-outline': mdiLightbulbOutline,
  'lightbulb-multiple': mdiLightbulbMultiple,
  'lightbulb-group': mdiLightbulbGroup,
  'floor-plan': mdiFloorPlan,
  'cctv': mdiCctv,
  'ceiling-light': mdiCeilingLight,
  'floor-lamp': mdiFloorLamp,
  'desk-lamp': mdiDeskLamp,
  'wall-sconce': mdiWallSconce,
  'string-lights': mdiStringLights,
  'led-strip-variant': mdiLedStripVariant,
  'light-switch': mdiLightSwitch,
  'toggle-switch-variant': mdiToggleSwitchVariant,
  'toggle-switch-variant-off': mdiToggleSwitchVariantOff,
  'power-socket-eu': mdiPowerSocketEu,
  'power-plug': mdiPowerPlug,
  'coffee': mdiCoffee,
  'coffee-maker': mdiCoffeeMaker,
  'kettle': mdiKettle,
  'fridge': mdiFridge,
  'stove': mdiStove,
  'washing-machine': mdiWashingMachine,
  'tumble-dryer': mdiTumbleDryer,
  'dishwasher': mdiDishwasher,
  'microwave': mdiMicrowave,
  'fan': mdiFan,
  'air-conditioner': mdiAirConditioner,
  'air-purifier': mdiAirPurifier,
  'radiator': mdiRadiator,
  'heat-pump': mdiHeatPump,
  'thermostat': mdiThermostat,
  'thermometer': mdiThermometer,
  'water-percent': mdiWaterPercent,
  'water-boiler': mdiWaterBoiler,
  'water': mdiWater,
  'flash': mdiFlash,
  'lightning-bolt': mdiLightningBolt,
  'battery': mdiBattery,
  'brightness-5': mdiBrightness5,
  'weather-sunny': mdiWeatherSunny,
  'television': mdiTelevision,
  'television-box': mdiTelevisionBox,
  'speaker': mdiSpeaker,
  'cast': mdiCast,
  'monitor': mdiMonitor,
  'desktop-tower': mdiDesktopTower,
  'router-wireless': mdiRouterWireless,
  'printer': mdiPrinter,
  'pine-tree': mdiPineTree,
  'flower': mdiFlower,
  'watering-can-outline': mdiWateringCanOutline,
  'mirror-rectangle': mdiMirrorRectangle,
  'home': mdiHome,
  'home-heart': mdiHomeHeart,
  'sofa': mdiSofa,
  'bed': mdiBed,
  'shower': mdiShower,
  'toilet': mdiToilet,
  'door': mdiDoor,
  'door-open': mdiDoorOpen,
  'window-closed': mdiWindowClosed,
  'window-open': mdiWindowOpen,
  'garage': mdiGarage,
  'motion-sensor': mdiMotionSensor,
  'home-account': mdiHomeAccount,
  'smoke-detector': mdiSmokeDetector,
  'fire': mdiFire,
  'timer-sand': mdiTimerSand,
  'star-circle': mdiStarCircle,
  'palette': mdiPalette,
  'checkbox-marked-circle-outline': mdiCheckboxMarkedCircleOutline,
  'robot-vacuum': mdiRobotVacuum,
  'blinds': mdiBlinds,
  'curtains': mdiCurtains,
  'camera': mdiCamera,
  'bell': mdiBell,
  'gamepad-variant': mdiGamepadVariant,
  'google': mdiGoogle,
};
// UI-only icons (not offered in the icon picker): `snowflake` = an hvac_action label on a plan (cooling).
const UI: Record<string, string> = {
  plus: mdiPlus, snowflake: mdiSnowflake,
  // Home extras: energy, car.
  'car-electric': mdiCarElectric, 'solar-power': mdiSolarPower, 'transmission-tower': mdiTransmissionTower,
  'home-lightning-bolt': mdiHomeLightningBolt, lock: mdiLock, 'lock-open': mdiLockOpenVariant,
  'battery-charging': mdiBatteryCharging,
  // Empty states.
  'inbox-outline': mdiInboxOutline, 'cart-outline': mdiCartOutline, 'note-outline': mdiNoteOutline,
  'calendar-blank-outline': mdiCalendarBlankOutline, 'timer-outline': mdiTimerOutline,
  'check-circle-outline': mdiCheckCircleOutline, 'chart-line': mdiChartLine,
  'account-group-outline': mdiAccountGroupOutline, 'view-grid-outline': mdiViewGridOutline,
  'gift-outline': mdiGiftOutline, // advent
  'image-outline': mdiImageOutline, // photo widget
};

export const ICON_NAMES = Object.keys(MDI);

interface Viewish { kind?: string; state?: string; device_class?: string | null }

const SENSOR: Record<string, string> = {
  temperature: 'thermometer', humidity: 'water-percent', power: 'flash', energy: 'lightning-bolt', battery: 'battery',
  illuminance: 'brightness-5', current: 'flash', voltage: 'flash',
};
const BINARY: Record<string, [string, string]> = {
  door: ['door-open', 'door'], garage_door: ['garage', 'garage'], window: ['window-open', 'window-closed'],
  motion: ['motion-sensor', 'motion-sensor'], occupancy: ['home-account', 'home'], presence: ['home-account', 'home'],
  moisture: ['water', 'water'], smoke: ['smoke-detector', 'smoke-detector'],
};

/** HA-like default icon for an entity when none was chosen. */
export function defaultIcon(v: Viewish | undefined, entityId = ''): string {
  const kind = v?.kind ?? entityId.split('.')[0];
  const on = v?.state === 'on';
  switch (kind) {
    case 'light': return on ? 'lightbulb' : 'lightbulb-outline';
    case 'switch': return 'power-plug';
    case 'media_player': return 'television';
    case 'vacuum': return 'robot-vacuum';
    case 'camera': return 'cctv';
    case 'scene': return 'palette';
    case 'script': return 'palette';
    case 'fan': return v?.device_class === 'purifier' || /purif/.test(entityId) ? 'air-purifier' : 'fan';
    case 'valve': return 'watering-can-outline';
    case 'climate': return 'thermostat';
    case 'sensor': return SENSOR[v?.device_class ?? ''] ?? 'thermometer';
    case 'binary_sensor': {
      const b = BINARY[v?.device_class ?? ''];
      return b ? b[on ? 0 : 1] : 'checkbox-marked-circle-outline';
    }
    default: return 'home';
  }
}

/** SVG path for `mdi:name` (or a bare name); falls back to the entity's default icon. */
export function iconPath(icon: string | null | undefined, v?: Viewish, entityId = ''): string {
  const name = icon?.startsWith('mdi:') ? icon.slice(4) : icon;
  return (name && (MDI[name] ?? UI[name])) || MDI[defaultIcon(v, entityId)] || MDI.home!;
}

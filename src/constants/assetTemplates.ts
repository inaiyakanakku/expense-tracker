import { ScheduleKind } from '../types/models';

export interface MaintenanceSchedulePreset {
  title: string;
  scheduleKind: ScheduleKind;
  intervalMonths?: number;
  intervalKm?: number;
  leadDays: number;
  defaultExpenseType: 'routine_service' | 'insurance_amc';
}

export interface AssetTemplate {
  assetType: string;
  label: string;
  icon: string;
  tracksOdometer: boolean;
  defaultWarrantyMonths: number;
  schedules: MaintenanceSchedulePreset[];
}

export const ASSET_TEMPLATES: AssetTemplate[] = [
  {
    assetType: 'vehicle_2w',
    label: '2-Wheeler (Scooter / Bike)',
    icon: 'bike',
    tracksOdometer: true,
    defaultWarrantyMonths: 24,
    schedules: [
      {
        title: 'Engine Oil & General Service',
        scheduleKind: 'recurring_time',
        intervalMonths: 4,
        intervalKm: 3000,
        leadDays: 10,
        defaultExpenseType: 'routine_service',
      },
      {
        title: 'Motor Insurance Renewal',
        scheduleKind: 'recurring_time',
        intervalMonths: 12,
        leadDays: 15,
        defaultExpenseType: 'insurance_amc',
      },
      {
        title: 'PUC (Emission) Certificate',
        scheduleKind: 'recurring_time',
        intervalMonths: 6,
        leadDays: 10,
        defaultExpenseType: 'insurance_amc',
      },
    ],
  },
  {
    assetType: 'vehicle_4w',
    label: 'Car (4-Wheeler)',
    icon: 'car',
    tracksOdometer: true,
    defaultWarrantyMonths: 36,
    schedules: [
      {
        title: 'Periodic Service & Oil Change',
        scheduleKind: 'recurring_time',
        intervalMonths: 12,
        intervalKm: 10000,
        leadDays: 15,
        defaultExpenseType: 'routine_service',
      },
      {
        title: 'Wheel Alignment & Balancing',
        scheduleKind: 'recurring_odometer',
        intervalKm: 5000,
        leadDays: 10,
        defaultExpenseType: 'routine_service',
      },
      {
        title: 'Car Insurance Renewal',
        scheduleKind: 'recurring_time',
        intervalMonths: 12,
        leadDays: 20,
        defaultExpenseType: 'insurance_amc',
      },
      {
        title: 'PUC (Emission) Certificate',
        scheduleKind: 'recurring_time',
        intervalMonths: 6,
        leadDays: 10,
        defaultExpenseType: 'insurance_amc',
      },
    ],
  },
  {
    assetType: 'split_ac',
    label: 'Air Conditioner (Split / Window)',
    icon: 'snowflake',
    tracksOdometer: false,
    defaultWarrantyMonths: 12,
    schedules: [
      {
        title: 'Jet Wash & Cooling Coil Service',
        scheduleKind: 'recurring_time',
        intervalMonths: 6,
        leadDays: 15,
        defaultExpenseType: 'routine_service',
      },
      {
        title: 'AMC / Extended Warranty Check',
        scheduleKind: 'recurring_time',
        intervalMonths: 12,
        leadDays: 15,
        defaultExpenseType: 'insurance_amc',
      },
    ],
  },
  {
    assetType: 'ro_purifier',
    label: 'RO Water Purifier',
    icon: 'droplets',
    tracksOdometer: false,
    defaultWarrantyMonths: 12,
    schedules: [
      {
        title: 'Pre-Filter & Sediment Candle Change',
        scheduleKind: 'recurring_time',
        intervalMonths: 6,
        leadDays: 10,
        defaultExpenseType: 'routine_service',
      },
      {
        title: 'RO Membrane & Carbon Filter Service',
        scheduleKind: 'recurring_time',
        intervalMonths: 12,
        leadDays: 15,
        defaultExpenseType: 'routine_service',
      },
    ],
  },
  {
    assetType: 'washing_machine',
    label: 'Washing Machine',
    icon: 'shirt',
    tracksOdometer: false,
    defaultWarrantyMonths: 24,
    schedules: [
      {
        title: 'Drum Descaling & Inlet Filter Clean',
        scheduleKind: 'recurring_time',
        intervalMonths: 3,
        leadDays: 7,
        defaultExpenseType: 'routine_service',
      },
    ],
  },
  {
    assetType: 'inverter_battery',
    label: 'Home Inverter & Battery',
    icon: 'battery-charging',
    tracksOdometer: false,
    defaultWarrantyMonths: 36,
    schedules: [
      {
        title: 'Distilled Water Top-Up & Terminal Check',
        scheduleKind: 'recurring_time',
        intervalMonths: 4,
        leadDays: 10,
        defaultExpenseType: 'routine_service',
      },
    ],
  },
  {
    assetType: 'refrigerator',
    label: 'Refrigerator',
    icon: 'thermometer-snowflake',
    tracksOdometer: false,
    defaultWarrantyMonths: 12,
    schedules: [
      {
        title: 'Condenser Coil Cleaning & Door Seal Check',
        scheduleKind: 'recurring_time',
        intervalMonths: 12,
        leadDays: 15,
        defaultExpenseType: 'routine_service',
      },
    ],
  },
  {
    assetType: 'custom_asset',
    label: 'Other Appliance / Gadget',
    icon: 'wrench',
    tracksOdometer: false,
    defaultWarrantyMonths: 12,
    schedules: [
      {
        title: 'Annual Maintenance Check',
        scheduleKind: 'recurring_time',
        intervalMonths: 12,
        leadDays: 15,
        defaultExpenseType: 'routine_service',
      },
    ],
  },
];

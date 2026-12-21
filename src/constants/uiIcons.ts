import type { ComponentProps } from 'react';
import type Ionicons from '@expo/vector-icons/Ionicons';

export type IoniconName = ComponentProps<typeof Ionicons>['name'];

export function getAssetTypeIcon(assetType: string): IoniconName {
  switch (assetType) {
    case 'vehicle_2w':
      return 'bicycle-outline';
    case 'vehicle_4w':
      return 'car-sport-outline';
    case 'split_ac':
      return 'snow-outline';
    case 'ro_purifier':
      return 'water-outline';
    case 'washing_machine':
      return 'shirt-outline';
    case 'inverter_battery':
      return 'battery-charging-outline';
    case 'refrigerator':
      return 'cube-outline';
    default:
      return 'hardware-chip-outline';
  }
}

export function getCategoryIcon(categoryName: string | null | undefined): IoniconName {
  const lower = (categoryName ?? '').toLowerCase();
  if (lower.includes('food') || lower.includes('dining')) return 'restaurant-outline';
  if (lower.includes('grocer')) return 'cart-outline';
  if (lower.includes('fuel')) return 'flame-outline';
  if (lower.includes('service') || lower.includes('repair')) return 'build-outline';
  if (lower.includes('insurance') || lower.includes('amc')) return 'shield-checkmark-outline';
  if (lower.includes('medical') || lower.includes('health')) return 'medkit-outline';
  if (lower.includes('shop')) return 'bag-handle-outline';
  if (lower.includes('travel') || lower.includes('transit')) return 'airplane-outline';
  if (lower.includes('utilit') || lower.includes('bill')) return 'receipt-outline';
  return 'pricetag-outline';
}

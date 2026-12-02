import { feText } from './i18n'
import type { MeterType } from './meterBilling'

export const allocationEnergyLabel = (type?: MeterType) =>
  !type || type === 'device' ? '' : feText(type === 'gas' ? 'allocationGas' : type)

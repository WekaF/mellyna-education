export type TimetableDeliveryMode = 'OFFLINE' | 'ONLINE'

export function parseDeliveryMode(value: unknown): TimetableDeliveryMode | undefined {
  if (value === 'OFFLINE' || value === 'ONLINE') return value
  return undefined
}

export function filterClassesByDeliveryMode<T extends { defaultDeliveryMode?: TimetableDeliveryMode | null }>(
  classes: T[],
  deliveryMode: TimetableDeliveryMode,
): T[] {
  return classes.filter((cls) => (cls.defaultDeliveryMode ?? 'OFFLINE') === deliveryMode)
}

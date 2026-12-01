import TimetableClient from './TimetableClient'
import { loadTimetablePageData } from '@/lib/timetable-data'

export default async function TimetablePage() {
  const data = await loadTimetablePageData('OFFLINE')

  return <TimetableClient {...data} deliveryMode="OFFLINE" />
}

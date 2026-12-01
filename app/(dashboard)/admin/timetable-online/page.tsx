import TimetableClient from '../timetable/TimetableClient'
import { loadTimetablePageData } from '@/lib/timetable-data'

export default async function TimetableOnlinePage() {
  const data = await loadTimetablePageData('ONLINE')

  return <TimetableClient {...data} deliveryMode="ONLINE" />
}

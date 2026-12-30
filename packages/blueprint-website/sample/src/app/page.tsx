import { Page, Section } from '@/ui'
import { AddHabit, HabitList, listHabits } from '@/features/habits'
import { weekInWords } from '@/features/week'

export default function Home() {
  return (
    <Page title="Today" intro={weekInWords()}>
      <Section title="Habits"><HabitList habits={listHabits()} /></Section>
      <Section title="Add a habit"><AddHabit /></Section>
    </Page>
  )
}

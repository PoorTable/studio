/** What src/ui offers from the start. A new shared component has to be in studio/plan.yaml. */
export const SHARED_COMPONENTS = [
  'Avatar', 'Badge', 'Button', 'Card', 'CardGrid', 'Checkbox', 'Columns', 'Dialog', 'EmptyState', 'Footer', 'Form', 'Header', 'Hero', 'Link', 'List',
  'ListItem', 'Logo', 'Page', 'Section', 'Select', 'Status', 'Table', 'Tabs', 'TextArea', 'TextField',
]

/** HTML that only src/ui writes, and the component to use everywhere else. */
export const INSTEAD_OF: Record<string, string> = {
  a: 'Link', button: 'Button', dialog: 'Dialog', footer: 'Footer', form: 'Form', input: 'TextField or Checkbox', main: 'Page', select: 'Select',
  table: 'Table', textarea: 'TextArea',
}

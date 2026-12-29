import type { Direction, Look } from '@studio/project'

const kitchenWall: Direction = {
  name: 'Kitchen wall',
  idea: 'Bright and chunky, like a chart on the fridge.',
  productName: 'Twosome',
  voice: ['Warm and short.', 'Never nags.'],
  colors: {
    background: '#ffd84d', surface: '#fff3c2', text: '#2b1608', 'text-muted': '#5e4020', border: '#c99a1a',
    primary: '#b52a18', 'on-primary': '#ffffff', accent: '#1d4f9c', 'on-accent': '#ffffff',
    danger: '#9c1c10', 'on-danger': '#ffffff', success: '#1c5a2c', focus: '#1d4f9c',
  },
  fonts: { heading: 'Nunito', body: 'Nunito' },
  corners: 'round',
  density: 'normal',
}

const squaredPaper: Direction = {
  name: 'Squared paper',
  idea: 'Plain and precise, like a kept notebook.',
  productName: 'Two & Two',
  voice: ['Says what is, nothing more.'],
  colors: {
    background: '#ffffff', surface: '#e6efe9', text: '#11301f', 'text-muted': '#47604f', border: '#b5c9bc',
    primary: '#0c6b43', 'on-primary': '#ffffff', accent: '#e58a00', 'on-accent': '#11301f',
    danger: '#a3271a', 'on-danger': '#ffffff', success: '#0c6b43', focus: '#b35f00',
  },
  fonts: { heading: 'DM Mono', body: 'DM Mono' },
  corners: 'sharp',
  density: 'compact',
}

const nightIn: Direction = {
  name: 'Night in',
  idea: 'Dim and calm, for ticking off from the sofa.',
  productName: 'Evenly',
  voice: ['Quiet and kind.'],
  colors: {
    background: '#2a1833', surface: '#3a2645', text: '#fbeff4', 'text-muted': '#cdb8d4', border: '#5d4569',
    primary: '#ff9a8b', 'on-primary': '#2a1833', accent: '#9fd8d0', 'on-accent': '#2a1833',
    danger: '#ffb3a8', 'on-danger': '#2a1833', success: '#a5dfa0', focus: '#9fd8d0',
  },
  fonts: { heading: 'Outfit', body: 'Outfit' },
  corners: 'soft',
  density: 'airy',
}

/** Three directions that have little in common, for a habit tracker. */
export const habitLook: Look = {
  directions: [kitchenWall, squaredPaper, nightIn],
  screen: [
    { part: 'header', links: ['This week', 'Habits', 'History'] },
    { part: 'hero', title: 'Your week, both of you', text: 'Tick off what you did. The other one sees it right away.', button: 'Tick for today' },
    { part: 'list', title: 'Today', items: [
      { title: 'Walk after dinner', note: 'Ana and Ben, five days in a row', done: true },
      { title: 'Read 20 minutes', note: 'Ben is still missing', done: false },
      { title: 'No phones in bed', done: false },
      { title: 'Water the plants', note: 'Every other day', done: true },
    ] },
    { part: 'form', title: 'Add a habit', fields: ['Name', 'How often'], button: 'Add habit' },
    { part: 'footer', text: 'Made for two people who share a kitchen.' },
  ],
}

const oven: Direction = {
  name: 'Oven',
  idea: 'Dark crust and flour, slow and warm.',
  productName: 'Mill Street Bakery',
  voice: ['Talks like the person behind the counter.', 'No superlatives.'],
  colors: {
    background: '#f7efe3', surface: '#ecdcc3', text: '#33190d', 'text-muted': '#6b4a35', border: '#cbb08d',
    primary: '#8a2f12', 'on-primary': '#fff6e9', accent: '#e9b44c', 'on-accent': '#33190d',
    danger: '#9b1c1c', 'on-danger': '#ffffff', success: '#3f5d1f', focus: '#8a2f12',
  },
  fonts: { heading: 'Fraunces', body: 'Source Serif 4' },
  corners: 'soft',
  density: 'airy',
}

const marketDay: Direction = {
  name: 'Market day',
  idea: 'A loud poster on a wall in the morning.',
  productName: 'MILL ST. BREAD',
  voice: ['Short.', 'Loud, with a wink.'],
  colors: {
    background: '#f4f1ea', surface: '#ffffff', text: '#111111', 'text-muted': '#4d4a45', border: '#111111',
    primary: '#e8400c', 'on-primary': '#111111', accent: '#111111', 'on-accent': '#f4f1ea',
    danger: '#b00020', 'on-danger': '#ffffff', success: '#0b6b3a', focus: '#1247d6',
  },
  fonts: { heading: 'Big Shoulders', body: 'Archivo' },
  corners: 'sharp',
  density: 'normal',
}

const blueHour: Direction = {
  name: 'Blue hour',
  idea: 'The shop before it opens: cool, clean, awake.',
  productName: 'Mill & Morning',
  voice: ['Clear and polite.'],
  colors: {
    background: '#e9f0fb', surface: '#ffffff', text: '#0c1f3f', 'text-muted': '#44587a', border: '#b9c9e3',
    primary: '#1b3fae', 'on-primary': '#ffffff', accent: '#ffb84a', 'on-accent': '#0c1f3f',
    danger: '#b3202c', 'on-danger': '#ffffff', success: '#176040', focus: '#1b3fae',
  },
  fonts: { heading: 'Bricolage Grotesque', body: 'Instrument Sans' },
  corners: 'round',
  density: 'airy',
}

/** Three more, for the page of a shop. */
export const bakeryLook: Look = {
  directions: [oven, marketDay, blueHour],
  screen: [
    { part: 'header', links: ['Bread', 'Cakes', 'Visit'] },
    { part: 'hero', title: 'Sourdough from a stone oven, since five this morning', text: 'Four kinds of bread, two kinds of cake, and coffee until they run out.', button: 'See what’s in the oven' },
    { part: 'cards', items: [
      { title: 'Rye and caraway', text: 'Dense, dark and good for four days. Best with butter and salt.' },
      { title: 'Country loaf', text: 'Wheat and a little spelt, with a thick crust that sings when it cools.' },
      { title: 'Poppy seed roll', text: 'For the way to the station. Still warm before seven.' },
    ] },
    { part: 'text', title: 'Who bakes', text: 'Mira learned the trade from her aunt and took over the oven in 2019. The starter is older than the shop.\n\nWe buy flour from a mill eleven kilometers away and bake only what we can sell in one day.' },
    { part: 'form', title: 'Order for Saturday', fields: ['Your name', 'Email', 'Message'], button: 'Send the order' },
    { part: 'footer', text: 'Mill Street 4. Tuesday to Saturday, 7 to 14.' },
  ],
}

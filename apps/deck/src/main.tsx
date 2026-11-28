import { render } from 'preact'

import { Deck } from './Deck.tsx'
import { createDeckClient } from './client.ts'
import { createNoSleep } from './nosleep.ts'
import './deck.css'

const client = createDeckClient()
const noSleep = createNoSleep()

const root = document.getElementById('app')
if (root !== null) render(<Deck client={client} noSleep={noSleep} />, root)
